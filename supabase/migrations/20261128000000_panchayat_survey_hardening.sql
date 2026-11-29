alter table public.questions
  add column if not exists is_required boolean not null default true;

alter table public.surveys
  add column if not exists consented_at timestamptz,
  add column if not exists status text not null default 'submitted'
    check (status in ('draft', 'submitted', 'cancelled')),
  add column if not exists recording_interrupted boolean not null default false;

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
  v_panchayat_id uuid;
  v_survey_id uuid;
  v_answer jsonb;
begin
  v_panchayat_id := public.current_panchayat_id();
  if v_panchayat_id is null then
    raise exception 'No active Panchayat account';
  end if;

  select id into v_survey_id
  from public.surveys
  where client_submission_id = p_client_submission_id;

  if v_survey_id is not null then
    return v_survey_id;
  end if;

  insert into public.surveys (
    id, panchayat_id, started_at, finished_at, latitude, longitude,
    accuracy_m, audio_path, sync_status, client_submission_id, status
  ) values (
    p_survey_id, v_panchayat_id, p_started_at, p_finished_at,
    p_latitude, p_longitude, p_accuracy_m, p_audio_path,
    'uploaded', p_client_submission_id, 'submitted'
  )
  returning id into v_survey_id;

  for v_answer in select * from jsonb_array_elements(p_answers)
  loop
    insert into public.answers (
      survey_id, question_id, text_value, selected_option
    ) values (
      v_survey_id,
      (v_answer->>'question_id')::uuid,
      nullif(v_answer->>'text_value', ''),
      nullif(v_answer->>'selected_option', '')::integer
    );
  end loop;

  return v_survey_id;
end;
$$;

revoke all on function public.submit_survey from public;
grant execute on function public.submit_survey to authenticated;
