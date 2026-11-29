import type { DemoData, Survey, SurveyQuestion } from "@/types/models";

function daysAgo(days: number, hour: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 20, 0, 0);
  return date.toISOString();
}

const panchayats = [
  {
    id: "panchayat-nandipur",
    name: "Nandipur",
    district: "Jaipur",
    block: "Sanganer",
    code: "RJ-JPR-001",
    status: "active" as const,
    createdAt: daysAgo(140, 10),
  },
  {
    id: "panchayat-bhairavpur",
    name: "Bhairavpur",
    district: "Jaipur",
    block: "Chaksu",
    code: "RJ-JPR-002",
    status: "active" as const,
    createdAt: daysAgo(110, 10),
  },
  {
    id: "panchayat-chandrapur",
    name: "Chandrapur",
    district: "Ajmer",
    block: "Kishangarh",
    code: "RJ-AJM-001",
    status: "active" as const,
    createdAt: daysAgo(85, 10),
  },
  {
    id: "panchayat-rampur",
    name: "Rampur",
    district: "Tonk",
    block: "Deoli",
    code: "RJ-TNK-001",
    status: "inactive" as const,
    createdAt: daysAgo(60, 10),
  },
];

const users = [
  {
    id: "user-super-admin",
    fullName: "Aarav Sharma",
    email: "aarav.sharma@demo.local",
    role: "super_admin" as const,
    panchayatId: null,
    isActive: true,
    lastActiveAt: daysAgo(0, 9),
    accessResetRequestedAt: null,
  },
  {
    id: "user-bhairav-admin",
    fullName: "Meera Joshi",
    email: "meera.joshi@demo.local",
    role: "panchayat_admin" as const,
    panchayatId: "panchayat-bhairavpur",
    isActive: true,
    lastActiveAt: daysAgo(0, 8),
    accessResetRequestedAt: null,
  },
  {
    id: "user-bhairav-operator",
    fullName: "Ravi Kumar",
    email: "ravi.kumar@demo.local",
    role: "survey_operator" as const,
    panchayatId: "panchayat-bhairavpur",
    isActive: true,
    lastActiveAt: daysAgo(0, 8),
    accessResetRequestedAt: null,
  },
  {
    id: "user-nandipur-operator",
    fullName: "Kavita Devi",
    email: "kavita.devi@demo.local",
    role: "survey_operator" as const,
    panchayatId: "panchayat-nandipur",
    isActive: true,
    lastActiveAt: daysAgo(1, 15),
    accessResetRequestedAt: null,
  },
  {
    id: "user-nandipur-admin",
    fullName: "Suresh Lal",
    email: "suresh.lal@demo.local",
    role: "panchayat_admin" as const,
    panchayatId: "panchayat-nandipur",
    isActive: true,
    lastActiveAt: daysAgo(2, 11),
    accessResetRequestedAt: null,
  },
  {
    id: "user-chandrapur-operator",
    fullName: "Pooja Singh",
    email: "pooja.singh@demo.local",
    role: "survey_operator" as const,
    panchayatId: "panchayat-chandrapur",
    isActive: true,
    lastActiveAt: daysAgo(1, 12),
    accessResetRequestedAt: null,
  },
  {
    id: "user-rampur-operator",
    fullName: "Imran Khan",
    email: "imran.khan@demo.local",
    role: "survey_operator" as const,
    panchayatId: "panchayat-rampur",
    isActive: false,
    lastActiveAt: daysAgo(16, 10),
    accessResetRequestedAt: null,
  },
];

const questions: SurveyQuestion[] = [
  {
    id: "question-household-size",
    order: 1,
    text: "How many people currently live in your household?",
    type: "text",
    options: null,
    isRequired: true,
    isActive: true,
    createdAt: daysAgo(120, 10),
  },
  {
    id: "question-water-source",
    order: 2,
    text: "What is your household's main source of drinking water?",
    type: "multiple_choice",
    options: ["Piped supply", "Community hand pump", "Private well", "Other source"],
    isRequired: true,
    isActive: true,
    createdAt: daysAgo(120, 10),
  },
  {
    id: "question-water-days",
    order: 3,
    text: "How many days per week is water available?",
    type: "multiple_choice",
    options: ["Every day", "5–6 days", "2–4 days", "Once or less"],
    isRequired: true,
    isActive: true,
    createdAt: daysAgo(118, 10),
  },
  {
    id: "question-sanitation",
    order: 4,
    text: "Does your household have access to a functional toilet?",
    type: "multiple_choice",
    options: ["Yes, private", "Yes, shared", "No", "Prefer not to say"],
    isRequired: true,
    isActive: true,
    createdAt: daysAgo(115, 10),
  },
  {
    id: "question-priority",
    order: 5,
    text: "What is the most important improvement for your community?",
    type: "text",
    options: null,
    isRequired: false,
    isActive: true,
    createdAt: daysAgo(110, 10),
  },
  {
    id: "question-school",
    order: 6,
    text: "Is there a government school within your village?",
    type: "multiple_choice",
    options: ["Yes, within the village", "Yes, nearby", "No", "Not sure"],
    isRequired: false,
    isActive: false,
    createdAt: daysAgo(90, 10),
  },
];

function buildSampleSurvey(index: number, questionList: SurveyQuestion[]): Survey {
  const panchayatIds = panchayats.map((item) => item.id);
  const operators = users.filter((item) => item.role === "survey_operator");
  const panchayatId = panchayatIds[index % panchayatIds.length];
  const operator = operators.find((item) => item.panchayatId === panchayatId);
  if (!operator) {
    throw new Error(`No demo survey operator is assigned to Panchayat ${panchayatId}.`);
  }
  const startedAt = daysAgo((index * 7) % 180, 8 + (index % 8));
  const answers = questionList
    .filter((question) => question.isActive)
    .slice(0, 4)
    .map((question, questionIndex) => {
      const selectedOption = question.type === "multiple_choice"
        ? ((index + questionIndex) % 4) + 1
        : null;
      return {
        questionId: question.id,
        questionText: question.text,
        textValue: question.type === "text"
          ? String(3 + ((index + questionIndex) % 6))
          : null,
        selectedOption,
        selectedLabel: selectedOption ? question.options?.[selectedOption - 1] ?? null : null,
      };
    });

  return {
    id: `demo-survey-${String(index + 1).padStart(3, "0")}`,
    panchayatId,
    operatorId: operator.id,
    operatorName: operator.fullName,
    consentedAt: startedAt,
    startedAt,
    finishedAt: new Date(new Date(startedAt).getTime() + 8 * 60_000).toISOString(),
    syncStatus: "local",
    location: index % 4 === 0
      ? null
      : {
          latitude: 26.82 + index * 0.006,
          longitude: 75.79 + index * 0.008,
          accuracyM: 8 + (index % 17),
        },
    audio: {
      status: index % 3 === 0 ? "recorded_local" : "none",
      recordedAt: index % 3 === 0 ? startedAt : null,
      durationSeconds: index % 3 === 0 ? 45 + index : null,
    },
    answers,
  };
}

export function createDemoSeed(): DemoData {
  return {
    panchayats,
    users,
    questions,
    surveys: Array.from({ length: 28 }, (_, index) => buildSampleSurvey(index, questions)),
  };
}
