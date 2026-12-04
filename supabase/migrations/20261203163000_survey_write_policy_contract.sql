do $preflight$
declare
  v_function record;
  v_definition text;
  v_policy_count integer;
begin
  if to_regclass('public.surveys') is null
    or to_regclass('public.answers') is null
    or to_regclass('public.profiles') is null
    or to_regclass('public.panchayats') is null
    or to_regclass('public.questions') is null
    or to_regclass('public.admin_audit_logs') is null
    or to_regclass('public.admin_panchayat_assignments') is null
    or to_regclass('storage.objects') is null
  then
    raise exception 'Expected authorization tables are missing; review the deployed schema before applying this migration';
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
    raise exception 'RLS must be enabled on every application authorization table';
  end if;

  if to_regprocedure('public.current_profile_is_active()') is null
    or to_regprocedure('public.current_profile_can_access_application()') is null
    or to_regprocedure('public.current_profile_role()') is null
    or to_regprocedure('public.current_panchayat_id()') is null
    or to_regprocedure('public.can_access_panchayat(uuid)') is null
    or to_regprocedure('public.is_super_admin()') is null
    or to_regprocedure('public.is_admin()') is null
  then
    raise exception 'Expected active-role and Panchayat authorization helpers are missing';
  end if;

  if (
    select count(*)
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname = 'submit_survey'
  ) <> 2
    or to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)') is null
    or to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb)') is null
  then
    raise exception 'Unexpected submit_survey overloads; review all deployed RPC signatures and grants';
  end if;

  for v_function in
    select
      proc.oid,
      proc.prosecdef,
      owner_role.rolname as owner_name,
      coalesce(proc.proconfig, array[]::text[]) as config
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_namespace as namespace on namespace.oid = proc.pronamespace
    join pg_catalog.pg_roles as owner_role on owner_role.oid = proc.proowner
    where namespace.nspname = 'public'
      and proc.proname = 'submit_survey'
  loop
    if not v_function.prosecdef
      or v_function.owner_name <> 'postgres'
      or not (
        v_function.config @> array['search_path=public']
        or v_function.config @> array['search_path=pg_catalog, public']
      )
    then
      raise exception 'Every submit_survey overload must be postgres-owned SECURITY DEFINER with a fixed search_path';
    end if;
  end loop;

  for v_function in
    select
      proc.oid,
      proc.prosecdef,
      owner_role.rolname as owner_name,
      coalesce(proc.proconfig, array[]::text[]) as config
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_namespace as namespace on namespace.oid = proc.pronamespace
    join pg_catalog.pg_roles as owner_role on owner_role.oid = proc.proowner
    where proc.oid in (
      to_regprocedure('public.current_profile_is_active()'),
      to_regprocedure('public.current_profile_can_access_application()'),
      to_regprocedure('public.current_profile_role()'),
      to_regprocedure('public.current_panchayat_id()'),
      to_regprocedure('public.can_access_panchayat(uuid)'),
      to_regprocedure('public.is_super_admin()'),
      to_regprocedure('public.is_admin()')
    )
  loop
    if not v_function.prosecdef
      or v_function.owner_name <> 'postgres'
      or not (v_function.config @> array['search_path=pg_catalog, public'])
      or not has_function_privilege('authenticated', v_function.oid, 'EXECUTE')
      or has_function_privilege('anon', v_function.oid, 'EXECUTE')
    then
      raise exception 'An authorization helper has unexpected ownership, search_path, or execute grants';
    end if;
  end loop;

  v_definition := lower(pg_get_functiondef(
    to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)')
  ));
  if position('explicit survey consent timestamp is required' in v_definition) = 0
    or position('all required survey questions must be answered' in v_definition) = 0
    or position('unknown or inactive survey question' in v_definition) = 0
    or position('v_panchayat_id := public.current_panchayat_id()' in v_definition) = 0
  then
    raise exception 'The validated submit_survey implementation differs from the reviewed contract';
  end if;

  v_definition := lower(pg_get_functiondef(
    to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb)')
  ));
  if position('public.submit_survey(' in v_definition) = 0
    or position('null' in v_definition) = 0
    or position('false' in v_definition) = 0
  then
    raise exception 'The compatibility submit_survey overload differs from the reviewed wrapper';
  end if;

  with expected(
    schemaname,
    tablename,
    policyname,
    cmd,
    required_qual,
    required_check
  ) as (
    values
      ('public', 'profiles', 'Active users can view authorized profiles', 'SELECT',
        array['current_profile_can_access_application()', 'id = auth.uid()', 'is_super_admin()', 'current_profile_role()', 'role = ''panchayat''', 'current_profile_panchayat_id()', 'can_access_panchayat(']::text[], null::text[]),
      ('public', 'panchayats', 'Active users read authorized Panchayats', 'SELECT',
        array['current_profile_can_access_application()', 'is_super_admin()', 'can_access_panchayat(']::text[], null::text[]),
      ('public', 'panchayats', 'Active Super Admins manage Panchayats', 'ALL',
        array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
      ('public', 'questions', 'Active users read active questions', 'SELECT',
        array['current_profile_can_access_application()', 'is_active', 'is_admin()']::text[], null::text[]),
      ('public', 'questions', 'Active Super Admins manage questions', 'ALL',
        array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
      ('public', 'surveys', 'Active users read authorized surveys', 'SELECT',
        array['current_profile_can_access_application()', 'can_access_panchayat(']::text[], null::text[]),
      ('public', 'surveys', 'Active Survey Operators insert own surveys', 'INSERT',
        null::text[], array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[]),
      ('public', 'surveys', 'Active Survey Operators update own surveys', 'UPDATE',
        array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[],
        array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[]),
      ('public', 'surveys', 'Active Super Admins manage surveys', 'ALL',
        array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
      ('public', 'answers', 'Active users read authorized answers', 'SELECT',
        array['current_profile_can_access_application()', 'exists', 'can_access_panchayat(']::text[], null::text[]),
      ('public', 'answers', 'Active Survey Operators insert own answers', 'INSERT',
        null::text[], array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'current_panchayat_id()', 'exists', 'survey.panchayat_id']::text[]),
      ('public', 'answers', 'Active Super Admins manage answers', 'ALL',
        array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
      ('storage', 'objects', 'Active Survey Operators upload own audio', 'INSERT',
        null::text[], array['bucket_id', 'survey-audio', 'current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'foldername(name)', 'current_panchayat_id()']::text[]),
      ('storage', 'objects', 'Active Super Admins manage survey audio', 'ALL',
        array['bucket_id', 'survey-audio', 'is_super_admin()']::text[], array['bucket_id', 'survey-audio', 'is_super_admin()']::text[]),
      ('public', 'admin_audit_logs', 'Active Super Admins read audit logs', 'SELECT',
        array['is_super_admin()']::text[], null::text[]),
      ('public', 'admin_panchayat_assignments', 'Active Super Admins read assignments', 'SELECT',
        array['is_super_admin()']::text[], null::text[]),
      ('public', 'admin_panchayat_assignments', 'Active Super Admins manage assignments', 'ALL',
        array['is_super_admin()']::text[], array['is_super_admin()']::text[])
  )
  select count(*)
  into v_policy_count
  from pg_catalog.pg_policies as policy
  where (policy.schemaname, policy.tablename) in (
    ('public', 'profiles'),
    ('public', 'panchayats'),
    ('public', 'questions'),
    ('public', 'surveys'),
    ('public', 'answers'),
    ('public', 'admin_audit_logs'),
    ('public', 'admin_panchayat_assignments'),
    ('storage', 'objects')
  );

  if v_policy_count <> 17 then
    raise exception 'Unexpected number of policies on authorization tables; review deployed policies before applying this migration';
  end if;

  if exists (
    with expected(
      schemaname,
      tablename,
      policyname,
      cmd,
      required_qual,
      required_check
    ) as (
      values
        ('public', 'profiles', 'Active users can view authorized profiles', 'SELECT',
          array['current_profile_can_access_application()', 'id = auth.uid()', 'is_super_admin()', 'current_profile_role()', 'role = ''panchayat''', 'current_profile_panchayat_id()', 'can_access_panchayat(']::text[], null::text[]),
        ('public', 'panchayats', 'Active users read authorized Panchayats', 'SELECT',
          array['current_profile_can_access_application()', 'is_super_admin()', 'can_access_panchayat(']::text[], null::text[]),
        ('public', 'panchayats', 'Active Super Admins manage Panchayats', 'ALL',
          array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
        ('public', 'questions', 'Active users read active questions', 'SELECT',
          array['current_profile_can_access_application()', 'is_active', 'is_admin()']::text[], null::text[]),
        ('public', 'questions', 'Active Super Admins manage questions', 'ALL',
          array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
        ('public', 'surveys', 'Active users read authorized surveys', 'SELECT',
          array['current_profile_can_access_application()', 'can_access_panchayat(']::text[], null::text[]),
        ('public', 'surveys', 'Active Survey Operators insert own surveys', 'INSERT',
          null::text[], array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[]),
        ('public', 'surveys', 'Active Survey Operators update own surveys', 'UPDATE',
          array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[],
          array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'panchayat_id = current_panchayat_id()']::text[]),
        ('public', 'surveys', 'Active Super Admins manage surveys', 'ALL',
          array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
        ('public', 'answers', 'Active users read authorized answers', 'SELECT',
          array['current_profile_can_access_application()', 'exists', 'can_access_panchayat(']::text[], null::text[]),
        ('public', 'answers', 'Active Survey Operators insert own answers', 'INSERT',
          null::text[], array['current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'current_panchayat_id()', 'exists', 'survey.panchayat_id']::text[]),
        ('public', 'answers', 'Active Super Admins manage answers', 'ALL',
          array['is_super_admin()']::text[], array['is_super_admin()']::text[]),
        ('storage', 'objects', 'Active Survey Operators upload own audio', 'INSERT',
          null::text[], array['bucket_id', 'survey-audio', 'current_profile_can_access_application()', 'current_profile_role()', '''panchayat''', 'foldername(name)', 'current_panchayat_id()']::text[]),
        ('storage', 'objects', 'Active Super Admins manage survey audio', 'ALL',
          array['bucket_id', 'survey-audio', 'is_super_admin()']::text[], array['bucket_id', 'survey-audio', 'is_super_admin()']::text[]),
        ('public', 'admin_audit_logs', 'Active Super Admins read audit logs', 'SELECT',
          array['is_super_admin()']::text[], null::text[]),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins read assignments', 'SELECT',
          array['is_super_admin()']::text[], null::text[]),
        ('public', 'admin_panchayat_assignments', 'Active Super Admins manage assignments', 'ALL',
          array['is_super_admin()']::text[], array['is_super_admin()']::text[])
    )
    select 1
    from expected
    left join pg_catalog.pg_policies as policy
      on policy.schemaname = expected.schemaname
      and policy.tablename = expected.tablename
      and policy.policyname = expected.policyname
    where policy.policyname is null
      or policy.cmd <> expected.cmd
      or policy.permissive <> 'PERMISSIVE'
      or policy.roles::text <> '{authenticated}'
      or exists (
        select 1
        from unnest(coalesce(expected.required_qual, array[]::text[])) as token(value)
        where position(lower(token.value) in lower(coalesce(policy.qual, ''))) = 0
      )
      or exists (
        select 1
        from unnest(coalesce(expected.required_check, array[]::text[])) as token(value)
        where position(lower(token.value) in lower(coalesce(policy.with_check, ''))) = 0
      )
      or (
        expected.tablename in ('surveys', 'answers')
        and (
          lower(coalesce(policy.qual, '')) ~ '\m(or)\M'
          or lower(coalesce(policy.with_check, '')) ~ '\m(or)\M'
        )
      )
      or (
        (expected.schemaname, expected.tablename, expected.policyname) not in (
          ('public', 'questions', 'Active users read active questions'),
          ('public', 'panchayats', 'Active users read authorized Panchayats'),
          ('public', 'profiles', 'Active users can view authorized profiles')
        )
        and (
          lower(coalesce(policy.qual, '')) ~ '\m(or)\M'
          or lower(coalesce(policy.with_check, '')) ~ '\m(or)\M'
        )
      )
      or (
        expected.schemaname = 'public'
        and expected.tablename = 'profiles'
        and expected.policyname = 'Active users can view authorized profiles'
        and (
          select count(*)
          from regexp_matches(lower(coalesce(policy.qual, '')), '\mor\M', 'g')
        ) <> 2
      )
      or (
        expected.schemaname = 'public'
        and expected.tablename = 'panchayats'
        and expected.policyname = 'Active users read authorized Panchayats'
        and (
          select count(*)
          from regexp_matches(lower(coalesce(policy.qual, '')), '\mor\M', 'g')
        ) <> 1
      )
      or (
        expected.schemaname = 'public'
        and expected.tablename = 'questions'
        and expected.policyname = 'Active users read active questions'
        and (
          select count(*)
          from regexp_matches(lower(coalesce(policy.qual, '')), '\mor\M', 'g')
        ) <> 1
      )
      or lower(coalesce(policy.qual, '') || ' ' || coalesce(policy.with_check, '')) ~ '\mtrue\M'
  ) then
    raise exception 'An authorization policy has an unexpected command, role, permissiveness, or predicate; inspect its full definition before applying this migration';
  end if;

  if to_regprocedure('public.current_profile_is_active()') is null
    or not has_function_privilege('authenticated', 'public.current_profile_is_active()', 'EXECUTE')
    or has_function_privilege('anon', 'public.current_profile_is_active()', 'EXECUTE')
  then
    raise exception 'Profile activity helper grants differ from the reviewed contract';
  end if;

  if not has_table_privilege('authenticated', 'public.surveys', 'SELECT')
    or not has_table_privilege('authenticated', 'public.answers', 'SELECT')
  then
    raise exception 'Authenticated survey and answer reads must remain available';
  end if;
end;
$preflight$;

alter function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb,
  timestamptz,
  boolean
) set search_path = pg_catalog, public;

alter function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb
) set search_path = pg_catalog, public;

revoke all privileges on table public.surveys, public.answers from public, anon, authenticated;
grant select on table public.surveys, public.answers to authenticated;

revoke all on function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb,
  timestamptz,
  boolean
) from public, anon;
grant execute on function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb,
  timestamptz,
  boolean
) to authenticated;

revoke all on function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb
) from public, anon;
grant execute on function public.submit_survey(
  uuid,
  timestamptz,
  timestamptz,
  double precision,
  double precision,
  double precision,
  text,
  text,
  jsonb
) to authenticated;

do $postflight$
begin
  if not has_table_privilege('authenticated', 'public.surveys', 'SELECT')
    or not has_table_privilege('authenticated', 'public.answers', 'SELECT')
    or has_table_privilege('authenticated', 'public.surveys', 'INSERT')
    or has_table_privilege('authenticated', 'public.surveys', 'UPDATE')
    or has_table_privilege('authenticated', 'public.surveys', 'DELETE')
    or has_table_privilege('authenticated', 'public.answers', 'INSERT')
    or has_table_privilege('authenticated', 'public.answers', 'UPDATE')
    or has_table_privilege('authenticated', 'public.answers', 'DELETE')
    or has_table_privilege('anon', 'public.surveys', 'SELECT')
    or has_table_privilege('anon', 'public.surveys', 'INSERT')
    or has_table_privilege('anon', 'public.answers', 'SELECT')
    or has_table_privilege('anon', 'public.answers', 'INSERT')
  then
    raise exception 'Survey and answer privileges do not match the restricted-write contract';
  end if;

  if has_function_privilege(
      'anon',
      'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)',
      'EXECUTE'
    )
    or has_function_privilege(
      'anon',
      'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb)',
      'EXECUTE'
    )
    or not has_function_privilege(
      'authenticated',
      'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)',
      'EXECUTE'
    )
    or not has_function_privilege(
      'authenticated',
      'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb)',
      'EXECUTE'
    )
  then
    raise exception 'submit_survey overload grants do not match the reviewed contract';
  end if;
end;
$postflight$;
