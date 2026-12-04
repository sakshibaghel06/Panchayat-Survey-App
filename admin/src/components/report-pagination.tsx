"use client";

type Props = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
};

export function ReportPagination({ page, pageSize, total, onPageChange }: Props) {
  const pageCount = Math.ceil(total / pageSize);
  if (pageCount <= 1) return null;

  const firstItem = page * pageSize + 1;
  const lastItem = Math.min((page + 1) * pageSize, total);
  return (
    <nav className="report-pagination" aria-label="Report pages">
      <span>Showing {firstItem}–{lastItem} of {total}</span>
      <div>
        <button className="button button-secondary" disabled={page === 0} onClick={() => onPageChange(page - 1)}>Previous</button>
        <span>Page {page + 1} of {pageCount}</span>
        <button className="button button-secondary" disabled={page + 1 >= pageCount} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </nav>
  );
}
