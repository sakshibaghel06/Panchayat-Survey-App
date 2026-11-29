import { getDemoSnapshot, updateDemoData } from "@/data/demo-store";
import type { NewSurveyInput, Survey } from "@/types/models";

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `survey-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDemoSurvey(input: NewSurveyInput): Survey {
  const survey: Survey = {
    ...input,
    id: createId(),
    finishedAt: new Date().toISOString(),
    syncStatus: "local",
  };
  updateDemoData((data) => {
    const panchayat = data.panchayats.find((item) => item.id === input.panchayatId);
    const operator = data.users.find((item) => item.id === input.operatorId);
    if (!panchayat || panchayat.status !== "active") {
      throw new Error("An active Panchayat must be selected before saving a survey.");
    }
    if (!operator || operator.role !== "survey_operator" || !operator.isActive) {
      throw new Error("An active survey operator must be selected before saving a survey.");
    }
    if (operator.panchayatId !== panchayat.id) {
      throw new Error("The selected operator is not assigned to this Panchayat.");
    }
    const activeQuestions = data.questions.filter((question) => question.isActive);
    const answeredIds = new Set(input.answers.map((answer) => answer.questionId));
    const unansweredRequired = activeQuestions.some((question) => question.isRequired && !answeredIds.has(question.id));
    if (unansweredRequired) throw new Error("Complete all required questions before submission.");
    return { ...data, surveys: [survey, ...data.surveys] };
  });
  return survey;
}

export function getSurveys(): Survey[] {
  return getDemoSnapshot().data.surveys;
}
