import { updateDemoData } from "@/data/demo-store";
import type { SurveyQuestion } from "@/types/models";

export type QuestionInput = Pick<
  SurveyQuestion,
  "text" | "type" | "options" | "isRequired" | "isActive" | "order"
>;

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `question-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function validateQuestion(input: QuestionInput): QuestionInput {
  const text = input.text.trim();
  if (!text) throw new Error("Enter the question text.");
  if (!Number.isInteger(input.order) || input.order < 1) {
    throw new Error("Question order must be a positive whole number.");
  }
  if (input.type === "multiple_choice") {
    const options = input.options?.map((option) => option.trim()) ?? [];
    if (options.length !== 4 || options.some((option) => !option)) {
      throw new Error("Multiple-choice questions need four non-empty options.");
    }
    return { ...input, text, options: options as [string, string, string, string] };
  }
  return { ...input, text, options: null };
}

export function createQuestion(input: QuestionInput): SurveyQuestion {
  const cleaned = validateQuestion(input);
  const question: SurveyQuestion = {
    id: createId(),
    ...cleaned,
    createdAt: new Date().toISOString(),
  };
  updateDemoData((data) => {
    const questions = [...data.questions].sort((a, b) => a.order - b.order);
    questions.splice(Math.min(cleaned.order - 1, questions.length), 0, question);
    return {
      ...data,
      questions: questions.map((item, index) => ({ ...item, order: index + 1 })),
    };
  });
  return question;
}

export function updateQuestion(id: string, input: QuestionInput): void {
  const cleaned = validateQuestion(input);
  updateDemoData((data) => {
    const existing = data.questions.find((question) => question.id === id);
    if (!existing) {
      throw new Error("This question could not be found.");
    }
    const question = { ...existing, ...cleaned };
    const questions = data.questions
      .filter((item) => item.id !== id)
      .sort((a, b) => a.order - b.order);
    questions.splice(Math.min(cleaned.order - 1, questions.length), 0, question);
    return {
      ...data,
      questions: questions.map((item, index) => ({ ...item, order: index + 1 })),
    };
  });
}

export function setQuestionActive(id: string, active: boolean): void {
  updateDemoData((data) => {
    if (!data.questions.some((question) => question.id === id)) {
      throw new Error("This question could not be found.");
    }
    return {
      ...data,
      questions: data.questions.map((question) => question.id === id
        ? { ...question, isActive: active }
        : question),
    };
  });
}

export function deleteQuestion(id: string): void {
  updateDemoData((data) => {
    if (!data.questions.some((question) => question.id === id)) {
      throw new Error("This question could not be found.");
    }
    return { ...data, questions: data.questions.filter((question) => question.id !== id) };
  });
}

export function moveQuestion(id: string, direction: -1 | 1): void {
  updateDemoData((data) => {
    const questions = [...data.questions].sort((a, b) => a.order - b.order);
    const index = questions.findIndex((question) => question.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= questions.length) return data;
    [questions[index], questions[target]] = [questions[target], questions[index]];
    return {
      ...data,
      questions: questions.map((question, itemIndex) => ({ ...question, order: itemIndex + 1 })),
    };
  });
}
