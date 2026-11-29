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

export type PendingBrowserSurvey = {
  client_submission_id: string;
  panchayat_id: string;
  started_at: string;
  finished_at: string;
  consented_at: string;
  recording_interrupted?: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  answers: OfflineAnswer[];
  audio_blob: Blob | null;
  audio_mime: string;
};

const DB_NAME = "panchayat-survey-pwa";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("questions")) db.createObjectStore("questions");
      if (!db.objectStoreNames.contains("pending_surveys")) db.createObjectStore("pending_surveys", { keyPath: "client_submission_id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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
