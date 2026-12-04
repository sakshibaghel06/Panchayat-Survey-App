do $preflight$
declare
  v_banned_until_type text;
  v_active_column_type text;
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles is missing; inspect the live schema before applying this migration';
  end if;

  if to_regclass('auth.users') is null then
    raise exception 'auth.users is missing; inspect the live Auth schema before applying this migration';
  end if;

  select data_type
  into v_banned_until_type
  from information_schema.columns
  where table_schema = 'auth'
    and table_name = 'users'
    and column_name = 'banned_until';

  if v_banned_until_type is null then
    raise exception 'auth.users.banned_until is missing; review the Auth ban representation before backfilling profiles';
  end if;

  if v_banned_until_type not in ('timestamp with time zone', 'character varying', 'text') then
    raise exception 'Unsupported auth.users.banned_until type: %', v_banned_until_type;
  end if;

  if to_regprocedure('public.is_super_admin()') is null
    or to_regprocedure('public.protect_profile_role_assignments()') is null
    or not exists (
      select 1
      from pg_catalog.pg_trigger as profile_trigger
      where profile_trigger.tgrelid = 'public.profiles'::regclass
        and profile_trigger.tgname = 'protect_profile_role_assignments'
        and not profile_trigger.tgisinternal
        and profile_trigger.tgfoid = to_regprocedure('public.protect_profile_role_assignments()')
    )
  then
    raise exception 'Expected Super Admin helper and profile assignment trigger were not found; inspect the live authorization schema';
  end if;

  if to_regprocedure('public.current_profile_is_active()') is not null
    or to_regprocedure('public.guard_profile_identity_activity()') is not null
    or exists (
      select 1
      from pg_catalog.pg_trigger as profile_trigger
      where profile_trigger.tgrelid = 'public.profiles'::regclass
        and profile_trigger.tgname = 'profiles_identity_activity_guard'
        and not profile_trigger.tgisinternal
    )
  then
    raise exception 'A Phase 2D.1 helper or trigger name already exists; inspect the live schema before applying this migration';
  end if;

  select data_type
  into v_active_column_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'profiles'
    and column_name = 'is_active';

  if v_active_column_type is not null and v_active_column_type <> 'boolean' then
    raise exception 'public.profiles.is_active exists with unexpected type: %', v_active_column_type;
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'postgres'
      and (rolsuper or rolbypassrls)
  ) then
    raise exception 'The postgres role must bypass RLS so the profile helper cannot recurse through profiles policies';
  end if;

  perform nullif(btrim(auth_user.banned_until::text), '')::timestamptz
  from auth.users as auth_user
  where nullif(btrim(auth_user.banned_until::text), '') is not null
    and exists (
      select 1
      from public.profiles as profile
      where profile.id = auth_user.id
    );
end;
$preflight$;

alter table public.profiles
  add column if not exists is_active boolean;

with auth_account_status as (
  select
    auth_user.id,
    nullif(btrim(auth_user.banned_until::text), '')::timestamptz as banned_until
  from auth.users as auth_user
  join public.profiles as profile on profile.id = auth_user.id
)
update public.profiles as profile
set is_active = case
  when account.banned_until > current_timestamp then false
  else coalesce(profile.is_active, true)
end
from auth_account_status as account
where account.id = profile.id
  and (
    profile.is_active is null
    or account.banned_until > current_timestamp
  );

do $validate_backfill$
begin
  if exists (
    select 1
    from public.profiles as profile
    left join auth.users as auth_user on auth_user.id = profile.id
    where profile.is_active is null
       or auth_user.id is null
  ) then
    raise exception 'Profile activity backfill was incomplete; review profile/Auth identity mappings before continuing';
  end if;
end;
$validate_backfill$;

alter table public.profiles
  alter column is_active set default true,
  alter column is_active set not null;

create function public.current_profile_is_active()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select coalesce(
    (
      select profile.is_active
      from public.profiles as profile
      where profile.id = auth.uid()
    ),
    false
  );
$function$;

alter function public.current_profile_is_active() owner to postgres;
revoke all on function public.current_profile_is_active() from public, anon;
grant execute on function public.current_profile_is_active() to authenticated;

create function public.guard_profile_identity_activity()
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

create trigger profiles_identity_activity_guard
before update on public.profiles
for each row
execute function public.guard_profile_identity_activity();
