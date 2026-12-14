import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { changeI18nLanguage } from '@/lib/i18n/i18n'
import { extraAr } from '@/lib/i18n/translations/extra/ar'
import { extraDe } from '@/lib/i18n/translations/extra/de'
import { extraEn } from '@/lib/i18n/translations/extra/en'
import { extraEs } from '@/lib/i18n/translations/extra/es'
import { extraFr } from '@/lib/i18n/translations/extra/fr'
import { extraHi } from '@/lib/i18n/translations/extra/hi'
import { extraPt } from '@/lib/i18n/translations/extra/pt'

const NON_EN_BUNDLES = [
  ['ar', extraAr],
  ['hi', extraHi],
  ['fr', extraFr],
  ['es', extraEs],
  ['de', extraDe],
  ['pt', extraPt],
] as const

describe('workspace extra translations across all 7 languages', () => {
  afterEach(async () => {
    cleanup()
    await changeI18nLanguage('en')
  })

  it('has complete non-empty localized strings for all modules in every supported language', () => {
    const sections = [
      'receipts',
      'financeUi',
      'rentalsUi',
      'fleetOpsUi',
      'peopleAndSettingsUi',
      'rentalOps',
      'calendarOverview',
      'fleetPeopleDeep',
      'workspaceOpsDeep',
      'financePagesDeep',
      'expensesDeep',
      'opsFinancingDeep',
      'reportsDeep',
    ] as const

    for (const [locale, bundle] of NON_EN_BUNDLES) {
      for (const section of sections) {
        const enSection = extraEn[section] as unknown as Record<string, string>
        const locSection = bundle[section] as unknown as Record<string, string>
        expect(Object.keys(locSection)).toEqual(Object.keys(enSection))

        for (const key of Object.keys(enSection)) {
          const val = locSection[key] ?? ''
          expect(val, `${locale}.${section}.${key} must be non-empty`).toBeTruthy()
          expect(val.trim().length, `${locale}.${section}.${key} trimmed`).toBeGreaterThan(0)
        }
      }

      // Representative keys across modules must differ from English in non-English locales.
      expect(bundle.receipts.createTitle).not.toBe(extraEn.receipts.createTitle)
      expect(bundle.financeUi.collectPayment).not.toBe(extraEn.financeUi.collectPayment)
      expect(bundle.rentalsUi.confirmReservation).not.toBe(extraEn.rentalsUi.confirmReservation)
      expect(bundle.fleetOpsUi.addVehicle).not.toBe(extraEn.fleetOpsUi.addVehicle)
      expect(bundle.peopleAndSettingsUi.addCustomer).not.toBe(
        extraEn.peopleAndSettingsUi.addCustomer,
      )
    }
  })

  it('updates rental badges dynamically when switching to Arabic or Hindi', async () => {
    await changeI18nLanguage('ar')
    render(<RentalStatusBadge status="reserved" />)
    expect(screen.getByText('محجوز')).toBeInTheDocument()

    cleanup()
    await changeI18nLanguage('hi')
    render(<RentalStatusBadge status="active" />)
    expect(screen.getByText('सक्रिय')).toBeInTheDocument()
  })
})
