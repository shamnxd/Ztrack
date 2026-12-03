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

import { cn } from '@/lib/utils/cn'

import { LandingRail } from './LandingFrame'

const MODULES: {
  label: string
  description: string
  icon: ComponentType<{ className?: string }>
}[] = [
  {
    label: 'Rentals & contracts',
    description: 'Manage bookings, signed PDF agreements, inspections, and returns.',
    icon: FileSignature,
  },
  {
    label: 'Calendar timeline',
    description: 'Track scheduled fleet bookings and block overlapping dates automatically.',
    icon: CalendarRange,
  },
  {
    label: 'Vehicles & compliance',
    description: 'Monitor vehicle availability, service logs, and insurance expiry alerts.',
    icon: CarFront,
  },
  {
    label: 'Customers & drivers',
    description: 'Keep verified renter profiles, licences, and co-drivers on file.',
    icon: Users,
  },
  {
    label: 'Payments & deposits',
    description: 'Separate collected rent from security deposits and open balances.',
    icon: CreditCard,
  },
  {
    label: 'Expenses & financing',
    description: 'Log repairs and fuel alongside lender financing and instalments.',
    icon: Banknote,
  },
  {
    label: 'Operating reports',
    description: 'Review monthly revenue, expenses, and per-vehicle margins at a glance.',
    icon: TrendingUp,
  },
  {
    label: 'GPS & team access',
    description: 'Connect live tracking devices with scoped staff roles and branding.',
    icon: MapPinned,
  },
]

export function FeatureGrid() {
  const [activeIndex, setActiveIndex] = useState(0)

  return (
    <section id="features" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-12 sm:px-8 sm:py-16">
        <div className="max-w-xl">
          <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
            Platform modules
          </p>
          <h2 className="text-ink mt-2.5 text-[1.75rem] font-semibold tracking-tight sm:text-2xl lg:text-[2rem]">
            Every module in one workspace.
          </h2>
          <p className="text-ink-muted mt-3 text-base leading-7 font-light">
            Built so dispatch, finance, and customer records stay in sync across your team.
          </p>
        </div>

        <ul className="border-line bg-line mt-8 grid grid-cols-1 gap-px border sm:grid-cols-2 lg:grid-cols-4">
          {MODULES.map(({ label, description, icon: Icon }, index) => {
            const isActive = activeIndex === index
            const isLastColumn = index % 4 === 3

            return (
              <li
                key={label}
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
                      isLastColumn ? '-left-0.5' : '-right-0.5',
                    )}
                  />
                ) : null}

                <div className="flex items-center gap-2">
                  <Icon className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                  <h3 className="text-ink text-[0.9375rem] font-semibold">{label}</h3>
                </div>

                <p className="text-ink-muted mt-3 text-[0.8125rem] leading-5.5 font-light">
                  {description}
                </p>
              </li>
            )
          })}
        </ul>
      </LandingRail>
    </section>
  )
}
