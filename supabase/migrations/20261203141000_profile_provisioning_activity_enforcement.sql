do $preflight$
declare
  v_relation_name text;
begin
  if to_regclass('public.profiles') is null
    or to_regclass('public.panchayats') is null
    or to_regclass('public.questions') is null
    or to_regclass('public.surveys') is null
    or to_regclass('public.answers') is null
    or to_regclass('public.admin_panchayat_assignments') is null
    or to_regclass('public.admin_audit_logs') is null
    or to_regclass('storage.objects') is null
  then
    raise exception 'Expected authorization tables are missing; inspect the live schema before applying this migration';
  end if;

  if to_regprocedure('public.current_profile_is_active()') is null
    or to_regprocedure('public.guard_profile_identity_activity()') is null
    or to_regprocedure('public.protect_profile_role_assignments()') is null
    or not exists (
      select 1
      from pg_catalog.pg_trigger as profile_trigger
      where profile_trigger.tgrelid = 'public.profiles'::regclass
        and profile_trigger.tgname = 'profiles_identity_activity_guard'
        and not profile_trigger.tgisinternal
        and profile_trigger.tgfoid = to_regprocedure('public.guard_profile_identity_activity()')
    )
    or not exists (
      select 1
      from pg_catalog.pg_trigger as profile_trigger
      where profile_trigger.tgrelid = 'public.profiles'::regclass
        and profile_trigger.tgname = 'protect_profile_role_assignments'
        and not profile_trigger.tgisinternal
        and profile_trigger.tgfoid = to_regprocedure('public.protect_profile_role_assignments()')
    )
  then
    raise exception 'Phase 2D.1 profile helpers or triggers are missing; inspect the live schema before applying this migration';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid = 'public.profiles'::regclass
      and relation.relrowsecurity
  ) then
    raise exception 'RLS is not enabled on public.profiles';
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
  ) or not exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'service_role'
      and rolbypassrls
  ) then
    raise exception 'Expected postgres and service_role RLS bypass privileges were not found';
  end if;

  foreach v_relation_name in array array[
    'public.profiles',
    'public.panchayats',
    'public.questions',
    'public.surveys',
    'public.answers',
    'public.admin_panchayat_assignments',
    'public.admin_audit_logs',
    'storage.objects'
  ]
  loop
    if not exists (
      select 1
      from pg_catalog.pg_class as relation
      where relation.oid = to_regclass(v_relation_name)
        and relation.relrowsecurity
    ) then
      raise exception 'RLS is not enabled on %', v_relation_name;
    end if;
  end loop;

  if exists (
    select 1
    from pg_catalog.pg_policies as policy
    where (policy.schemaname, policy.tablename, policy.policyname) not in (
      values
        ('public', 'profiles', 'Users can view their profile'),
        ('public', 'profiles', 'Users can view authorized profiles'),
        ('public', 'profiles', 'Admins manage profiles'),
        ('public', 'profiles', 'Authorized administrators manage profiles'),
        ('public', 'profiles', 'Active users can view authorized profiles'),
        ('public', 'panchayats', 'Panchayats read own account'),
        ('public', 'panchayats', 'Admins manage panchayats'),
        ('public', 'panchayats', 'Authorized users read Panchayats'),
        ('public', 'panchayats', 'Super admins manage all Panchayats'),
        ('public', 'panchayats', 'Admins manage assigned Panchayats'),
        ('public', 'panchayats', 'Active users read authorized Panchayats'),
        ('public', 'panchayats', 'Active Super Admins manage Panchayats'),
        ('public', 'questions', 'Authenticated users read active questions'),
        ('public', 'questions', 'Admins manage questions'),
        ('public', 'questions', 'Administrative users manage questions'),
        ('public', 'questions', 'Active users read active questions'),
        ('public', 'questions', 'Active Super Admins manage questions'),
        ('public', 'surveys', 'Panchayats read own surveys'),
        ('public', 'surveys', 'Panchayats insert own surveys'),
        ('public', 'surveys', 'Panchayats update own surveys'),
        ('public', 'surveys', 'Admins manage surveys'),
        ('public', 'surveys', 'Authorized users read surveys'),
        ('public', 'surveys', 'Survey operators insert own surveys'),
        ('public', 'surveys', 'Survey operators update own surveys'),
        ('public', 'surveys', 'Administrators manage surveys'),
        ('public', 'surveys', 'Active users read authorized surveys'),
        ('public', 'surveys', 'Active Survey Operators insert own surveys'),
        ('public', 'surveys', 'Active Survey Operators update own surveys'),
        ('public', 'surveys', 'Active Super Admins manage surveys'),
        ('public', 'answers', 'Panchayats read own answers'),
        ('public', 'answers', 'Panchayats insert own answers'),
        ('public', 'answers', 'Admins manage answers'),
        ('public', 'answers', 'Authorized users read answers'),
        ('public', 'answers', 'Survey operators insert own answers'),
        ('public', 'answers', 'Administrators manage answers'),
        ('public', 'answers', 'Active users read authorized answers'),
        ('public', 'answers', 'Active Survey Operators insert own answers'),
        ('public', 'answers', 'Active Super Admins manage answers'),
        ('storage', 'objects', 'Panchayats upload own survey audio'),
        ('storage', 'objects', 'Panchayats read own survey audio'),
        ('storage', 'objects', 'Admins manage survey audio'),
        ('storage', 'objects', 'Survey operators upload own audio'),
        ('storage', 'objects', 'Authorized users read survey audio'),
        ('storage', 'objects', 'Super admins manage survey audio'),
        ('storage', 'objects', 'Scoped administrators update survey audio'),
        ('storage', 'objects', 'Scoped administrators delete survey audio'),
        ('storage', 'objects', 'Active Survey Operators upload own audio'),
        ('storage', 'objects', 'Active Super Admins manage survey audio'),
        ('public', 'admin_audit_logs', 'Admin audit logs'),
        ('public', 'admin_audit_logs', 'Authorized audit log read'),
        ('public', 'admin_audit_logs', 'Authorized users read audit logs'),
        ('public', 'admin_audit_logs', 'Active Super Admins read audit logs'),
        ('public', 'admin_panchayat_assignments', 'Super admins and admins read assignments'),
        ('public', 'admin_panchayat_assignments', 'Super admins manage assignments'),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins read assignments'),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins manage assignments')
    )
      and policy.schemaname in ('public', 'storage')
      and policy.tablename in (
        'profiles',
        'panchayats',
        'questions',
        'surveys',
        'answers',
        'admin_audit_logs',
        'admin_panchayat_assignments',
        'objects'
      )
  ) then
    raise exception 'An unrecognized policy exists on an authorization table; review the live policies before applying this migration';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as helper
    where helper.oid = to_regprocedure('public.current_profile_is_active()')
      and helper.prosecdef
      and helper.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(helper.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) then
    raise exception 'current_profile_is_active() must be a postgres-owned SECURITY DEFINER with a fixed search_path';
  end if;
end;
$preflight$;

create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select profile.role
  from public.profiles as profile
  where profile.id = auth.uid()
    and profile.is_active
    and profile.role in ('super_admin', 'panchayat_admin', 'panchayat');
$function$;

alter function public.current_profile_role() owner to postgres;
revoke all on function public.current_profile_role() from public, anon;
grant execute on function public.current_profile_role() to authenticated;

create or replace function public.current_profile_panchayat_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select profile.panchayat_id
  from public.profiles as profile
  where profile.id = auth.uid()
    and profile.is_active
    and profile.role in ('super_admin', 'panchayat_admin', 'panchayat');
$function$;

alter function public.current_profile_panchayat_id() owner to postgres;
revoke all on function public.current_profile_panchayat_id() from public, anon;
grant execute on function public.current_profile_panchayat_id() to authenticated;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.role = 'super_admin'
      and profile.is_active
  );
$function$;

alter function public.is_super_admin() owner to postgres;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select public.is_super_admin();
$function$;

alter function public.is_admin() owner to postgres;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.is_panchayat_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.role = 'panchayat_admin'
      and profile.is_active
  );
$function$;

alter function public.is_panchayat_admin() owner to postgres;
revoke all on function public.is_panchayat_admin() from public, anon;
grant execute on function public.is_panchayat_admin() to authenticated;

create or replace function public.can_access_panchayat(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
      and (
        profile.role = 'super_admin'
        or (
          profile.role in ('panchayat_admin', 'panchayat')
          and profile.panchayat_id = p_id
          and exists (
            select 1
            from public.panchayats as panchayat
            where panchayat.id = p_id
              and panchayat.is_active
          )
        )
      )
  );
$function$;

alter function public.can_access_panchayat(uuid) owner to postgres;
revoke all on function public.can_access_panchayat(uuid) from public, anon;
grant execute on function public.can_access_panchayat(uuid) to authenticated;

create or replace function public.current_panchayat_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select profile.panchayat_id
  from public.profiles as profile
  join public.panchayats as panchayat on panchayat.id = profile.panchayat_id
  where profile.id = auth.uid()
    and profile.role = 'panchayat'
    and profile.is_active
    and panchayat.is_active;
$function$;

alter function public.current_panchayat_id() owner to postgres;
revoke all on function public.current_panchayat_id() from public, anon;
grant execute on function public.current_panchayat_id() to authenticated;

create or replace function public.guard_profile_identity_activity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if new.id is distinct from old.id then
    raise exception 'Profile identity cannot be changed'
      using errcode = '42501';
  end if;

  if new.is_active is distinct from old.is_active
    and auth.uid() is not null
    and (
      not public.current_profile_is_active()
      or not public.is_super_admin()
    )
  then
    raise exception 'Only an active Super Admin may change profile activity'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

alter function public.guard_profile_identity_activity() owner to postgres;
revoke all on function public.guard_profile_identity_activity() from public, anon, authenticated;

create or replace function public.protect_profile_role_assignments()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is not null
    and not public.is_super_admin()
    and (
      new.role is distinct from old.role
      or new.panchayat_id is distinct from old.panchayat_id
    )
  then
    raise exception 'Only a Super Admin may change profile roles or Panchayat assignments'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

alter function public.protect_profile_role_assignments() owner to postgres;
revoke all on function public.protect_profile_role_assignments() from public, anon, authenticated;

drop policy if exists "Users can view their profile" on public.profiles;
drop policy if exists "Users can view authorized profiles" on public.profiles;
drop policy if exists "Admins manage profiles" on public.profiles;
drop policy if exists "Authorized administrators manage profiles" on public.profiles;

create policy "Active users can view authorized profiles"
  on public.profiles for select
  to authenticated
  using (
    public.current_profile_is_active()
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

revoke all privileges on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated, service_role;
grant insert, update on table public.profiles to service_role;

drop policy if exists "Panchayats read own account" on public.panchayats;
drop policy if exists "Admins manage panchayats" on public.panchayats;
drop policy if exists "Authorized users read Panchayats" on public.panchayats;
drop policy if exists "Super admins manage all Panchayats" on public.panchayats;
drop policy if exists "Admins manage assigned Panchayats" on public.panchayats;

create policy "Active users read authorized Panchayats"
  on public.panchayats for select
  to authenticated
  using (
    public.current_profile_is_active()
    and (public.is_super_admin() or public.can_access_panchayat(id))
  );

create policy "Active Super Admins manage Panchayats"
  on public.panchayats for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Authenticated users read active questions" on public.questions;
drop policy if exists "Admins manage questions" on public.questions;
drop policy if exists "Administrative users manage questions" on public.questions;

create policy "Active users read active questions"
  on public.questions for select
  to authenticated
  using (
    public.current_profile_is_active()
    and (is_active or public.is_admin())
  );

create policy "Active Super Admins manage questions"
  on public.questions for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Panchayats read own surveys" on public.surveys;
drop policy if exists "Panchayats insert own surveys" on public.surveys;
drop policy if exists "Panchayats update own surveys" on public.surveys;
drop policy if exists "Admins manage surveys" on public.surveys;
drop policy if exists "Authorized users read surveys" on public.surveys;
drop policy if exists "Survey operators insert own surveys" on public.surveys;
drop policy if exists "Survey operators update own surveys" on public.surveys;
drop policy if exists "Administrators manage surveys" on public.surveys;

create policy "Active users read authorized surveys"
  on public.surveys for select
  to authenticated
  using (
    public.current_profile_is_active()
    and public.can_access_panchayat(panchayat_id)
  );

create policy "Active Survey Operators insert own surveys"
  on public.surveys for insert
  to authenticated
  with check (
    public.current_profile_is_active()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

create policy "Active Survey Operators update own surveys"
  on public.surveys for update
  to authenticated
  using (
    public.current_profile_is_active()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  )
  with check (
    public.current_profile_is_active()
    and public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

create policy "Active Super Admins manage surveys"
  on public.surveys for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Panchayats read own answers" on public.answers;
drop policy if exists "Panchayats insert own answers" on public.answers;
drop policy if exists "Admins manage answers" on public.answers;
drop policy if exists "Authorized users read answers" on public.answers;
drop policy if exists "Survey operators insert own answers" on public.answers;
drop policy if exists "Administrators manage answers" on public.answers;

create policy "Active users read authorized answers"
  on public.answers for select
  to authenticated
  using (
    public.current_profile_is_active()
    and exists (
      select 1
      from public.surveys as survey
      where survey.id = answers.survey_id
        and public.can_access_panchayat(survey.panchayat_id)
    )
  );

create policy "Active Survey Operators insert own answers"
  on public.answers for insert
  to authenticated
  with check (
    public.current_profile_is_active()
    and public.current_profile_role() = 'panchayat'
    and exists (
      select 1
      from public.surveys as survey
      where survey.id = answers.survey_id
        and survey.panchayat_id = public.current_panchayat_id()
    )
  );

create policy "Active Super Admins manage answers"
  on public.answers for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Panchayats upload own survey audio" on storage.objects;
drop policy if exists "Panchayats read own survey audio" on storage.objects;
drop policy if exists "Admins manage survey audio" on storage.objects;
drop policy if exists "Survey operators upload own audio" on storage.objects;
drop policy if exists "Authorized users read survey audio" on storage.objects;
drop policy if exists "Super admins manage survey audio" on storage.objects;
drop policy if exists "Scoped administrators update survey audio" on storage.objects;
drop policy if exists "Scoped administrators delete survey audio" on storage.objects;

create policy "Active Survey Operators upload own audio"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'survey-audio'
    and public.current_profile_is_active()
    and public.current_profile_role() = 'panchayat'
    and (storage.foldername(name))[1] = public.current_panchayat_id()::text
  );

create policy "Active Super Admins manage survey audio"
  on storage.objects for all
  to authenticated
  using (
    bucket_id = 'survey-audio'
    and public.is_super_admin()
  )
  with check (
    bucket_id = 'survey-audio'
    and public.is_super_admin()
  );

drop policy if exists "Admin audit logs" on public.admin_audit_logs;
drop policy if exists "Authorized audit log read" on public.admin_audit_logs;
drop policy if exists "Authorized users read audit logs" on public.admin_audit_logs;

create policy "Active Super Admins read audit logs"
  on public.admin_audit_logs for select
  to authenticated
  using (public.is_super_admin());

drop policy if exists "Super admins and admins read assignments" on public.admin_panchayat_assignments;
drop policy if exists "Super admins manage assignments" on public.admin_panchayat_assignments;

create policy "Active Super Admins read assignments"
  on public.admin_panchayat_assignments for select
  to authenticated
  using (public.is_super_admin());

create policy "Active Super Admins manage assignments"
  on public.admin_panchayat_assignments for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());
