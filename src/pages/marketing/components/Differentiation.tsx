import { Building2, CalendarClock, Scale, ShieldCheck, UserCheck, Wallet } from 'lucide-react'
import type { ComponentType } from 'react'

import { useAppTranslation } from '@/lib/i18n/i18n'

import { LandingRail } from './LandingFrame'

const POINTS: {
  titleKey: string
  bodyKey: string
  icon: ComponentType<{ className?: string }>
}[] = [
  {
    titleKey: 'marketing.differentiation.items.noDoubleBookingTitle',
    bodyKey: 'marketing.differentiation.items.noDoubleBookingDesc',
    icon: ShieldCheck,
  },
  {
    titleKey: 'marketing.differentiation.items.lifecycleTitle',
    bodyKey: 'marketing.differentiation.items.lifecycleDesc',
    icon: CalendarClock,
  },
  {
    titleKey: 'marketing.differentiation.items.renterDriverTitle',
    bodyKey: 'marketing.differentiation.items.renterDriverDesc',
    icon: UserCheck,
  },
  {
    titleKey: 'marketing.differentiation.items.depositsTitle',
    bodyKey: 'marketing.differentiation.items.depositsDesc',
    icon: Wallet,
  },
  {
    titleKey: 'marketing.differentiation.items.costsTitle',
    bodyKey: 'marketing.differentiation.items.costsDesc',
    icon: Scale,
  },
  {
    titleKey: 'marketing.differentiation.items.isolationTitle',
    bodyKey: 'marketing.differentiation.items.isolationDesc',
    icon: Building2,
  },
]

export function Differentiation() {
  const { t } = useAppTranslation()

  return (
    <section id="operations" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-16 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
            {t('marketing.differentiation.eyebrow')}
          </p>
          <h2 className="text-ink mt-3 text-[1.875rem] font-semibold tracking-tight sm:text-[2.25rem]">
            {t('marketing.differentiation.title')}
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {POINTS.map((point) => (
            <div key={point.titleKey}>
              <point.icon className="text-brand-600 size-5.5" aria-hidden="true" />
              <h3 className="text-ink mt-3 text-base font-semibold">{t(point.titleKey)}</h3>
              <p className="text-ink-muted mt-2 text-[0.8125rem] leading-6">{t(point.bodyKey)}</p>
            </div>
          ))}
        </div>
      </LandingRail>
    </section>
  )
}
