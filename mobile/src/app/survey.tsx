import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from '../lib/supabase';
import { PendingSurvey, savePendingSurvey } from '../lib/offline';

type Question = {
  id: string;
  sort_order: number;
  text: string;
  type: 'text' | 'multiple_choice';
  option_1: string | null;
  option_2: string | null;
  option_3: string | null;
  option_4: string | null;
  is_required?: boolean;
};

type Answer = {
  questionId: string;
  textValue: string | null;
  selectedOption: number | null;
};

const draftKey = 'panchayat_survey_draft';
const questionsCacheKey = 'panchayat_active_survey_questions';
function createSubmissionId(): string {
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1);
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

async function loadActiveQuestions(): Promise<Question[]> {
  const network = await NetInfo.fetch();
  if (network.isConnected && network.isInternetReachable !== false) {
    const { data, error } = await supabase
      .from('questions')
      .select('id,sort_order,text,type,option_1,option_2,option_3,option_4,is_required')
      .eq('is_active', true)
      .order('sort_order');
    if (!error && data?.length) {
      await AsyncStorage.setItem(questionsCacheKey, JSON.stringify(data)).catch((cacheError) => {
        console.error('Unable to cache active survey questions:', cacheError);
      });
      return data as Question[];
    }
    if (error) {
      const currentNetwork = await NetInfo.fetch();
      if (currentNetwork.isConnected && currentNetwork.isInternetReachable !== false) throw error;
    } else {
      throw new Error('There are no active survey questions configured.');
    }
  }

  const cached = await AsyncStorage.getItem(questionsCacheKey);
  if (!cached) throw new Error('Connect to the internet once to load survey questions before working offline.');
  try {
    const questions = JSON.parse(cached) as Question[];
    if (!Array.isArray(questions) || questions.length === 0) throw new Error('No cached questions.');
    return questions;
  } catch {
    throw new Error('The saved survey questions are invalid. Connect to the internet and try again.');
  }
}

export default function SurveyScreen() {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, directory: 'document' });
  const [stage, setStage] = useState<'consent' | 'questions' | 'review' | 'complete'>('consent');
  const [consented, setConsented] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [startedAt] = useState(() => new Date().toISOString());
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [draftStorageKey, setDraftStorageKey] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const recordingActive = useRef(false);
  const [consentedAt, setConsentedAt] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({ data, error }) => {
      if (!active) return;
      if (error || !data.user) {
        router.replace('/');
        return;
      }
      const key = `${draftKey}:${data.user.id}`;
      try {
        const raw = await AsyncStorage.getItem(key);
        if (!active) return;
        if (raw) setAnswers(JSON.parse(raw) as Record<string, Answer>);
      } catch (error) {
        console.error('Unable to read the saved survey draft:', error);
      }
      setDraftStorageKey(key);
      setDraftLoaded(true);
    }).catch((error) => {
      console.error('Unable to verify the Panchayat session:', error);
      Alert.alert('Session error', 'Please sign in again before starting a survey.');
      router.replace('/');
    });
    return () => {
      active = false;
      if (recordingActive.current) {
        recordingActive.current = false;
        void recorder.stop()
          .then(() => setAudioModeAsync({ allowsRecording: false }))
          .catch((error) => console.error('Unable to stop survey audio recording:', error));
      }
    };
  }, [recorder]);

  useEffect(() => {
    if (draftLoaded && draftStorageKey && stage !== 'complete') {
      AsyncStorage.setItem(draftStorageKey, JSON.stringify(answers)).catch((error) => {
        console.error('Unable to save the survey draft:', error);
      });
    }
  }, [answers, draftLoaded, draftStorageKey, stage]);

  async function beginSurvey() {
    if (!consented) {
      Alert.alert('Consent required', 'The citizen must consent before survey data collection begins.');
      return;
    }

    setStarting(true);
    setConsentedAt(new Date().toISOString());
    try {
      const activeQuestions = await loadActiveQuestions();
      const locationPermission = await Location.requestForegroundPermissionsAsync();
      if (locationPermission.status !== 'granted') {
        Alert.alert('Location permission denied', 'GPS cannot be recorded. Continue is not available unless location permission is granted.');
        return;
      }
      const locationResult = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLocation(locationResult);

      const audioPermission = await requestRecordingPermissionsAsync();
      if (!audioPermission.granted) {
        Alert.alert('Microphone permission denied', 'Voice recording cannot start. Return to the dashboard or grant permission and try again.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingActive.current = true;

      setQuestions(activeQuestions);
      setStage('questions');
    } catch (error) {
      if (recordingActive.current) {
        recordingActive.current = false;
        await recorder.stop().catch((stopError) => {
          console.error('Unable to stop survey audio recording:', stopError);
        });
        await setAudioModeAsync({ allowsRecording: false }).catch((modeError) => {
          console.error('Unable to reset audio mode:', modeError);
        });
      }
      Alert.alert(
        'Unable to start survey',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setStarting(false);
    }
  }

  function setTextAnswer(value: string) {
    const question = questions[index];
    setAnswers((current) => ({
      ...current,
      [question.id]: { questionId: question.id, textValue: value, selectedOption: null },
    }));
  }

  function setChoiceAnswer(option: number) {
    const question = questions[index];
    setAnswers((current) => ({
      ...current,
      [question.id]: { questionId: question.id, textValue: null, selectedOption: option },
    }));
  }

  function validateAndNext() {
    const question = questions[index];
    const answer = answers[question.id];
    if (question.is_required !== false && (!answer || (question.type === 'text' && !answer.textValue?.trim()) ||
      (question.type === 'multiple_choice' && answer.selectedOption === null))) {
      Alert.alert('Answer required', 'Please complete this question before continuing.');
      return;
    }
    if (index === questions.length - 1) {
      setStage('review');
    } else {
      setIndex((value) => value + 1);
    }
  }

  async function submitSurvey() {
    setSubmitting(true);
    let audioUri: string | null = null;
    try {
      if (recordingActive.current) {
        await recorder.stop();
        recordingActive.current = false;
        audioUri = recorder.uri;
      }
      await setAudioModeAsync({ allowsRecording: false });
    } catch (error) {
      console.error('Unable to stop survey audio recording:', error);
      await setAudioModeAsync({ allowsRecording: false });
      setSubmitting(false);
      Alert.alert('Recording error', 'The voice recording could not be stopped. Please try again.');
      return;
    }
    if (!audioUri) {
      setSubmitting(false);
      Alert.alert('Audio unavailable', 'The voice recording is unavailable. The survey was not submitted.');
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('panchayat_id')
      .single();
    if (profileError || !profile?.panchayat_id) {
      setSubmitting(false);
      Alert.alert('Submission blocked', 'The Panchayat account could not be verified.');
      return;
    }

    const clientSubmissionId = createSubmissionId();
    const finishedAt = new Date().toISOString();
    const answerRows = questions.map((question) => answers[question.id]).filter(Boolean);
    const pending: PendingSurvey = {
      clientSubmissionId,
      panchayatId: profile.panchayat_id,
      startedAt,
      finishedAt,
      consentedAt,
      recordingInterrupted: false,
      latitude: location?.coords.latitude ?? null,
      longitude: location?.coords.longitude ?? null,
      accuracyM: location?.coords.accuracy ?? null,
      audioUri,
      answers: answerRows,
    };

    try {
      if (!(await NetInfo.fetch()).isConnected) {
        await savePendingSurvey({ ...pending, audioUri });
        await clearDraft();
        setPendingOnly(true);
        setStage('complete');
        setSubmitting(false);
        return;
      }

      const response = await fetch(audioUri);
      if (!response.ok) throw new Error('The audio recording could not be read.');
      const bytes = await response.arrayBuffer();
      const audioPath = `${profile.panchayat_id}/${clientSubmissionId}.m4a`;
      const { error: uploadError } = await supabase.storage
        .from('survey-audio')
        .upload(audioPath, bytes, { contentType: 'audio/mp4', upsert: false });
      if (uploadError) throw uploadError;

      const { error: submitError } = await supabase.rpc('submit_survey', {
        p_survey_id: clientSubmissionId,
        p_started_at: startedAt,
        p_finished_at: finishedAt,
        p_latitude: pending.latitude,
        p_longitude: pending.longitude,
        p_accuracy_m: pending.accuracyM,
        p_audio_path: audioPath,
        p_client_submission_id: clientSubmissionId,
        p_answers: answerRows.map((answer) => ({
          question_id: answer.questionId,
          text_value: answer.textValue,
          selected_option: answer.selectedOption,
        })),
        p_consent_at: consentedAt,
        p_recording_interrupted: false,
      });
      if (submitError) throw submitError;

      await clearDraft();
      setPendingOnly(false);
      setStage('complete');
    } catch (error) {
      console.error('Survey submission failed; retaining it for synchronization:', error);
      try {
        await savePendingSurvey({ ...pending, audioUri });
        await clearDraft();
        setPendingOnly(true);
        setStage('complete');
      } catch (storageError) {
        console.error('Unable to save the survey for later synchronization:', storageError);
        Alert.alert(
          'Survey could not be saved',
          'The online submission failed and this device could not save a local copy. Keep the app open and contact your administrator before retrying.',
        );
      }
    } finally {
      recordingActive.current = false;
      await setAudioModeAsync({ allowsRecording: false });
      setSubmitting(false);
    }
  }

  async function clearDraft() {
    if (!draftStorageKey) return;
    await AsyncStorage.removeItem(draftStorageKey);
    setDraftLoaded(false);
    setDraftStorageKey(null);
    setAnswers({});
  }

  if (stage === 'consent') {
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 48, backgroundColor: '#f4f7f5' }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: '#17251d' }}>Citizen consent</Text>
        <Text style={{ marginTop: 18, lineHeight: 23, color: '#405047' }}>
          This survey collects your answers for Panchayat planning and service improvement. With your permission,
          the app will collect the survey GPS location and record your spoken survey audio. The data will be stored
          securely and used only for this survey program.
        </Text>
        <Pressable onPress={() => setConsented((value) => !value)} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 24 }}>
          <View style={{ width: 24, height: 24, borderRadius: 4, borderWidth: 2, borderColor: '#23704a', backgroundColor: consented ? '#23704a' : 'white', marginRight: 12 }} />
          <Text style={{ flex: 1, color: '#17251d', fontWeight: '700' }}>I consent to GPS collection and voice recording.</Text>
        </Pressable>
        <Pressable disabled={starting} onPress={beginSurvey} style={{ backgroundColor: '#23704a', padding: 16, borderRadius: 10, alignItems: 'center', marginTop: 28, opacity: starting ? 0.6 : 1 }}>
          <Text style={{ color: 'white', fontWeight: '800' }}>{starting ? 'Preparing survey...' : 'Give Consent and Continue'}</Text>
        </Pressable>
        <Pressable onPress={() => router.back()} style={{ padding: 16, alignItems: 'center' }}>
          <Text style={{ color: '#405047', fontWeight: '700' }}>Cancel</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (stage === 'complete') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#f4f7f5' }}>
        <Text style={{ fontSize: 28, fontWeight: '900', color: '#23704a' }}>{pendingOnly ? 'Survey saved offline' : 'Survey submitted'}</Text>
        <Text style={{ marginTop: 12, textAlign: 'center', color: '#405047', lineHeight: 22 }}>
          {pendingOnly
            ? 'The survey and audio are preserved on this device and will sync automatically when connected.'
            : 'The survey, answers, GPS location, and audio were saved successfully.'}
        </Text>
        <Pressable onPress={() => router.replace('/dashboard')} style={{ backgroundColor: '#23704a', borderRadius: 10, padding: 16, marginTop: 24 }}>
          <Text style={{ color: 'white', fontWeight: '800' }}>Return to Dashboard</Text>
        </Pressable>
      </View>
    );
  }

  if (stage === 'review') {
    return (
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 48, backgroundColor: '#f4f7f5' }}>
        <Text style={{ fontSize: 24, fontWeight: '900', color: '#17251d' }}>Review survey</Text>
        {questions.map((question, questionIndex) => {
          const answer = answers[question.id];
          const choice = answer?.selectedOption ? question[`option_${answer.selectedOption}` as 'option_1' | 'option_2' | 'option_3' | 'option_4'] : null;
          return (
            <View key={question.id} style={{ backgroundColor: 'white', borderRadius: 12, padding: 16, marginTop: 14, borderWidth: 1, borderColor: '#dde6df' }}>
              <Text style={{ color: '#66756b', marginBottom: 5 }}>Question {questionIndex + 1}</Text>
              <Text style={{ fontWeight: '800', color: '#17251d' }}>{question.text}</Text>
              <Text style={{ marginTop: 8, color: '#23704a' }}>{choice || answer?.textValue}</Text>
            </View>
          );
        })}
        <Pressable disabled={submitting} onPress={submitSurvey} style={{ backgroundColor: '#23704a', borderRadius: 10, padding: 16, alignItems: 'center', marginTop: 20, opacity: submitting ? 0.6 : 1 }}>
          <Text style={{ color: 'white', fontWeight: '800' }}>{submitting ? 'Submitting...' : 'Confirm and Submit'}</Text>
        </Pressable>
        <Pressable onPress={() => { setIndex(questions.length - 1); setStage('questions'); }} style={{ padding: 16, alignItems: 'center' }}>
          <Text style={{ color: '#405047', fontWeight: '700' }}>Edit answers</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const question = questions[index];
  if (!question) return null;
  const answer = answers[question.id];
  return (
    <View style={{ flex: 1, backgroundColor: '#f4f7f5', padding: 20, paddingTop: 48 }}>
      <Text style={{ color: '#23704a', fontWeight: '800' }}>Question {index + 1} of {questions.length}</Text>
      <View style={{ height: 6, backgroundColor: '#dfe7e1', borderRadius: 4, marginTop: 10, overflow: 'hidden' }}>
        <View style={{ height: 6, width: `${((index + 1) / questions.length) * 100}%`, backgroundColor: '#23704a' }} />
      </View>
      <Text style={{ fontSize: 22, fontWeight: '900', color: '#17251d', marginTop: 28, lineHeight: 30 }}>{question.text}</Text>
      {question.type === 'text' ? (
        <TextInput
          value={answer?.textValue || ''}
          onChangeText={setTextAnswer}
          multiline
          placeholder="Type the answer"
          style={{ minHeight: 130, borderWidth: 1, borderColor: '#bcc9c0', borderRadius: 12, backgroundColor: 'white', padding: 14, marginTop: 20, textAlignVertical: 'top' }}
        />
      ) : (
        <View style={{ marginTop: 18 }}>
          {[1, 2, 3, 4].map((option) => {
            const text = question[`option_${option}` as 'option_1' | 'option_2' | 'option_3' | 'option_4'];
            return (
              <Pressable
                key={option}
                onPress={() => setChoiceAnswer(option)}
                style={{ borderWidth: 2, borderColor: answer?.selectedOption === option ? '#23704a' : '#d0dad3', backgroundColor: answer?.selectedOption === option ? '#edf6f0' : 'white', borderRadius: 10, padding: 16, marginBottom: 10 }}
              >
                <Text style={{ color: '#17251d', fontWeight: '700' }}>{text}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={{ marginTop: 'auto', flexDirection: 'row', gap: 12 }}>
        <Pressable disabled={index === 0} onPress={() => setIndex((value) => value - 1)} style={{ flex: 1, borderWidth: 1, borderColor: '#aebbb2', borderRadius: 10, padding: 16, alignItems: 'center', opacity: index === 0 ? 0.4 : 1 }}>
          <Text style={{ fontWeight: '800', color: '#405047' }}>Previous</Text>
        </Pressable>
        <Pressable onPress={validateAndNext} style={{ flex: 1, backgroundColor: '#23704a', borderRadius: 10, padding: 16, alignItems: 'center' }}>
          <Text style={{ fontWeight: '800', color: 'white' }}>{index === questions.length - 1 ? 'Review' : 'Next'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
