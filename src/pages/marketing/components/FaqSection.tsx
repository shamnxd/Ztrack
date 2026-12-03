import { FaqAccordion, type FaqAccordionItem } from './FaqAccordion'
import { LandingRail } from './LandingFrame'

const FAQS: readonly FaqAccordionItem[] = [
  {
    id: 'double-bookings',
    question: 'How does Ztrack prevent double bookings across the desk?',
    answer:
      'Your fleet list, calendar timeline, and rental booking form all read the same live schedule. Overlapping reservation dates for the same vehicle are rejected automatically at the database level.',
  },
  {
    id: 'renter-driver',
    question: 'Can we record the renter and driver separately on a contract?',
    answer:
      'Yes. Each contract stores the customer signing and paying independently from the licensed driver or authorized co-drivers taking the vehicle at handover.',
  },
  {
    id: 'deposits-revenue',
    question: 'Are security deposits counted as rental revenue?',
    answer:
      'No. Collected deposits stay tracked on their own ledger line separate from rental payments, so monthly revenue and operating results remain accurate.',
  },
  {
    id: 'costs-financing',
    question: 'How are maintenance costs separated from vehicle financing?',
    answer:
      'Running expenses such as repairs, servicing, and fuel are recorded separately from lender financing agreements and instalment schedules, giving a clearer picture of each vehicle.',
  },
  {
    id: 'gps-tracking',
    question: 'Does Ztrack support GPS tracking for our fleet?',
    answer:
      'Yes. You can connect a tracking provider inside your workspace settings to assign devices and view vehicle positions alongside active rentals.',
  },
  {
    id: 'workspace-isolation',
    question: 'Is our agency data isolated from other agencies?',
    answer:
      'Yes. Every agency workspace is strictly isolated with role-based permissions for owners, managers, and staff, plus your own logo and printed contract terms.',
  },
]

export function FaqSection() {
  return (
    <section id="faq" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-16 sm:px-8 sm:py-20">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
          <div>
            <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              Frequently asked questions
            </p>
            <h2 className="text-ink mt-2.5 text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2.125rem]">
              Common questions before getting started.
            </h2>
            <p className="text-ink-muted mt-3 max-w-md text-sm/6 font-light sm:text-[0.9375rem]/6">
              Answers on scheduling, contracts, financial tracking, and workspace isolation.
            </p>
          </div>

          <FaqAccordion items={FAQS} />
        </div>
      </LandingRail>
    </section>
  )
}
