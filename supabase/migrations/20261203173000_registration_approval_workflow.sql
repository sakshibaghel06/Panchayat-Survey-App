do $preflight$
begin
  if to_regclass('public.profiles') is null
    or to_regclass('public.panchayats') is null
    or to_regclass('auth.users') is null
  then
    raise exception 'Expected Auth, profile, and Panchayat relations are missing; review the live schema before applying this migration';
  end if;

  if to_regclass('public.registration_requests') is not null
    or to_regprocedure('public.finalize_registration_request(uuid,uuid,uuid,text,text,uuid,text)') is not null
  then
    raise exception 'A registration-request table or finalization function already exists; inspect the deployed workflow before applying this migration';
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
end;
$preflight$;

create table public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null
    check (char_length(btrim(full_name)) between 2 and 120),
  email text not null
    check (
      char_length(btrim(email)) between 5 and 254
      and btrim(email) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ),
  phone text
    check (phone is null or char_length(btrim(phone)) between 5 and 40),
  requested_panchayat_name text
    check (requested_panchayat_name is null or char_length(btrim(requested_panchayat_name)) <= 120),
  message text
    check (message is null or char_length(btrim(message)) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  decision_note text
    check (decision_note is null or char_length(btrim(decision_note)) <= 1000),
  assigned_role text
    check (assigned_role is null or assigned_role in ('super_admin', 'panchayat_admin', 'panchayat')),
  assigned_panchayat_id uuid references public.panchayats(id) on delete set null,
  account_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint registration_request_review_state_check check (
    (
      status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
      and assigned_role is null
      and assigned_panchayat_id is null
      and account_id is null
    )
    or (
      status = 'approved'
      and reviewed_at is not null
      and assigned_role is not null
      and (
        (assigned_role = 'super_admin' and assigned_panchayat_id is null)
        or (assigned_role in ('panchayat_admin', 'panchayat') and assigned_panchayat_id is not null)
      )
    )
    or (
      status = 'rejected'
      and reviewed_at is not null
      and assigned_role is null
      and assigned_panchayat_id is null
      and account_id is null
    )
  )
);

create index registration_requests_pending_created_idx
  on public.registration_requests (created_at desc)
  where status = 'pending';

create unique index registration_requests_unique_pending_email_idx
  on public.registration_requests (lower(btrim(email)))
  where status = 'pending';

alter table public.registration_requests enable row level security;

revoke all privileges on table public.registration_requests from public, anon, authenticated;
grant insert (full_name, email, phone, requested_panchayat_name, message)
  on table public.registration_requests to anon, authenticated;
grant select, insert, update, delete on table public.registration_requests to service_role;

create policy "Public may submit registration requests"
  on public.registration_requests for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and assigned_role is null
    and assigned_panchayat_id is null
    and account_id is null
  );

create function public.finalize_registration_request(
  p_request_id uuid,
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
  for update;

  if not found then
    raise exception 'Registration request was not found or has already been reviewed';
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
      decision_note = nullif(btrim(p_decision_note), '')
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
    account_id = p_account_id
  where id = p_request_id;
end;
$function$;

alter function public.finalize_registration_request(
  uuid, uuid, uuid, text, text, uuid, text
) owner to postgres;
revoke all on function public.finalize_registration_request(
  uuid, uuid, uuid, text, text, uuid, text
) from public, anon, authenticated;
grant execute on function public.finalize_registration_request(
  uuid, uuid, uuid, text, text, uuid, text
) to service_role;

do $postflight$
begin
  if not has_column_privilege(
    'anon',
    'public.registration_requests',
    'full_name',
    'INSERT'
  )
    or not has_column_privilege(
      'anon',
      'public.registration_requests',
      'email',
      'INSERT'
    )
    or has_column_privilege(
      'anon',
      'public.registration_requests',
      'assigned_role',
      'INSERT'
    )
    or has_column_privilege(
      'anon',
      'public.registration_requests',
      'assigned_panchayat_id',
      'INSERT'
    )
    or has_table_privilege('anon', 'public.registration_requests', 'SELECT')
    or has_table_privilege('authenticated', 'public.registration_requests', 'SELECT')
    or not has_function_privilege(
      'service_role',
      'public.finalize_registration_request(uuid,uuid,uuid,text,text,uuid,text)',
      'EXECUTE'
    )
    or has_function_privilege(
      'anon',
      'public.finalize_registration_request(uuid,uuid,uuid,text,text,uuid,text)',
      'EXECUTE'
    )
    or has_function_privilege(
      'authenticated',
      'public.finalize_registration_request(uuid,uuid,uuid,text,text,uuid,text)',
      'EXECUTE'
    )
  then
    raise exception 'Registration request grants do not match the public-submit/server-review contract';
  end if;
end;
$postflight$;
