import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from './supabase';

export type PendingSurvey = {
  clientSubmissionId: string;
  panchayatId: string;
  startedAt: string;
  finishedAt: string;
  consentedAt: string | null;
  recordingInterrupted: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  audioUri: string;
  answers: {
    questionId: string;
    textValue: string | null;
    selectedOption: number | null;
  }[];
};

const KEY = 'panchayat_pending_surveys';
let synchronization: Promise<number> | null = null;

export async function savePendingSurvey(survey: PendingSurvey) {
  const pending = await getPendingSurveys();
  const filtered = pending.filter((item) => item.clientSubmissionId !== survey.clientSubmissionId);
  await AsyncStorage.setItem(KEY, JSON.stringify([...filtered, survey]));
}

export async function getPendingSurveys(panchayatId?: string): Promise<PendingSurvey[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const pending = JSON.parse(raw) as PendingSurvey[];
    return panchayatId ? pending.filter((survey) => survey.panchayatId === panchayatId) : pending;
  } catch {
    throw new Error('Pending survey data is invalid and was not changed.');
  }
}

async function uploadAudio(survey: PendingSurvey) {
  if (!survey.audioUri) throw new Error('Pending survey audio is unavailable.');
  const response = await fetch(survey.audioUri);
  if (!response.ok) throw new Error('Pending survey audio could not be read.');
  const bytes = await response.arrayBuffer();
  const path = `${survey.panchayatId}/${survey.clientSubmissionId}.m4a`;
  const { error } = await supabase.storage
    .from('survey-audio')
    .upload(path, bytes, { contentType: 'audio/mp4', upsert: false });
  if (error && !error.message.toLowerCase().includes('already exists')) throw error;
  return path;
}

export function syncPendingSurveys(): Promise<number> {
  if (synchronization) return synchronization;
  synchronization = syncPendingSurveysOnce().finally(() => {
    synchronization = null;
  });
  return synchronization;
}

async function syncPendingSurveysOnce(): Promise<number> {
  if (!(await NetInfo.fetch()).isConnected) return 0;
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('panchayat_id')
    .single();
  if (profileError || !profile?.panchayat_id) return 0;
  const pending = await getPendingSurveys(profile.panchayat_id);
  let uploaded = 0;

  for (const survey of pending) {
    try {
      const audioPath = await uploadAudio(survey);
      const { error: submitError } = await supabase.rpc('submit_survey', {
        p_survey_id: survey.clientSubmissionId,
        p_started_at: survey.startedAt,
        p_finished_at: survey.finishedAt,
        p_latitude: survey.latitude,
        p_longitude: survey.longitude,
        p_accuracy_m: survey.accuracyM,
        p_audio_path: audioPath,
        p_client_submission_id: survey.clientSubmissionId,
        p_answers: survey.answers.map((answer) => ({
          question_id: answer.questionId,
          text_value: answer.textValue,
          selected_option: answer.selectedOption,
        })),
        p_consent_at: survey.consentedAt,
        p_recording_interrupted: survey.recordingInterrupted,
      });
      if (submitError) throw submitError;

      await removePendingSurvey(survey.clientSubmissionId);
      uploaded += 1;
    } catch (error) {
      console.error('Pending survey synchronization failed:', error);
    }
  }
  return uploaded;
}

async function removePendingSurvey(clientSubmissionId: string) {
  const pending = await getPendingSurveys();
  await AsyncStorage.setItem(
    KEY,
    JSON.stringify(pending.filter((item) => item.clientSubmissionId !== clientSubmissionId)),
  );
}
