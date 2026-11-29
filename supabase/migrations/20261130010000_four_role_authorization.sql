do $migration$
begin
  if exists (
    select 1
    from public.profiles
    where role not in ('super_admin', 'admin', 'panchayat_admin', 'panchayat')
  ) then
    raise exception 'Cannot add four-role constraint because profiles contains an unsupported role';
  end if;
end;
$migration$;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('super_admin', 'admin', 'panchayat_admin', 'panchayat'));

create table if not exists public.admin_panchayat_assignments (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  panchayat_id uuid not null references public.panchayats(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, panchayat_id)
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_panchayat_assignments_panchayat_idx
  on public.admin_panchayat_assignments(panchayat_id);
create index if not exists admin_audit_logs_actor_idx
  on public.admin_audit_logs(actor_id, created_at desc);

alter table public.admin_panchayat_assignments enable row level security;
alter table public.admin_audit_logs enable row level security;

create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select role
  from public.profiles
  where id = auth.uid();
$$;

create or replace function public.current_profile_panchayat_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select panchayat_id
  from public.profiles
  where id = auth.uid();
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'super_admin'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('super_admin', 'admin')
  );
$$;

create or replace function public.is_panchayat_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'panchayat_admin'
  );
$$;

create or replace function public.can_access_panchayat(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and (
        p.role = 'super_admin'
        or (
          p.role = 'admin'
          and exists (
            select 1
            from public.admin_panchayat_assignments a
            where a.profile_id = p.id
              and a.panchayat_id = p_id
              and exists (
                select 1
                from public.panchayats ph
                where ph.id = p_id
                  and ph.is_active = true
              )
          )
        )
        or (
          p.role = 'panchayat_admin'
          and p.panchayat_id = p_id
          and exists (
            select 1
            from public.panchayats ph
            where ph.id = p_id
              and ph.is_active = true
          )
        )
        or (
          p.role = 'panchayat'
          and p.panchayat_id = p_id
          and exists (
            select 1
            from public.panchayats ph
            where ph.id = p_id
              and ph.is_active = true
          )
        )
      )
  );
$$;

create or replace function public.current_panchayat_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select p.panchayat_id
  from public.profiles p
  join public.panchayats ph on ph.id = p.panchayat_id
  where p.id = auth.uid()
    and p.role = 'panchayat'
    and ph.is_active = true;
$$;

create or replace function public.log_admin_audit(
  p_action text,
  p_entity_type text default null,
  p_entity_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_id uuid;
begin
  if not (public.is_super_admin() or public.is_admin() or public.is_panchayat_admin()) then
    raise exception 'Administrative access required';
  end if;
  if p_action is null or char_length(btrim(p_action)) = 0
    or char_length(btrim(p_action)) > 100
    or lower(btrim(p_action)) not in (
      'create_panchayat',
      'update_panchayat',
      'set_panchayat_active',
      'create_account',
      'reset_account_password',
      'set_account_active',
      'assign_admin_panchayats',
      'reset_password'
    )
  then
    raise exception 'Invalid audit action';
  end if;
  if exists (
    select 1
    from jsonb_object_keys(coalesce(p_metadata, '{}'::jsonb)) key_name
    where lower(key_name) ~ '(password|token|secret|authorization|service_role)'
  ) then
    raise exception 'Sensitive values are not allowed in audit metadata';
  end if;

  insert into public.admin_audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  ) values (
    auth.uid(),
    btrim(p_action),
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.log_admin_audit(text,text,text,jsonb) from public;
revoke all on function public.log_admin_audit(text,text,text,jsonb) from authenticated;

revoke all on function public.current_profile_role() from public;
grant execute on function public.current_profile_role() to authenticated;
revoke all on function public.current_profile_panchayat_id() from public;
grant execute on function public.current_profile_panchayat_id() to authenticated;
revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.is_panchayat_admin() from public;
grant execute on function public.is_panchayat_admin() to authenticated;
revoke all on function public.can_access_panchayat(uuid) from public;
grant execute on function public.can_access_panchayat(uuid) to authenticated;
revoke all on function public.current_panchayat_id() from public;
grant execute on function public.current_panchayat_id() to authenticated;

drop policy if exists "Users can view their profile" on public.profiles;
drop policy if exists "Admins manage profiles" on public.profiles;

create policy "Users can view authorized profiles"
  on public.profiles for select
  using (
    id = auth.uid()
    or public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and role in ('admin', 'panchayat_admin', 'panchayat')
      and panchayat_id is not null
      and public.can_access_panchayat(panchayat_id)
    )
    or (
      public.current_profile_role() = 'panchayat_admin'
      and role = 'panchayat'
      and panchayat_id = public.current_profile_panchayat_id()
    )
  );

create policy "Authorized administrators manage profiles"
  on public.profiles for all
  using (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and role in ('panchayat_admin', 'panchayat')
      and panchayat_id is not null
      and public.can_access_panchayat(panchayat_id)
    )
    or (
      public.current_profile_role() = 'panchayat_admin'
      and panchayat_id = public.current_profile_panchayat_id()
      and role = 'panchayat'
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and role in ('panchayat_admin', 'panchayat')
      and panchayat_id is not null
      and public.can_access_panchayat(panchayat_id)
    )
    or (
      public.current_profile_role() = 'panchayat_admin'
      and panchayat_id = public.current_profile_panchayat_id()
      and role = 'panchayat'
    )
  );

create or replace function public.protect_profile_role_assignments()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if auth.uid() is not null
    and not public.is_super_admin()
    and (
      new.role is distinct from old.role
      or new.panchayat_id is distinct from old.panchayat_id
    )
  then
    raise exception 'Only a Super Admin may change profile roles or Panchayat assignments';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_profile_role_assignments() from public;
revoke all on function public.protect_profile_role_assignments() from authenticated;

drop trigger if exists protect_profile_role_assignments on public.profiles;
create trigger protect_profile_role_assignments
before update on public.profiles
for each row
execute function public.protect_profile_role_assignments();

drop policy if exists "Panchayats read own account" on public.panchayats;
drop policy if exists "Admins manage panchayats" on public.panchayats;

create policy "Authorized users read Panchayats"
  on public.panchayats for select
  using (
    public.is_super_admin()
    or public.can_access_panchayat(id)
  );

create policy "Super admins manage all Panchayats"
  on public.panchayats for all
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy "Admins manage assigned Panchayats"
  on public.panchayats for all
  using (
    public.current_profile_role() = 'admin'
    and public.can_access_panchayat(id)
  )
  with check (
    public.current_profile_role() = 'admin'
    and public.can_access_panchayat(id)
  );

drop policy if exists "Authenticated users read active questions" on public.questions;
drop policy if exists "Admins manage questions" on public.questions;

create policy "Authenticated users read active questions"
  on public.questions for select
  to authenticated
  using (is_active or public.is_admin());

create policy "Administrative users manage questions"
  on public.questions for all
  using (
    public.is_super_admin()
    or public.current_profile_role() = 'admin'
  )
  with check (
    public.is_super_admin()
    or public.current_profile_role() = 'admin'
  );

drop policy if exists "Panchayats read own surveys" on public.surveys;
drop policy if exists "Panchayats insert own surveys" on public.surveys;
drop policy if exists "Panchayats update own surveys" on public.surveys;
drop policy if exists "Admins manage surveys" on public.surveys;

create policy "Authorized users read surveys"
  on public.surveys for select
  using (public.can_access_panchayat(panchayat_id));

create policy "Survey operators insert own surveys"
  on public.surveys for insert
  with check (
    public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

create policy "Survey operators update own surveys"
  on public.surveys for update
  using (
    public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  )
  with check (
    public.current_profile_role() = 'panchayat'
    and panchayat_id = public.current_panchayat_id()
  );

create policy "Administrators manage surveys"
  on public.surveys for all
  using (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and public.can_access_panchayat(panchayat_id)
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and public.can_access_panchayat(panchayat_id)
    )
  );

drop policy if exists "Panchayats read own answers" on public.answers;
drop policy if exists "Panchayats insert own answers" on public.answers;
drop policy if exists "Admins manage answers" on public.answers;

create policy "Authorized users read answers"
  on public.answers for select
  using (
    exists (
      select 1
      from public.surveys s
      where s.id = answers.survey_id
        and public.can_access_panchayat(s.panchayat_id)
    )
  );

create policy "Survey operators insert own answers"
  on public.answers for insert
  with check (
    public.current_profile_role() = 'panchayat'
    and exists (
      select 1
      from public.surveys s
      where s.id = answers.survey_id
        and s.panchayat_id = public.current_panchayat_id()
    )
  );

create policy "Administrators manage answers"
  on public.answers for all
  using (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and exists (
        select 1
        from public.surveys s
        where s.id = answers.survey_id
          and public.can_access_panchayat(s.panchayat_id)
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and exists (
        select 1
        from public.surveys s
        where s.id = answers.survey_id
          and public.can_access_panchayat(s.panchayat_id)
      )
    )
  );

drop policy if exists "Panchayats upload own survey audio" on storage.objects;
drop policy if exists "Panchayats read own survey audio" on storage.objects;
drop policy if exists "Admins manage survey audio" on storage.objects;

create policy "Survey operators upload own audio"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'survey-audio'
    and public.current_profile_role() = 'panchayat'
    and (storage.foldername(name))[1] = public.current_panchayat_id()::text
  );

create policy "Authorized users read survey audio"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'survey-audio'
    and public.current_profile_role() = 'admin'
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_access_panchayat((storage.foldername(name))[1]::uuid)
  );

create policy "Super admins manage survey audio"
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

create policy "Scoped administrators update survey audio"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'survey-audio'
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_access_panchayat((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'survey-audio'
    and public.current_profile_role() = 'admin'
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_access_panchayat((storage.foldername(name))[1]::uuid)
  );

create policy "Scoped administrators delete survey audio"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'survey-audio'
    and public.current_profile_role() = 'admin'
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_access_panchayat((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Admin audit logs" on public.admin_audit_logs;
drop policy if exists "Authorized audit log read" on public.admin_audit_logs;

create policy "Authorized users read audit logs"
  on public.admin_audit_logs for select
  using (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and actor_id = auth.uid()
    )
  );

create policy "Super admins and admins read assignments"
  on public.admin_panchayat_assignments for select
  using (
    public.is_super_admin()
    or (
      public.current_profile_role() = 'admin'
      and profile_id = auth.uid()
    )
  );

create policy "Super admins manage assignments"
  on public.admin_panchayat_assignments for all
  using (public.is_super_admin())
  with check (public.is_super_admin());
