import type { PaginationMeta } from "@elegans/shared";

/** Builds standardized pagination metadata from total item count and page bounds. */
export function buildPaginationMeta(
  total: number,
  page: number,
  pageSize: number,
): PaginationMeta {
  const safeTotal = Math.max(0, total);
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / pageSize);
  return {
    total: safeTotal,
    page,
    pageSize,
    totalPages,
  };
}

/** Returns the 1-indexed slice of items for the requested page. */
export function slicePage<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
