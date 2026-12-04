export const REPORT_PAGE_SIZE = 25;

export function getReportRange(page: number): { from: number; to: number } {
  const safePage = Number.isFinite(page) ? Math.max(0, Math.floor(page)) : 0;
  const from = safePage * REPORT_PAGE_SIZE;
  return { from, to: from + REPORT_PAGE_SIZE - 1 };
}

function utcDateBoundary(value: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError("Report dates must use YYYY-MM-DD format.");
  }
  const boundary = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(boundary.getTime()) || boundary.toISOString().slice(0, 10) !== value) {
    throw new RangeError("Report date is not a valid calendar date.");
  }
  return boundary.toISOString();
}

export function getReportDateBounds(dateFrom: string, dateTo: string): {
  from: string | null;
  toExclusive: string | null;
} {
  const from = utcDateBoundary(dateFrom);
  const endDate = utcDateBoundary(dateTo);
  if (from && endDate && from > endDate) {
    throw new RangeError("Report start date must not be after its end date.");
  }
  return {
    from,
    toExclusive: endDate
      ? new Date(new Date(endDate).getTime() + 24 * 60 * 60 * 1000).toISOString()
      : null,
  };
}
