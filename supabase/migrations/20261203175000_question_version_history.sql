do $preflight$
declare
  v_question_column_count integer;
begin
  if to_regclass('public.questions') is null
    or to_regclass('public.answers') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('public.current_profile_can_access_application()') is null
    or to_regprocedure('public.is_super_admin()') is null
  then
    raise exception 'Question, answer, Auth, and effective-access relations are required; inspect the local migration order and live schema';
  end if;

  if to_regclass('public.question_versions') is not null
    or exists (
      select 1
      from information_schema.columns as answer_column
      where answer_column.table_schema = 'public'
        and answer_column.table_name = 'answers'
        and answer_column.column_name = 'question_version_id'
    )
    or to_regprocedure('public.capture_question_version()') is not null
    or to_regprocedure('public.capture_answer_question_version()') is not null
  then
    raise exception 'Question version history objects already exist; inspect them before applying this migration';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as question_table
    where question_table.oid = 'public.questions'::regclass
      and question_table.relrowsecurity
  ) or not exists (
    select 1
    from pg_catalog.pg_class as answer_table
    where answer_table.oid = 'public.answers'::regclass
      and answer_table.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on questions and answers before adding version history';
  end if;

  select count(*)
  into v_question_column_count
  from information_schema.columns as question_column
  where question_column.table_schema = 'public'
    and question_column.table_name = 'questions'
    and question_column.column_name = any(array[
      'id',
      'sort_order',
      'text',
      'type',
      'option_1',
      'option_2',
      'option_3',
      'option_4',
      'is_active',
      'is_required',
      'created_at'
    ]);

  if v_question_column_count <> 11
    or not exists (
      select 1
      from information_schema.columns as answer_column
      where answer_column.table_schema = 'public'
        and answer_column.table_name = 'answers'
        and answer_column.column_name = 'question_id'
        and answer_column.data_type = 'uuid'
    )
    or not exists (
      select 1
      from information_schema.columns as question_column
      where question_column.table_schema = 'public'
        and question_column.table_name = 'questions'
        and question_column.column_name = 'id'
        and question_column.data_type = 'uuid'
    )
    or not exists (
      select 1
      from information_schema.columns as question_column
      where question_column.table_schema = 'public'
        and question_column.table_name = 'questions'
        and question_column.column_name = 'is_required'
        and question_column.data_type = 'boolean'
    )
  then
    raise exception 'Question or answer columns do not match the reviewed version-history contract';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as access_helper
    where access_helper.oid = to_regprocedure('public.current_profile_can_access_application()')
      and access_helper.prosecdef
      and access_helper.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(access_helper.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as admin_helper
    where admin_helper.oid = to_regprocedure('public.is_super_admin()')
      and admin_helper.prosecdef
      and admin_helper.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(admin_helper.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) then
    raise exception 'Super Admin question-history helpers must be postgres-owned SECURITY DEFINER functions with fixed search paths';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'postgres'
      and (rolsuper or rolbypassrls)
  ) then
    raise exception 'A privileged postgres owner is required for the version-capture triggers';
  end if;
end;
$preflight$;

create table public.question_versions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id),
  version_number integer not null check (version_number > 0),
  sort_order integer not null,
  text text not null,
  type text not null check (type in ('text', 'multiple_choice')),
  option_1 text,
  option_2 text,
  option_3 text,
  option_4 text,
  is_active boolean not null,
  is_required boolean not null,
  change_kind text not null
    check (change_kind in ('baseline', 'created', 'edited', 'activated', 'deactivated', 'reordered')),
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint question_versions_question_version_unique unique (question_id, version_number),
  constraint question_versions_question_id_unique unique (question_id, id)
);

alter table public.question_versions owner to postgres;

insert into public.question_versions (
  question_id,
  version_number,
  sort_order,
  text,
  type,
  option_1,
  option_2,
  option_3,
  option_4,
  is_active,
  is_required,
  change_kind,
  changed_by
)
select
  question.id,
  1,
  question.sort_order,
  question.text,
  question.type,
  question.option_1,
  question.option_2,
  question.option_3,
  question.option_4,
  question.is_active,
  question.is_required,
  'baseline',
  null
from public.questions as question;

alter table public.answers
  add column question_version_id uuid,
  add constraint answers_question_version_question_fk
    foreign key (question_id, question_version_id)
    references public.question_versions (question_id, id);

create index question_versions_history_idx
  on public.question_versions (question_id, version_number desc);

create index answers_question_version_idx
  on public.answers (question_version_id)
  where question_version_id is not null;

alter table public.question_versions enable row level security;
revoke all privileges on table public.question_versions from public, anon, authenticated, service_role;
grant select on table public.question_versions to authenticated;

create policy "Active users read versions in authorized surveys"
  on public.question_versions for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and (
      public.is_super_admin()
      or exists (
        select 1
        from public.answers as answer
        join public.surveys as survey on survey.id = answer.survey_id
        where answer.question_version_id = question_versions.id
          and public.can_access_panchayat(survey.panchayat_id)
      )
    )
  );

create function public.capture_question_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_version_number integer;
  v_change_kind text;
begin
  if tg_op = 'UPDATE' then
    if row(
      old.sort_order,
      old.text,
      old.type,
      old.option_1,
      old.option_2,
      old.option_3,
      old.option_4,
      old.is_active,
      old.is_required
    ) is not distinct from row(
      new.sort_order,
      new.text,
      new.type,
      new.option_1,
      new.option_2,
      new.option_3,
      new.option_4,
      new.is_active,
      new.is_required
    ) then
      return new;
    end if;
  end if;

  select coalesce(max(question_version.version_number), 0) + 1
  into v_version_number
  from public.question_versions as question_version
  where question_version.question_id = new.id;

  if tg_op = 'INSERT' then
    v_change_kind := 'created';
  elsif old.is_active is distinct from new.is_active then
    v_change_kind := case when new.is_active then 'activated' else 'deactivated' end;
  elsif old.sort_order is distinct from new.sort_order
    and row(old.text, old.type, old.option_1, old.option_2, old.option_3, old.option_4, old.is_active, old.is_required)
      is not distinct from row(new.text, new.type, new.option_1, new.option_2, new.option_3, new.option_4, new.is_active, new.is_required)
  then
    v_change_kind := 'reordered';
  else
    v_change_kind := 'edited';
  end if;

  insert into public.question_versions (
    question_id,
    version_number,
    sort_order,
    text,
    type,
    option_1,
    option_2,
    option_3,
    option_4,
    is_active,
    is_required,
    change_kind,
    changed_by
  ) values (
    new.id,
    v_version_number,
    new.sort_order,
    new.text,
    new.type,
    new.option_1,
    new.option_2,
    new.option_3,
    new.option_4,
    new.is_active,
    new.is_required,
    v_change_kind,
    auth.uid()
  );

  return new;
end;
$function$;

alter function public.capture_question_version() owner to postgres;
revoke all on function public.capture_question_version() from public, anon, authenticated, service_role;

create trigger questions_capture_version_after_change
after insert or update on public.questions
for each row
execute function public.capture_question_version();

create function public.capture_answer_question_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  select question_version.id
  into new.question_version_id
  from public.question_versions as question_version
  where question_version.question_id = new.question_id
  order by question_version.version_number desc
  limit 1;

  if new.question_version_id is null then
    raise exception 'The survey question has no recorded version';
  end if;

  return new;
end;
$function$;

alter function public.capture_answer_question_version() owner to postgres;
revoke all on function public.capture_answer_question_version() from public, anon, authenticated, service_role;

create trigger answers_capture_question_version_before_insert
before insert on public.answers
for each row
execute function public.capture_answer_question_version();

do $postflight$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc as capture_function
    where capture_function.oid = to_regprocedure('public.capture_question_version()')
      and capture_function.prosecdef
      and capture_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(capture_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as capture_function
    where capture_function.oid = to_regprocedure('public.capture_answer_question_version()')
      and capture_function.prosecdef
      and capture_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(capture_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or has_table_privilege('anon', 'public.question_versions', 'SELECT')
    or has_table_privilege('anon', 'public.question_versions', 'INSERT')
    or has_table_privilege('anon', 'public.question_versions', 'UPDATE')
    or has_table_privilege('anon', 'public.question_versions', 'DELETE')
    or has_table_privilege('authenticated', 'public.question_versions', 'INSERT')
    or has_table_privilege('authenticated', 'public.question_versions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.question_versions', 'DELETE')
    or not has_table_privilege('authenticated', 'public.question_versions', 'SELECT')
    or has_any_column_privilege('anon', 'public.question_versions', 'SELECT')
    or has_any_column_privilege('anon', 'public.question_versions', 'INSERT')
    or has_any_column_privilege('anon', 'public.question_versions', 'UPDATE')
    or has_any_column_privilege('anon', 'public.question_versions', 'DELETE')
    or has_any_column_privilege('authenticated', 'public.question_versions', 'INSERT')
    or has_any_column_privilege('authenticated', 'public.question_versions', 'UPDATE')
    or has_any_column_privilege('authenticated', 'public.question_versions', 'DELETE')
    or has_table_privilege('service_role', 'public.question_versions', 'SELECT')
    or has_table_privilege('service_role', 'public.question_versions', 'INSERT')
    or has_table_privilege('service_role', 'public.question_versions', 'UPDATE')
    or has_table_privilege('service_role', 'public.question_versions', 'DELETE')
    or has_any_column_privilege('service_role', 'public.question_versions', 'SELECT')
    or has_any_column_privilege('service_role', 'public.question_versions', 'INSERT')
    or has_any_column_privilege('service_role', 'public.question_versions', 'UPDATE')
    or has_any_column_privilege('service_role', 'public.question_versions', 'DELETE')
    or has_function_privilege('anon', 'public.capture_question_version()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.capture_question_version()', 'EXECUTE')
    or has_function_privilege('service_role', 'public.capture_question_version()', 'EXECUTE')
    or has_function_privilege('anon', 'public.capture_answer_question_version()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.capture_answer_question_version()', 'EXECUTE')
    or has_function_privilege('service_role', 'public.capture_answer_question_version()', 'EXECUTE')
  then
    raise exception 'Question version history permissions or capture functions do not match the reviewed contract';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as version_table
    where version_table.oid = 'public.question_versions'::regclass
      and version_table.relrowsecurity
  ) or not exists (
    select 1
    from pg_catalog.pg_trigger as question_trigger
    where question_trigger.tgrelid = 'public.questions'::regclass
      and question_trigger.tgname = 'questions_capture_version_after_change'
      and not question_trigger.tgisinternal
      and question_trigger.tgfoid = to_regprocedure('public.capture_question_version()')
  ) or not exists (
    select 1
    from pg_catalog.pg_trigger as answer_trigger
    where answer_trigger.tgrelid = 'public.answers'::regclass
      and answer_trigger.tgname = 'answers_capture_question_version_before_insert'
      and not answer_trigger.tgisinternal
      and answer_trigger.tgfoid = to_regprocedure('public.capture_answer_question_version()')
  ) or not exists (
    select 1
    from pg_catalog.pg_policies as version_policy
    where version_policy.schemaname = 'public'
      and version_policy.tablename = 'question_versions'
      and version_policy.policyname = 'Active users read versions in authorized surveys'
      and version_policy.cmd = 'SELECT'
      and version_policy.permissive = 'PERMISSIVE'
      and version_policy.roles = array['authenticated']::name[]
      and version_policy.qual like '%current_profile_can_access_application()%'
      and version_policy.qual like '%is_super_admin()%'
      and version_policy.qual like '%can_access_panchayat(%'
  ) or exists (
    select 1
    from pg_catalog.pg_policies as unexpected_policy
    where unexpected_policy.schemaname = 'public'
      and unexpected_policy.tablename = 'question_versions'
      and unexpected_policy.policyname <> 'Active Super Admins read question versions'
  ) then
    raise exception 'Question history triggers or the effective Super Admin-only read policy do not match the reviewed contract';
  end if;
end;
$postflight$;
