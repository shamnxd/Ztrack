import { describe, expect, it } from 'vitest'

import {
  adminAccountSchema,
  changeOwnPasswordSchema,
  resetPasswordSchema,
  signUpSchema,
} from './schemas'

describe('auth password validation', () => {
  it('accepts an 8-letter lowercase-only password across all frontend auth schemas', () => {
    const simple = 'abcdefgh'

    expect(
      signUpSchema.safeParse({
        fullName: 'Amara Diallo',
        email: 'amara@agency.test',
        password: simple,
        confirmPassword: simple,
      }).success,
    ).toBe(true)

    expect(
      resetPasswordSchema.safeParse({
        password: simple,
        confirmPassword: simple,
      }).success,
    ).toBe(true)

    expect(
      changeOwnPasswordSchema.safeParse({
        currentPassword: 'oldpassword',
        password: simple,
        confirmPassword: simple,
      }).success,
    ).toBe(true)

    expect(
      adminAccountSchema.safeParse({
        fullName: 'Ops Admin',
        email: 'ops@agency.test',
        password: simple,
        confirmPassword: simple,
      }).success,
    ).toBe(true)
  })

  it('rejects passwords shorter than 8 characters', () => {
    const short = 'abcdefg'
    const result = signUpSchema.safeParse({
      fullName: 'Amara Diallo',
      email: 'amara@agency.test',
      password: short,
      confirmPassword: short,
    })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Use at least 8 characters.')
    }
  })
})
