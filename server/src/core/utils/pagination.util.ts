export interface PaginationMetaDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

export interface PaginatedResultDto<T> {
  items: T[];
  pagination: PaginationMetaDto;
}

export interface NormalizedPagination {
  page: number;
  limit: number;
  skip: number;
}

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 200;

/**
 * Normalizes optional `page` and `limit` query inputs into safe bounds
 * (`page >= 1`, `1 <= limit <= 200`), returning `undefined` when pagination is omitted.
 */
export function normalizePagination(
  page?: number | string | null,
  limit?: number | string | null
): NormalizedPagination | undefined {
  const hasPage = page !== undefined && page !== null && String(page).trim() !== '';
  const hasLimit = limit !== undefined && limit !== null && String(limit).trim() !== '';
  if (!hasPage && !hasLimit) {
    return undefined;
  }

  const parsedPage = hasPage ? Math.floor(Number(page)) : 1;
  const safePage = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const parsedLimit = hasLimit ? Math.floor(Number(limit)) : DEFAULT_PAGE_LIMIT;
  const safeLimit = Number.isFinite(parsedLimit) && parsedLimit >= 1
    ? Math.min(parsedLimit, MAX_PAGE_LIMIT)
    : DEFAULT_PAGE_LIMIT;

  return {
    page: safePage,
    limit: safeLimit,
    skip: (safePage - 1) * safeLimit,
  };
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number
): PaginationMetaDto {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
  };
}
