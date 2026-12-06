import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LIST_PAGE_SIZE,
  buildPagedResult,
  escapeForOrFilter,
  resolvePaginationRange,
} from './pagination'

describe('supabase pagination helpers', () => {
  it('computes inclusive range bounds with safe defaults', () => {
    expect(resolvePaginationRange()).toEqual({
      page: 1,
      pageSize: DEFAULT_LIST_PAGE_SIZE,
      from: 0,
      to: DEFAULT_LIST_PAGE_SIZE - 1,
    })

    expect(resolvePaginationRange(3, 25)).toEqual({
      page: 3,
      pageSize: 25,
      from: 50,
      to: 74,
    })

    expect(resolvePaginationRange(-2, 500)).toEqual({
      page: 1,
      pageSize: 100,
      from: 0,
      to: 99,
    })
  })

  it('builds paged results with minimum pageCount of 1', () => {
    expect(buildPagedResult([], 0, 1, 25)).toEqual({
      rows: [],
      total: 0,
      page: 1,
      pageSize: 25,
      pageCount: 1,
    })
    expect(buildPagedResult(['a', 'b'], 52, 2, 25).pageCount).toBe(3)
  })

  it('strips PostgREST or-filter separator and wildcard characters', () => {
    expect(escapeForOrFilter('  KL-01, (test)*  ')).toBe('KL-01   test')
  })
})
