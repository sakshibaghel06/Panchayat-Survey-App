export type OfflineQuestion = {
  id: string;
  sort_order: number;
  text: string;
  type: "text" | "multiple_choice";
  option_1: string | null;
  option_2: string | null;
  option_3: string | null;
  option_4: string | null;
  is_required?: boolean;
};

export type OfflineAnswer = {
  question_id: string;
  text_value: string | null;
  selected_option: number | null;
};

export type OfflineIdentity = {
  user_id: string;
  role: "super_admin" | "panchayat_admin" | "survey_operator";
  panchayat_id: string | null;
  verified_at: string;
};

export type BrowserSurveyDraft = {
  user_id: string;
  panchayat_id: string;
  client_submission_id?: string;
  started_at: string;
  consented_at: string;
  location_consent?: boolean;
  audio_consent?: boolean;
  location_consented_at?: string | null;
  audio_consented_at?: string | null;
  recording_started?: boolean;
  stage: "questions" | "review";
  questions: OfflineQuestion[];
  index: number;
  answers: OfflineAnswer[];
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
};

export type PendingBrowserSurvey = {
  client_submission_id: string;
  owner_user_id?: string;
  panchayat_id: string;
  started_at: string;
  finished_at: string;
  consented_at: string;
  location_consented_at?: string | null;
  audio_consented_at?: string | null;
  recording_interrupted?: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  answers: OfflineAnswer[];
  audio_blob: Blob | null;
  audio_mime: string;
};

const DB_NAME = "panchayat-survey-pwa";
const DB_VERSION = 2;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("questions")) db.createObjectStore("questions");
      if (!db.objectStoreNames.contains("pending_surveys")) db.createObjectStore("pending_surveys", { keyPath: "client_submission_id" });
      if (!db.objectStoreNames.contains("offline_identities")) db.createObjectStore("offline_identities", { keyPath: "user_id" });
      if (!db.objectStoreNames.contains("survey_drafts")) db.createObjectStore("survey_drafts", { keyPath: "user_id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveOfflineIdentity(identity: OfflineIdentity): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("offline_identities", "readwrite");
    transaction.objectStore("offline_identities").put(identity);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function getOfflineIdentity(userId: string): Promise<OfflineIdentity | null> {
  const db = await openDb();
  const result = await new Promise<OfflineIdentity | undefined>((resolve, reject) => {
    const transaction = db.transaction("offline_identities", "readonly");
    const request = transaction.objectStore("offline_identities").get(userId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result ?? null;
}

export async function removeOfflineIdentity(userId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("offline_identities", "readwrite");
    transaction.objectStore("offline_identities").delete(userId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function saveBrowserSurveyDraft(draft: BrowserSurveyDraft): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("survey_drafts", "readwrite");
    transaction.objectStore("survey_drafts").put(draft);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function getBrowserSurveyDraft(userId: string): Promise<BrowserSurveyDraft | null> {
  const db = await openDb();
  const result = await new Promise<BrowserSurveyDraft | undefined>((resolve, reject) => {
    const transaction = db.transaction("survey_drafts", "readonly");
    const request = transaction.objectStore("survey_drafts").get(userId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result ?? null;
}

export async function removeBrowserSurveyDraft(userId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("survey_drafts", "readwrite");
    transaction.objectStore("survey_drafts").delete(userId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function cacheQuestions(questions: OfflineQuestion[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("questions", "readwrite");
    transaction.objectStore("questions").put(questions, "active");
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function getCachedQuestions(): Promise<OfflineQuestion[]> {
  const db = await openDb();
  const result = await new Promise<OfflineQuestion[] | undefined>((resolve, reject) => {
    const transaction = db.transaction("questions", "readonly");
    const request = transaction.objectStore("questions").get("active");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result ?? [];
}

export async function savePendingSurvey(survey: PendingBrowserSurvey): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("pending_surveys", "readwrite");
    transaction.objectStore("pending_surveys").put(survey);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function getPendingSurveys(): Promise<PendingBrowserSurvey[]> {
  const db = await openDb();
  const result = await new Promise<PendingBrowserSurvey[]>((resolve, reject) => {
    const transaction = db.transaction("pending_surveys", "readonly");
    const request = transaction.objectStore("pending_surveys").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result;
}

export async function removePendingSurvey(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("pending_surveys", "readwrite");
    transaction.objectStore("pending_surveys").delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}
