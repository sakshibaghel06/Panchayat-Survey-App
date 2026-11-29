import type { SurveyAnswer, SurveyQuestion } from "@/types/models";

export type DraftAnswer = {
  textValue: string;
  selectedOption: number | null;
};

export function buildSurveyAnswers(
  questions: SurveyQuestion[],
  draft: Record<string, DraftAnswer>,
): SurveyAnswer[] {
  const answers: SurveyAnswer[] = [];
  for (const question of questions) {
    const answer = draft[question.id];
    if (!answer) continue;
    if (question.type === "text") {
      const textValue = answer.textValue.trim();
      if (textValue) {
        answers.push({
            questionId: question.id,
            questionText: question.text,
            textValue,
            selectedOption: null,
            selectedLabel: null,
          });
      }
      continue;
    }
    const selectedOption = answer.selectedOption;
    const selectedLabel = selectedOption ? question.options?.[selectedOption - 1] ?? null : null;
    if (selectedLabel) {
      answers.push({
          questionId: question.id,
          questionText: question.text,
          textValue: null,
          selectedOption,
          selectedLabel,
        });
    }
  }
  return answers;
}
