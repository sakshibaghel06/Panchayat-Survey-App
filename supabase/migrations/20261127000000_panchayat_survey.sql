create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'panchayat')),
  panchayat_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.panchayats (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  username text not null unique
    check (char_length(username) between 3 and 100),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add constraint profiles_panchayat_fk
  foreign key (panchayat_id) references public.panchayats(id) on delete set null;

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  sort_order integer not null default 0,
  text text not null check (char_length(btrim(text)) > 0),
  type text not null check (type in ('text', 'multiple_choice')),
  option_1 text,
  option_2 text,
  option_3 text,
  option_4 text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint multiple_choice_options_required check (
    type <> 'multiple_choice'
    or (option_1 is not null and option_2 is not null and option_3 is not null and option_4 is not null)
  )
);

create table if not exists public.surveys (
  id uuid primary key default gen_random_uuid(),
  panchayat_id uuid not null references public.panchayats(id),
  started_at timestamptz not null,
  finished_at timestamptz,
  latitude double precision check (latitude is null or (latitude between -90 and 90)),
  longitude double precision check (longitude is null or (longitude between -180 and 180)),
  accuracy_m double precision check (accuracy_m is null or accuracy_m >= 0),
  audio_path text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'syncing', 'uploaded', 'failed')),
  client_submission_id text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  text_value text,
  selected_option integer check (selected_option between 1 and 4),
  created_at timestamptz not null default now(),
  unique (survey_id, question_id),
  constraint answer_shape check (
    (text_value is not null and selected_option is null)
    or (text_value is null and selected_option is not null)
  )
);

create index surveys_panchayat_idx on public.surveys(panchayat_id);
create index surveys_created_idx on public.surveys(created_at desc);
create index surveys_sync_status_idx on public.surveys(sync_status);
create index answers_survey_idx on public.answers(survey_id);
create index questions_active_order_idx on public.questions(is_active, sort_order);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.current_panchayat_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select profiles.panchayat_id
  from public.profiles
  join public.panchayats on panchayats.id = profiles.panchayat_id
  where profiles.id = auth.uid()
    and profiles.role = 'panchayat'
    and panchayats.auth_user_id = auth.uid()
    and panchayats.is_active = true;
$$;

alter table public.profiles enable row level security;
alter table public.panchayats enable row level security;
alter table public.questions enable row level security;
alter table public.surveys enable row level security;
alter table public.answers enable row level security;

create policy "Users can view their profile"
  on public.profiles for select
  using (id = auth.uid() or public.is_admin());

create policy "Admins manage profiles"
  on public.profiles for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Panchayats read own account"
  on public.panchayats for select
  using (auth_user_id = auth.uid() or public.is_admin());

create policy "Admins manage panchayats"
  on public.panchayats for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Authenticated users read active questions"
  on public.questions for select
  to authenticated
  using (is_active or public.is_admin());

create policy "Admins manage questions"
  on public.questions for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Panchayats read own surveys"
  on public.surveys for select
  using (panchayat_id = public.current_panchayat_id() or public.is_admin());

create policy "Panchayats insert own surveys"
  on public.surveys for insert
  with check (
    panchayat_id = public.current_panchayat_id()
    and exists (
      select 1 from public.panchayats
      where id = panchayat_id and is_active = true and auth_user_id = auth.uid()
    )
  );

create policy "Panchayats update own surveys"
  on public.surveys for update
  using (panchayat_id = public.current_panchayat_id())
  with check (panchayat_id = public.current_panchayat_id());

create policy "Admins manage surveys"
  on public.surveys for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Panchayats read own answers"
  on public.answers for select
  using (
    exists (
      select 1 from public.surveys s
      where s.id = survey_id
        and (s.panchayat_id = public.current_panchayat_id() or public.is_admin())
    )
  );

create policy "Panchayats insert own answers"
  on public.answers for insert
  with check (
    exists (
      select 1 from public.surveys s
      where s.id = survey_id
        and s.panchayat_id = public.current_panchayat_id()
    )
  );

create policy "Admins manage answers"
  on public.answers for all
  using (public.is_admin())
  with check (public.is_admin());

insert into storage.buckets (id, name, public)
values ('survey-audio', 'survey-audio', false)
on conflict (id) do update set public = false;

create policy "Panchayats upload own survey audio"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'survey-audio'
    and (storage.foldername(name))[1] = public.current_panchayat_id()::text
  );

create policy "Panchayats read own survey audio"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'survey-audio'
    and (
      (storage.foldername(name))[1] = public.current_panchayat_id()::text
      or public.is_admin()
    )
  );

create policy "Admins manage survey audio"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'survey-audio' and public.is_admin())
  with check (bucket_id = 'survey-audio' and public.is_admin());
