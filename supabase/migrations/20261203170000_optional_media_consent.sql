do $preflight$
begin
  if to_regclass('public.surveys') is null
    or to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)') is null
    or to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean,timestamptz,timestamptz)') is not null
    or to_regprocedure('public.stamp_legacy_media_consent()') is not null
    or has_table_privilege('authenticated', 'public.surveys', 'INSERT')
    or has_table_privilege('authenticated', 'public.surveys', 'UPDATE')
    or has_table_privilege('authenticated', 'public.surveys', 'DELETE')
    or has_table_privilege('authenticated', 'public.answers', 'INSERT')
    or has_table_privilege('authenticated', 'public.answers', 'UPDATE')
    or has_table_privilege('authenticated', 'public.answers', 'DELETE')
    or not has_table_privilege('authenticated', 'public.surveys', 'SELECT')
    or not has_table_privilege('authenticated', 'public.answers', 'SELECT')
  then
    raise exception 'The reviewed survey submission schema is not present or an optional-consent RPC overload already exists';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_attribute as column_info
    where column_info.attrelid = 'public.surveys'::regclass
      and column_info.attname in ('location_consented_at', 'audio_consented_at')
      and not column_info.attisdropped
  ) then
    raise exception 'Optional media consent columns already exist; review the deployed schema before applying this migration';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_roles as owner_role on owner_role.oid = proc.proowner
    where proc.oid = to_regprocedure('public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean)')
      and (
        not proc.prosecdef
        or owner_role.rolname <> 'postgres'
        or not (coalesce(proc.proconfig, array[]::text[]) @> array['search_path=pg_catalog, public'])
      )
  ) then
    raise exception 'The validated survey RPC ownership or search_path differs from the reviewed contract';
  end if;
end;
$preflight$;

alter table public.surveys
  add column location_consented_at timestamptz,
  add column audio_consented_at timestamptz;

alter table public.surveys
  add constraint surveys_location_consent_time_check
    check (
      location_consented_at is null
      or (consented_at is not null and finished_at is not null and location_consented_at <= finished_at)
    ),
  add constraint surveys_audio_consent_time_check
    check (
      audio_consented_at is null
      or (consented_at is not null and finished_at is not null and audio_consented_at <= finished_at)
    );

create function public.stamp_legacy_media_consent()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if (
    new.latitude is not null
    or new.longitude is not null
    or new.accuracy_m is not null
    or new.audio_path is not null
  ) and new.consented_at is null then
    raise exception 'Explicit survey consent is required before storing location or audio';
  end if;

  if new.consented_at is not null then
    if (
      new.latitude is not null
      or new.longitude is not null
      or new.accuracy_m is not null
    ) and new.location_consented_at is null then
      new.location_consented_at := new.consented_at;
    end if;
    if new.audio_path is not null and new.audio_consented_at is null then
      new.audio_consented_at := new.consented_at;
    end if;
  end if;

  return new;
end;
$function$;

alter function public.stamp_legacy_media_consent() owner to postgres;
revoke all on function public.stamp_legacy_media_consent() from public, anon, authenticated;

create trigger stamp_legacy_media_consent_before_insert
before insert on public.surveys
for each row
execute function public.stamp_legacy_media_consent();

create function public.submit_survey(
  p_survey_id uuid,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision,
  p_audio_path text,
  p_client_submission_id text,
  p_answers jsonb,
  p_consent_at timestamptz,
  p_recording_interrupted boolean,
  p_location_consented_at timestamptz,
  p_audio_consented_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_panchayat_id uuid;
  v_survey_id uuid;
  v_existing_panchayat_id uuid;
  v_existing_location_consent timestamptz;
  v_existing_audio_consent timestamptz;
begin
  v_panchayat_id := public.current_panchayat_id();
  if v_panchayat_id is null then
    raise exception 'No active Panchayat account';
  end if;

  if p_client_submission_id is null or char_length(btrim(p_client_submission_id)) = 0 then
    raise exception 'Client submission ID is required';
  end if;
  if p_started_at is null or p_finished_at is null or p_finished_at < p_started_at then
    raise exception 'Invalid survey timestamps';
  end if;
  if p_location_consented_at is not null and p_location_consented_at > p_finished_at then
    raise exception 'Invalid location consent timestamp';
  end if;
  if p_audio_consented_at is not null and p_audio_consented_at > p_finished_at then
    raise exception 'Invalid audio consent timestamp';
  end if;
  if (
    p_latitude is not null
    or p_longitude is not null
    or p_accuracy_m is not null
  ) and p_location_consented_at is null then
    raise exception 'Explicit location consent is required before storing GPS data';
  end if;
  if p_audio_path is not null and p_audio_consented_at is null then
    raise exception 'Explicit audio consent is required before storing a recording';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_client_submission_id));

  select id, panchayat_id, location_consented_at, audio_consented_at
  into v_survey_id, v_existing_panchayat_id, v_existing_location_consent, v_existing_audio_consent
  from public.surveys
  where client_submission_id = p_client_submission_id;

  if v_survey_id is not null then
    if v_existing_panchayat_id <> v_panchayat_id then
      raise exception 'Survey submission belongs to another Panchayat';
    end if;
    if v_existing_location_consent is distinct from p_location_consented_at
      or v_existing_audio_consent is distinct from p_audio_consented_at then
      raise exception 'Retry consent values differ from the original survey submission';
    end if;
    return v_survey_id;
  end if;

  v_survey_id := public.submit_survey(
    p_survey_id,
    p_started_at,
    p_finished_at,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_audio_path,
    p_client_submission_id,
    p_answers,
    p_consent_at,
    p_recording_interrupted
  );

  update public.surveys
  set
    location_consented_at = p_location_consented_at,
    audio_consented_at = p_audio_consented_at
  where id = v_survey_id
    and panchayat_id = v_panchayat_id;

  if not found then
    raise exception 'The submitted survey could not be updated with its consent record';
  end if;

  return v_survey_id;
end;
$function$;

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
  boolean,
  timestamptz,
  timestamptz
) owner to postgres;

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
  boolean,
  timestamptz,
  timestamptz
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
  boolean,
  timestamptz,
  timestamptz
) to authenticated;

do $postflight$
begin
  if not has_function_privilege(
    'authenticated',
    'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean,timestamptz,timestamptz)',
    'EXECUTE'
  ) or has_function_privilege(
    'anon',
    'public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean,timestamptz,timestamptz)',
    'EXECUTE'
  ) then
    raise exception 'Optional-consent survey submission grants differ from the reviewed contract';
  end if;
end;
$postflight$;
