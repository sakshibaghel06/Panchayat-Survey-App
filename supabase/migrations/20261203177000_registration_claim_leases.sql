do $preflight$
begin
  if to_regclass('public.registration_requests') is null
    or to_regclass('public.profiles') is null
    or not exists (
      select 1
      from information_schema.columns as claim_column
      where claim_column.table_schema = 'public'
        and claim_column.table_name = 'registration_requests'
        and claim_column.column_name = 'review_claim_id'
    )
    or not exists (
      select 1
      from information_schema.columns as claim_column
      where claim_column.table_schema = 'public'
        and claim_column.table_name = 'registration_requests'
        and claim_column.column_name = 'review_claimed_at'
        and claim_column.data_type = 'timestamp with time zone'
    )
    or to_regprocedure('public.claim_registration_request(uuid)') is null
    or to_regprocedure('public.renew_registration_request_claim(uuid,uuid)') is not null
    or to_regprocedure('public.find_registration_invited_identity(uuid)') is not null
    or to_regprocedure('public.release_registration_request_claim(uuid,uuid)') is null
    or to_regprocedure('public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)') is null
  then
    raise exception 'The registration request claim migration must be installed before adding claim leases';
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
    raise exception 'Expected postgres and service_role privileges were not found';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as claim_function
    where claim_function.oid = to_regprocedure('public.claim_registration_request(uuid)')
      and claim_function.prosecdef
      and claim_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(claim_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as finalize_function
    where finalize_function.oid = to_regprocedure('public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)')
      and finalize_function.prosecdef
      and finalize_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(finalize_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as release_function
    where release_function.oid = to_regprocedure('public.release_registration_request_claim(uuid,uuid)')
      and release_function.prosecdef
      and release_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(release_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) then
    raise exception 'Existing claim, release, and finalization functions do not match the reviewed SECURITY DEFINER contract';
  end if;

  if not has_function_privilege('service_role', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
  then
    raise exception 'Registration claim and finalization grants do not match the service-role-only contract';
  end if;
end;
$preflight$;

create or replace function public.claim_registration_request(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_claim_id uuid;
begin
  update public.registration_requests
  set
    review_claim_id = gen_random_uuid(),
    review_claimed_at = clock_timestamp()
  where id = p_request_id
    and status = 'pending'
    and (
      review_claim_id is null
      or review_claimed_at <= clock_timestamp() - interval '15 minutes'
    )
  returning review_claim_id into v_claim_id;

  if v_claim_id is null then
    raise exception 'Registration request is already being reviewed or has already been processed';
  end if;

  return v_claim_id;
end;
$function$;

alter function public.claim_registration_request(uuid) owner to postgres;
revoke all on function public.claim_registration_request(uuid) from public, anon, authenticated;
grant execute on function public.claim_registration_request(uuid) to service_role;

create function public.renew_registration_request_claim(
  p_request_id uuid,
  p_claim_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  update public.registration_requests
  set review_claimed_at = clock_timestamp()
  where id = p_request_id
    and status = 'pending'
    and review_claim_id = p_claim_id
    and review_claimed_at > clock_timestamp() - interval '15 minutes';

  return found;
end;
$function$;

alter function public.renew_registration_request_claim(uuid, uuid) owner to postgres;
revoke all on function public.renew_registration_request_claim(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renew_registration_request_claim(uuid, uuid) to service_role;

create function public.find_registration_invited_identity(p_request_id uuid)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select auth_user.id
  from public.registration_requests as request
  join auth.users as auth_user
    on lower(auth_user.email) = lower(btrim(request.email))
  where request.id = p_request_id
    and request.status = 'pending'
    and auth_user.raw_user_meta_data ->> 'registration_request_id' = p_request_id::text
    and not exists (
      select 1
      from public.profiles as profile
      where profile.id = auth_user.id
    )
  limit 1;
$function$;

alter function public.find_registration_invited_identity(uuid) owner to postgres;
revoke all on function public.find_registration_invited_identity(uuid) from public, anon, authenticated;
grant execute on function public.find_registration_invited_identity(uuid) to service_role;

create or replace function public.finalize_registration_request(
  p_request_id uuid,
  p_claim_id uuid,
  p_reviewer_id uuid,
  p_account_id uuid,
  p_decision text,
  p_assigned_role text,
  p_assigned_panchayat_id uuid,
  p_decision_note text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_request public.registration_requests%rowtype;
  v_account_email text;
begin
  select *
  into v_request
  from public.registration_requests
  where id = p_request_id
    and status = 'pending'
    and review_claim_id = p_claim_id
    and review_claimed_at > clock_timestamp() - interval '15 minutes'
  for update;

  if not found then
    raise exception 'Registration request review claim is invalid, expired, or no longer active';
  end if;

  if p_reviewer_id is null
    or not exists (select 1 from auth.users where id = p_reviewer_id)
  then
    raise exception 'A valid reviewing account is required';
  end if;

  if p_decision = 'rejected' then
    if p_account_id is not null
      or p_assigned_role is not null
      or p_assigned_panchayat_id is not null
    then
      raise exception 'A rejected request cannot receive an account or role assignment';
    end if;

    update public.registration_requests
    set
      status = 'rejected',
      reviewed_by = p_reviewer_id,
      reviewed_at = now(),
      decision_note = nullif(btrim(p_decision_note), ''),
      review_claim_id = null,
      review_claimed_at = null
    where id = p_request_id;
    return;
  end if;

  if p_decision is distinct from 'approved'
    or p_account_id is null
    or p_assigned_role is null
    or p_assigned_role not in ('super_admin', 'panchayat_admin', 'panchayat')
  then
    raise exception 'A valid approval decision, Auth identity, and application role are required';
  end if;

  if p_assigned_role = 'super_admin' then
    if p_assigned_panchayat_id is not null then
      raise exception 'Super Admin accounts cannot be assigned to a Panchayat';
    end if;
  elsif p_assigned_panchayat_id is null or not exists (
    select 1
    from public.panchayats
    where id = p_assigned_panchayat_id
      and is_active
  ) then
    raise exception 'An active Panchayat must be selected for this account';
  end if;

  select lower(auth_user.email)
  into v_account_email
  from auth.users as auth_user
  where auth_user.id = p_account_id;

  if v_account_email is null or v_account_email <> lower(btrim(v_request.email)) then
    raise exception 'The invited Auth identity does not match the registration request';
  end if;

  insert into public.profiles (id, role, panchayat_id, is_active)
  values (
    p_account_id,
    p_assigned_role,
    p_assigned_panchayat_id,
    true
  );

  update public.registration_requests
  set
    status = 'approved',
    reviewed_by = p_reviewer_id,
    reviewed_at = now(),
    decision_note = nullif(btrim(p_decision_note), ''),
    assigned_role = p_assigned_role,
    assigned_panchayat_id = p_assigned_panchayat_id,
    account_id = p_account_id,
    review_claim_id = null,
    review_claimed_at = null
  where id = p_request_id;
end;
$function$;

alter function public.finalize_registration_request(
  uuid, uuid, uuid, uuid, text, text, uuid, text
) owner to postgres;
revoke all on function public.finalize_registration_request(
  uuid, uuid, uuid, uuid, text, text, uuid, text
) from public, anon, authenticated;
grant execute on function public.finalize_registration_request(
  uuid, uuid, uuid, uuid, text, text, uuid, text
) to service_role;

do $postflight$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc as claim_function
    where claim_function.oid = to_regprocedure('public.claim_registration_request(uuid)')
      and pg_get_functiondef(claim_function.oid) ilike '%interval ''15 minutes''%'
      and claim_function.prosecdef
      and claim_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(claim_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as renewal_function
    where renewal_function.oid = to_regprocedure('public.renew_registration_request_claim(uuid,uuid)')
      and pg_get_functiondef(renewal_function.oid) ilike '%interval ''15 minutes''%'
      and renewal_function.prosecdef
      and renewal_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(renewal_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as invited_identity_function
    where invited_identity_function.oid = to_regprocedure('public.find_registration_invited_identity(uuid)')
      and invited_identity_function.prosecdef
      and invited_identity_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(invited_identity_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
      and pg_get_functiondef(invited_identity_function.oid) ilike '%registration_request_id%'
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as finalize_function
    where finalize_function.oid = to_regprocedure('public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)')
      and pg_get_functiondef(finalize_function.oid) ilike '%interval ''15 minutes''%'
      and finalize_function.prosecdef
      and finalize_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(finalize_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) or not exists (
    select 1
    from pg_catalog.pg_proc as release_function
    where release_function.oid = to_regprocedure('public.release_registration_request_claim(uuid,uuid)')
      and release_function.prosecdef
      and release_function.proowner = (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'postgres')
      and coalesce(release_function.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public']
  ) then
    raise exception 'Registration claim lease definitions or function security settings are incorrect';
  end if;

  if not has_function_privilege('service_role', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.renew_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.find_registration_invited_identity(uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.claim_registration_request(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.renew_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.renew_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.find_registration_invited_identity(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.find_registration_invited_identity(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.release_registration_request_claim(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.finalize_registration_request(uuid,uuid,uuid,uuid,text,text,uuid,text)', 'EXECUTE')
  then
    raise exception 'Registration claim and finalization grants changed unexpectedly';
  end if;
end;
$postflight$;
