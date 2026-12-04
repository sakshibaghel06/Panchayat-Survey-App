do $preflight$
begin
  if to_regclass('public.profiles') is null
    or to_regclass('public.panchayats') is null
    or to_regclass('public.questions') is null
    or to_regclass('public.surveys') is null
    or to_regclass('public.answers') is null
    or to_regclass('public.admin_audit_logs') is null
    or to_regclass('public.admin_panchayat_assignments') is null
    or to_regclass('storage.objects') is null
  then
    raise exception 'Expected authorization tables are missing; inspect the live schema before applying this migration';
  end if;

  if to_regprocedure('public.current_profile_is_active()') is null
    or to_regprocedure('public.current_profile_role()') is null
    or to_regprocedure('public.current_profile_panchayat_id()') is null
    or to_regprocedure('public.is_super_admin()') is null
    or to_regprocedure('public.can_access_panchayat(uuid)') is null
    or to_regprocedure('public.current_panchayat_id()') is null
    or to_regprocedure('public.current_profile_can_access_application()') is not null
  then
    raise exception 'Expected Phase 2D.2 helpers are missing or the effective-access helper name is already in use';
  end if;

  if not exists (
    select 1
    from information_schema.columns as profile_column
    where profile_column.table_schema = 'public'
      and profile_column.table_name = 'profiles'
      and profile_column.column_name = 'is_active'
      and profile_column.data_type = 'boolean'
      and profile_column.is_nullable = 'NO'
  ) then
    raise exception 'profiles.is_active must exist as a non-null boolean before applying this migration';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'postgres'
      and (rolsuper or rolbypassrls)
  ) then
    raise exception 'The postgres role must bypass RLS so the effective-access helper cannot recurse through profiles policies';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as helper
    where helper.oid = to_regprocedure('public.current_profile_is_active()')
      and helper.prosecdef
      and helper.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(helper.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) then
    raise exception 'current_profile_is_active() must remain a postgres-owned SECURITY DEFINER with a fixed search_path';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid in (
      'public.profiles'::regclass,
      'public.panchayats'::regclass,
      'public.questions'::regclass,
      'public.surveys'::regclass,
      'public.answers'::regclass,
      'public.admin_audit_logs'::regclass,
      'public.admin_panchayat_assignments'::regclass,
      'storage.objects'::regclass
    )
      and not relation.relrowsecurity
  ) then
    raise exception 'RLS must remain enabled on all application authorization tables';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_policies as policy
    where (policy.schemaname, policy.tablename, policy.policyname) not in (
      values
        ('public', 'profiles', 'Active users can view authorized profiles'),
        ('public', 'panchayats', 'Active users read authorized Panchayats'),
        ('public', 'panchayats', 'Active Super Admins manage Panchayats'),
        ('public', 'questions', 'Active users read active questions'),
        ('public', 'questions', 'Active Super Admins manage questions'),
        ('public', 'surveys', 'Active users read authorized surveys'),
        ('public', 'surveys', 'Active Survey Operators insert own surveys'),
        ('public', 'surveys', 'Active Survey Operators update own surveys'),
        ('public', 'surveys', 'Active Super Admins manage surveys'),
        ('public', 'answers', 'Active users read authorized answers'),
        ('public', 'answers', 'Active Survey Operators insert own answers'),
        ('public', 'answers', 'Active Super Admins manage answers'),
        ('public', 'admin_audit_logs', 'Active Super Admins read audit logs'),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins read assignments'),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins manage assignments'),
        ('storage', 'objects', 'Active Survey Operators upload own audio'),
        ('storage', 'objects', 'Active Super Admins manage survey audio')
    )
      and (
        (policy.schemaname = 'public'
          and policy.tablename in (
            'profiles',
            'panchayats',
            'questions',
            'surveys',
            'answers',
            'admin_audit_logs',
            'admin_panchayat_assignments'
          ))
        or (policy.schemaname = 'storage' and policy.tablename = 'objects')
      )
  ) then
    raise exception 'An unrecognized policy exists on an application authorization table; review the live policies before applying this migration';
  end if;
end;
$preflight$;

create function public.current_profile_can_access_application()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select public.current_profile_is_active()
    and exists (
    select 1
    from public.profiles as profile
    where profile.id = auth.uid()
      and (
        profile.role = 'super_admin'
        or (
          profile.role in ('panchayat_admin', 'panchayat')
          and profile.panchayat_id is not null
          and exists (
            select 1
            from public.panchayats as panchayat
            where panchayat.id = profile.panchayat_id
              and panchayat.is_active
          )
        )
      )
  );
$function$;

alter function public.current_profile_can_access_application() owner to postgres;
revoke all on function public.current_profile_can_access_application() from public, anon;
grant execute on function public.current_profile_can_access_application() to authenticated;

drop policy if exists "Active users can view authorized profiles" on public.profiles;
create policy "Active users can view authorized profiles"
  on public.profiles for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and (
      id = auth.uid()
      or public.is_super_admin()
      or (
        public.current_profile_role() = 'panchayat_admin'
        and role = 'panchayat'
        and panchayat_id = public.current_profile_panchayat_id()
        and public.can_access_panchayat(panchayat_id)
      )
    )
  );

drop policy if exists "Active users read authorized Panchayats" on public.panchayats;
create policy "Active users read authorized Panchayats"
  on public.panchayats for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and (public.is_super_admin() or public.can_access_panchayat(id))
  );

drop policy if exists "Active users read active questions" on public.questions;
create policy "Active users read active questions"
  on public.questions for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and (is_active or public.is_admin())
  );

drop policy if exists "Active users read authorized surveys" on public.surveys;
create policy "Active users read authorized surveys"
  on public.surveys for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and public.can_access_panchayat(panchayat_id)
  );

drop policy if exists "Active Survey Operators insert own surveys" on public.surveys;
create policy "Active Survey Operators insert own surveys"
  on public.surveys for insert
  to authenticated
  with check (
    public.current_profile_can_access_application()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

drop policy if exists "Active Survey Operators update own surveys" on public.surveys;
create policy "Active Survey Operators update own surveys"
  on public.surveys for update
  to authenticated
  using (
    public.current_profile_can_access_application()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  )
  with check (
    public.current_profile_can_access_application()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

drop policy if exists "Active users read authorized answers" on public.answers;
create policy "Active users read authorized answers"
  on public.answers for select
  to authenticated
  using (
    public.current_profile_can_access_application()
    and exists (
      select 1
      from public.surveys as survey
      where survey.id = answers.survey_id
        and public.can_access_panchayat(survey.panchayat_id)
    )
  );

drop policy if exists "Active Survey Operators insert own answers" on public.answers;
create policy "Active Survey Operators insert own answers"
  on public.answers for insert
  to authenticated
  with check (
    public.current_profile_can_access_application()
    and public.current_profile_role() = 'panchayat'
    and exists (
      select 1
      from public.surveys as survey
      where survey.id = answers.survey_id
        and survey.panchayat_id = public.current_panchayat_id()
    )
  );

drop policy if exists "Active Survey Operators upload own audio" on storage.objects;
create policy "Active Survey Operators upload own audio"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'survey-audio'
    and public.current_profile_can_access_application()
    and public.current_profile_role() = 'panchayat'
    and (storage.foldername(name))[1] = public.current_panchayat_id()::text
  );
