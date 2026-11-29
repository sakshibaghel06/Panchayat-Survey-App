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
  v_existing_panchayat_id uuid;
  v_answer jsonb;
  v_question public.questions%rowtype;
  v_answer_question_id uuid;
  v_text_value text;
  v_selected_option integer;
begin
  v_panchayat_id := public.current_panchayat_id();
  if v_panchayat_id is null then
    raise exception 'No active Panchayat account';
  end if;

  if p_started_at is null or p_finished_at is null or p_finished_at < p_started_at then
    raise exception 'Invalid survey timestamps';
  end if;
  if p_survey_id is null then
    raise exception 'Survey ID is required';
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

  if p_client_submission_id is null or char_length(btrim(p_client_submission_id)) = 0 then
    raise exception 'Client submission ID is required';
  end if;

  select id, panchayat_id
  into v_survey_id, v_existing_panchayat_id
  from public.surveys
  where client_submission_id = p_client_submission_id;

  if v_survey_id is not null then
    if v_existing_panchayat_id <> v_panchayat_id then
      raise exception 'Survey submission belongs to another Panchayat';
    end if;
    return v_survey_id;
  end if;

  if p_consent_at is null then
    raise exception 'Explicit survey consent timestamp is required';
  end if;
  if p_consent_at > p_finished_at then
    raise exception 'Invalid explicit survey consent timestamp';
  end if;

  if p_audio_path is not null then
    if char_length(btrim(p_audio_path)) = 0
      or btrim(p_audio_path) <> p_audio_path
      or left(p_audio_path, char_length(v_panchayat_id::text) + 1) <> v_panchayat_id::text || '/'
      or char_length(substring(p_audio_path from char_length(v_panchayat_id::text) + 2)) = 0
      or position('/' in substring(p_audio_path from char_length(v_panchayat_id::text) + 2)) > 0
      or position('\' in p_audio_path) > 0
    then
      raise exception 'Audio path belongs to an invalid or different Panchayat';
    end if;
  end if;

  if p_answers is not null and jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Answer payload must be a JSON array';
  end if;
  p_answers := coalesce(p_answers, '[]'::jsonb);

  for v_answer in select * from jsonb_array_elements(p_answers)
  loop
    if jsonb_typeof(v_answer) <> 'object' then
      raise exception 'Each answer must be a JSON object';
    end if;
    if v_answer->>'question_id' is null or char_length(btrim(v_answer->>'question_id')) = 0 then
      raise exception 'Answer question ID is required';
    end if;

    begin
      v_answer_question_id := (v_answer->>'question_id')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Answer question ID is invalid';
    end;

    v_text_value := nullif(btrim(v_answer->>'text_value'), '');
    v_selected_option := null;
    if nullif(btrim(v_answer->>'selected_option'), '') is not null then
      begin
        v_selected_option := (v_answer->>'selected_option')::integer;
      exception
        when invalid_text_representation then
          raise exception 'Selected option must be an integer';
        when numeric_value_out_of_range then
          raise exception 'Selected option is out of range';
      end;
    end;

    if v_text_value is not null and v_selected_option is not null then
      raise exception 'An answer cannot contain both text and a selected option';
    end if;

    select * into v_question
    from public.questions
    where id = v_answer_question_id
      and is_active = true;
    if not found then
      raise exception 'Unknown or inactive survey question';
    end if;

    if v_question.type = 'text' then
      if v_selected_option is not null then
        raise exception 'A text question cannot contain a selected option';
      end if;
      if v_question.is_required and v_text_value is null then
        raise exception 'Required text answer is missing';
      end if;
    else
      if v_text_value is not null then
        raise exception 'A choice question cannot contain text_value';
      end if;
      if v_selected_option is not null
        and v_selected_option not between 1 and 4 then
        raise exception 'Invalid choice answer';
      end if;
      if v_question.is_required and v_selected_option is null then
        raise exception 'Required choice answer is missing';
      end if;
    end if;
  end loop;

  if (
    select count(distinct (answer.value->>'question_id')::uuid)
    from jsonb_array_elements(p_answers) answer
  ) <> jsonb_array_length(p_answers) then
    raise exception 'Duplicate question answers are not allowed';
  end if;

  if exists (
    select 1
    from public.questions q
    where q.is_active = true
      and q.is_required = true
      and not exists (
        select 1
        from jsonb_array_elements(p_answers) answer
        where (answer.value->>'question_id')::uuid = q.id
      )
  ) then
    raise exception 'All required survey questions must be answered';
  end if;

  insert into public.surveys (
    id,
    panchayat_id,
    started_at,
    finished_at,
    latitude,
    longitude,
    accuracy_m,
    audio_path,
    sync_status,
    client_submission_id,
    consented_at,
    recording_interrupted,
    status
  ) values (
    p_survey_id,
    v_panchayat_id,
    p_started_at,
    p_finished_at,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_audio_path,
    'uploaded',
    p_client_submission_id,
    p_consent_at,
    coalesce(p_recording_interrupted, false),
    'submitted'
  )
  returning id into v_survey_id;

  for v_answer in select * from jsonb_array_elements(p_answers)
  loop
    v_answer_question_id := (v_answer->>'question_id')::uuid;
    v_text_value := nullif(btrim(v_answer->>'text_value'), '');
    v_selected_option := null;
    if nullif(btrim(v_answer->>'selected_option'), '') is not null then
      v_selected_option := (v_answer->>'selected_option')::integer;
    end if;

    select * into v_question
    from public.questions
    where id = v_answer_question_id
      and is_active = true;

    if v_question.type = 'text' then
      if v_text_value is not null then
        insert into public.answers (
          survey_id,
          question_id,
          text_value,
          selected_option
        ) values (
          v_survey_id,
          v_answer_question_id,
          v_text_value,
          null
        );
      end if;
    else
      if v_selected_option is not null then
        insert into public.answers (
          survey_id,
          question_id,
          text_value,
          selected_option
        ) values (
          v_survey_id,
          v_answer_question_id,
          null,
          v_selected_option
        );
      end if;
    end if;
  end loop;

  return v_survey_id;
end;
$$;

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
) from public;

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
language plpgsql
security definer
set search_path = public
as $$
declare
  v_survey_id uuid;
  v_panchayat_id uuid;
  v_existing_panchayat_id uuid;
begin
  v_panchayat_id := public.current_panchayat_id();
  if v_panchayat_id is null then
    raise exception 'No active Panchayat account';
  end if;

  select id, panchayat_id
  into v_survey_id, v_existing_panchayat_id
  from public.surveys
  where client_submission_id = p_client_submission_id;

  if v_survey_id is not null then
    if v_existing_panchayat_id <> v_panchayat_id then
      raise exception 'Survey submission belongs to another Panchayat';
    end if;
    return v_survey_id;
  end if;

  return public.submit_survey(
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
end;
$$;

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
) from public;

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
