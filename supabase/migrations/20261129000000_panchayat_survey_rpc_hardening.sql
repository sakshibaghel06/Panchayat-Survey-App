create or replace function public.submit_survey(
  p_survey_id uuid,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision,
  p_audio_path text,
  p_client_submission_id text,
  p_answers jsonb,
  p_consent_at timestamptz default null,
  p_recording_interrupted boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_panchayat_id uuid;
  v_survey_id uuid;
  v_answer jsonb;
  v_question public.questions%rowtype;
begin
  v_panchayat_id := public.current_panchayat_id();
  if v_panchayat_id is null then
    raise exception 'No active Panchayat account';
  end if;
  if p_started_at is null or p_finished_at is null or p_finished_at < p_started_at then
    raise exception 'Invalid survey timestamps';
  end if;
  if p_latitude is not null and p_latitude not between -90 and 90 then
    raise exception 'Invalid latitude';
  end if;
  if p_longitude is not null and p_longitude not between -180 and 180 then
    raise exception 'Invalid longitude';
  end if;
  if p_accuracy_m is not null and p_accuracy_m < 0 then
    raise exception 'Invalid location accuracy';
  end if;

  select id, panchayat_id
  into v_survey_id, v_panchayat_id
  from public.surveys
  where client_submission_id = p_client_submission_id;

  if v_survey_id is not null then
    if v_panchayat_id <> public.current_panchayat_id() then
      raise exception 'Survey submission belongs to another Panchayat';
    end if;
    return v_survey_id;
  end if;

  insert into public.surveys (
    id, panchayat_id, started_at, finished_at, latitude, longitude,
    accuracy_m, audio_path, sync_status, client_submission_id,
    consented_at, recording_interrupted, status
  ) values (
    p_survey_id, public.current_panchayat_id(), p_started_at, p_finished_at,
    p_latitude, p_longitude, p_accuracy_m, p_audio_path,
    'uploaded', p_client_submission_id, p_consent_at,
    p_recording_interrupted, 'submitted'
  )
  returning id into v_survey_id;

  for v_answer in select * from jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    select * into v_question
    from public.questions
    where id = (v_answer->>'question_id')::uuid
      and is_active = true;
    if not found then
      raise exception 'Unknown or inactive survey question';
    end if;

    if v_question.type = 'text' then
      if nullif(btrim(v_answer->>'text_value'), '') is null
        or v_answer->>'selected_option' is not null then
        raise exception 'Invalid text answer';
      end if;
      insert into public.answers (survey_id, question_id, text_value, selected_option)
      values (v_survey_id, v_question.id, btrim(v_answer->>'text_value'), null);
    else
      if nullif(v_answer->>'text_value', '') is not null
        or (v_answer->>'selected_option')::integer not between 1 and 4 then
        raise exception 'Invalid choice answer';
      end if;
      insert into public.answers (survey_id, question_id, text_value, selected_option)
      values (v_survey_id, v_question.id, null, (v_answer->>'selected_option')::integer);
    end if;
  end loop;

  return v_survey_id;
end;
$$;

revoke all on function public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean) from public;
grant execute on function public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb,timestamptz,boolean) to authenticated;

create or replace function public.submit_survey(
  p_survey_id uuid,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision,
  p_audio_path text,
  p_client_submission_id text,
  p_answers jsonb
)
returns uuid
language sql
security definer
set search_path = public
as $$
  select public.submit_survey(
    p_survey_id,
    p_started_at,
    p_finished_at,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_audio_path,
    p_client_submission_id,
    p_answers,
    null,
    false
  );
$$;

revoke all on function public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb) from public;
grant execute on function public.submit_survey(uuid,timestamptz,timestamptz,double precision,double precision,double precision,text,text,jsonb) to authenticated;

create or replace function public.set_survey_consent_timestamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.consented_at is null then
    new.consented_at := new.started_at;
  end if;
  return new;
end;
$$;

drop trigger if exists surveys_set_consent_timestamp on public.surveys;
create trigger surveys_set_consent_timestamp
before insert on public.surveys
for each row
execute function public.set_survey_consent_timestamp();
