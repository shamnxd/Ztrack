import { Building2, CalendarClock, Scale, ShieldCheck, UserCheck, Wallet } from 'lucide-react'
import type { ComponentType } from 'react'

import { LandingRail } from './LandingFrame'

const POINTS: {
  title: string
  body: string
  icon: ComponentType<{ className?: string }>
}[] = [
  {
    title: 'Double bookings blocked automatically',
    body: 'Overlapping reservation dates are rejected at the database level so two agents never promise the same vehicle.',
    icon: ShieldCheck,
  },
  {
    title: 'One continuous rental lifecycle',
    body: 'Reservation, signed contract, pickup inspection, and return settle cleanly on a single connected record.',
    icon: CalendarClock,
  },
  {
    title: 'Separate renters and drivers',
    body: 'Track who pays the invoice independently from the licensed driver taking the keys at handover.',
    icon: UserCheck,
  },
  {
    title: 'Deposits kept separate from revenue',
    body: 'Security deposits stay accounted for on their own line so monthly rental income stays accurate.',
    icon: Wallet,
  },
  {
    title: 'Operating costs separate from financing',
    body: 'Compare vehicle maintenance and fuel costs separately from lender payments so true unit profitability stands out.',
    icon: Scale,
  },
  {
    title: 'Strict agency workspace isolation',
    body: 'Every staff role, document, and vehicle stays scoped strictly inside your own agency.',
    icon: Building2,
  },
]

export function Differentiation() {
  return (
    <section id="operations" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-16 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
            Built for rental desks
          </p>
          <h2 className="text-ink mt-3 text-[1.875rem] font-semibold tracking-tight sm:text-[2.25rem]">
            Purpose-built for vehicle rental workflows.
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {POINTS.map((point) => (
            <div key={point.title}>
              <point.icon className="text-brand-600 size-5.5" aria-hidden="true" />
              <h3 className="text-ink mt-3 text-base font-semibold">{point.title}</h3>
              <p className="text-ink-muted mt-2 text-[0.8125rem] leading-6">{point.body}</p>
            </div>
          ))}
        </div>
      </LandingRail>
    </section>
  )
}
