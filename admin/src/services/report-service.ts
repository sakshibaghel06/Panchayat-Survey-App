import type { DemoData, Panchayat, Survey } from "@/types/models";

export type ReportRow = {
  panchayat: Panchayat;
  surveyCount: number;
  completedCount: number;
  pendingCount: number;
  completionRate: number;
};

export function buildPanchayatReport(data: DemoData, from?: string, to?: string): ReportRow[] {
  const surveys = filterSurveysByDate(data.surveys, from, to);
  return data.panchayats.map((panchayat) => {
    const matching = surveys.filter((survey) => survey.panchayatId === panchayat.id);
    const completedCount = matching.filter((survey) => Boolean(survey.finishedAt)).length;
    const pendingCount = matching.filter((survey) => survey.syncStatus === "local" || survey.syncStatus === "pending").length;
    return {
      panchayat,
      surveyCount: matching.length,
      completedCount,
      pendingCount,
      completionRate: matching.length ? Math.round((completedCount / matching.length) * 100) : 0,
    };
  });
}

export function filterSurveysByDate(surveys: Survey[], from?: string, to?: string): Survey[] {
  return surveys.filter((survey) => {
    const date = survey.finishedAt?.slice(0, 10) ?? survey.startedAt.slice(0, 10);
    return (!from || date >= from) && (!to || date <= to);
  });
}
