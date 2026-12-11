import {
  Banknote,
  CalendarRange,
  CarFront,
  CreditCard,
  FileSignature,
  MapPinned,
  TrendingUp,
  Users,
} from 'lucide-react'
import { type ComponentType, useState } from 'react'

import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import { LandingRail } from './LandingFrame'

const MODULES: {
  labelKey: string
  descKey: string
  icon: ComponentType<{ className?: string }>
}[] = [
  {
    labelKey: 'marketing.features.items.rentalsTitle',
    descKey: 'marketing.features.items.rentalsDesc',
    icon: FileSignature,
  },
  {
    labelKey: 'marketing.features.items.calendarTitle',
    descKey: 'marketing.features.items.calendarDesc',
    icon: CalendarRange,
  },
  {
    labelKey: 'marketing.features.items.vehiclesTitle',
    descKey: 'marketing.features.items.vehiclesDesc',
    icon: CarFront,
  },
  {
    labelKey: 'marketing.features.items.customersTitle',
    descKey: 'marketing.features.items.customersDesc',
    icon: Users,
  },
  {
    labelKey: 'marketing.features.items.paymentsTitle',
    descKey: 'marketing.features.items.paymentsDesc',
    icon: CreditCard,
  },
  {
    labelKey: 'marketing.features.items.expensesTitle',
    descKey: 'marketing.features.items.expensesDesc',
    icon: Banknote,
  },
  {
    labelKey: 'marketing.features.items.reportsTitle',
    descKey: 'marketing.features.items.reportsDesc',
    icon: TrendingUp,
  },
  {
    labelKey: 'marketing.features.items.gpsTitle',
    descKey: 'marketing.features.items.gpsDesc',
    icon: MapPinned,
  },
]

export function FeatureGrid() {
  const { t } = useAppTranslation()
  const [activeIndex, setActiveIndex] = useState(0)

  return (
    <section id="features" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-12 sm:px-8 sm:py-16">
        <div className="max-w-xl">
          <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
            {t('marketing.features.eyebrow')}
          </p>
          <h2 className="text-ink mt-2.5 text-[1.75rem] font-semibold tracking-tight sm:text-2xl lg:text-[2rem]">
            {t('marketing.features.title')}
          </h2>
          <p className="text-ink-muted mt-3 text-base leading-7 font-light">
            {t('marketing.features.subtitle')}
          </p>
        </div>

        <ul className="border-line bg-line mt-8 grid grid-cols-1 gap-px border sm:grid-cols-2 lg:grid-cols-4">
          {MODULES.map(({ labelKey, descKey, icon: Icon }, index) => {
            const isActive = activeIndex === index
            const isLastColumn = index % 4 === 3

            return (
              <li
                key={labelKey}
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                className={cn(
                  'relative p-5 transition-colors duration-150 sm:px-6 sm:py-7',
                  isActive
                    ? 'bg-linear-to-t from-brand-100/80 via-brand-50/45 to-surface'
                    : 'bg-surface hover:bg-surface-muted/60',
                )}
              >
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'bg-brand-600 absolute top-1/2 z-10 hidden h-6 w-1 -translate-y-1/2 rounded-full lg:block',
                      isLastColumn ? '-start-0.5' : '-end-0.5',
                    )}
                  />
                ) : null}

                <div className="flex items-center gap-2">
                  <Icon className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                  <h3 className="text-ink text-[0.9375rem] font-semibold">{t(labelKey)}</h3>
                </div>

                <p className="text-ink-muted mt-3 text-[0.8125rem] leading-5.5 font-light">
                  {t(descKey)}
                </p>
              </li>
            )
          })}
        </ul>
      </LandingRail>
    </section>
  )
}
