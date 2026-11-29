export type AppRole = "super_admin" | "panchayat_admin" | "survey_operator";

export type DashboardSection =
  | "overview"
  | "panchayats"
  | "users"
  | "questions"
  | "results"
  | "reports"
  | "operator";

export type Panchayat = {
  id: string;
  name: string;
  district: string;
  block: string;
  code: string;
  status: "active" | "inactive";
  createdAt: string;
};

export type DemoUser = {
  id: string;
  fullName: string;
  email: string;
  role: AppRole;
  panchayatId: string | null;
  isActive: boolean;
  lastActiveAt: string | null;
  accessResetRequestedAt: string | null;
};

export type SurveyQuestion = {
  id: string;
  order: number;
  text: string;
  type: "text" | "multiple_choice";
  options: [string, string, string, string] | null;
  isRequired: boolean;
  isActive: boolean;
  createdAt: string;
};

export type GeoPoint = {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
};

export type AudioMetadata = {
  status: "none" | "recorded_local" | "upload_pending" | "uploaded";
  recordedAt: string | null;
  durationSeconds: number | null;
};

export type SurveyAnswer = {
  questionId: string;
  questionText: string;
  textValue: string | null;
  selectedOption: number | null;
  selectedLabel: string | null;
};

export type Survey = {
  id: string;
  panchayatId: string;
  operatorId: string;
  operatorName: string;
  consentedAt: string | null;
  startedAt: string;
  finishedAt: string | null;
  syncStatus: "local" | "pending" | "uploaded" | "failed";
  location: GeoPoint | null;
  audio: AudioMetadata;
  answers: SurveyAnswer[];
};

export type DemoData = {
  panchayats: Panchayat[];
  users: DemoUser[];
  questions: SurveyQuestion[];
  surveys: Survey[];
};

export type NewSurveyInput = Omit<Survey, "id" | "finishedAt" | "syncStatus">;

export const roleLabels: Record<AppRole, string> = {
  super_admin: "Super Admin",
  panchayat_admin: "Panchayat Administrator",
  survey_operator: "Survey Operator",
};
