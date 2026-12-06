export const DEFAULT_LIST_PAGE_SIZE = 25

export interface PagedResult<T> {
  readonly rows: T[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly pageCount: number
}

/** Normalizes page and pageSize bounds and computes the inclusive Supabase `.range(from, to)` offsets. */
export function resolvePaginationRange(
  page?: number,
  pageSize?: number,
): { page: number; pageSize: number; from: number; to: number } {
  const safePage = Math.max(1, page ?? 1)
  const safePageSize = Math.min(100, Math.max(1, pageSize ?? DEFAULT_LIST_PAGE_SIZE))
  const from = (safePage - 1) * safePageSize
  return {
    page: safePage,
    pageSize: safePageSize,
    from,
    to: from + safePageSize - 1,
  }
}

export function buildPagedResult<T>(
  rows: T[],
  count: number | null,
  page: number,
  pageSize: number,
): PagedResult<T> {
  const total = count ?? 0
  return {
    rows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/** Strips PostgREST `.or(...)` syntax delimiters from user search strings. */
export function escapeForOrFilter(term: string): string {
  return term.replace(/[,()*]/g, ' ').trim()
}
