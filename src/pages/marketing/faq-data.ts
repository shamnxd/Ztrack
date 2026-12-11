export interface MarketingFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
  readonly questionKey?: string
  readonly answerKey?: string
}

export const HOMEPAGE_FAQS: readonly MarketingFaqItem[] = [
  {
    id: 'double-bookings',
    question: 'How does Ztrack prevent double bookings across the desk?',
    answer:
      'Your fleet list, calendar timeline, and rental booking form all read the same live schedule. Overlapping reservation dates for the same vehicle are rejected automatically at the database level.',
    questionKey: 'marketing.faq.homeItems.doubleBookingsQ',
    answerKey: 'marketing.faq.homeItems.doubleBookingsA',
  },
  {
    id: 'renter-driver',
    question: 'Can we record the renter and driver separately on a contract?',
    answer:
      'Yes. Each contract stores the customer signing and paying independently from the licensed driver or authorized co-drivers taking the vehicle at handover.',
    questionKey: 'marketing.faq.homeItems.renterDriverQ',
    answerKey: 'marketing.faq.homeItems.renterDriverA',
  },
  {
    id: 'deposits-revenue',
    question: 'Are security deposits counted as rental revenue?',
    answer:
      'No. Collected deposits stay tracked on their own ledger line separate from rental payments, so monthly revenue and operating results remain accurate.',
    questionKey: 'marketing.faq.homeItems.depositsQ',
    answerKey: 'marketing.faq.homeItems.depositsA',
  },
  {
    id: 'costs-financing',
    question: 'How are maintenance costs separated from vehicle financing?',
    answer:
      'Running expenses such as repairs, servicing, and fuel are recorded separately from lender financing agreements and instalment schedules, giving a clearer picture of each vehicle.',
    questionKey: 'marketing.faq.homeItems.financingQ',
    answerKey: 'marketing.faq.homeItems.financingA',
  },
  {
    id: 'gps-tracking',
    question: 'Does Ztrack support GPS tracking for our fleet?',
    answer:
      'Yes. You can connect a tracking provider inside your workspace settings to assign devices and view vehicle positions alongside active rentals.',
    questionKey: 'marketing.faq.homeItems.gpsQ',
    answerKey: 'marketing.faq.homeItems.gpsA',
  },
  {
    id: 'workspace-isolation',
    question: 'Is our agency data isolated from other agencies?',
    answer:
      'Yes. Every agency workspace is strictly isolated with role-based permissions for owners, managers, and staff, plus your own logo and printed contract terms.',
    questionKey: 'marketing.faq.homeItems.isolationQ',
    answerKey: 'marketing.faq.homeItems.isolationA',
  },
] as const

export const PRICING_FAQS: readonly MarketingFaqItem[] = [
  {
    id: 'free-start',
    question: 'Can we start on the Free plan without a card?',
    answer:
      'Yes. New agencies start on the Starter plan right away, and paid plans include configured free trials with automatic recurring billing once your trial concludes.',
    questionKey: 'marketing.faq.pricingItems.freeStartQ',
    answerKey: 'marketing.faq.pricingItems.freeStartA',
  },
  {
    id: 'switch-plans',
    question: 'Can we switch plans or return to Free later?',
    answer:
      'Yes. Owners can upgrade, change between monthly and annual cycles, or move back to the Starter plan at any time from the Billing page inside their workspace.',
    questionKey: 'marketing.faq.pricingItems.switchPlansQ',
    answerKey: 'marketing.faq.pricingItems.switchPlansA',
  },
  {
    id: 'per-contract-fees',
    question: 'Are there per-contract or per-driver fees?',
    answer:
      'No. You never pay extra per booking, signed PDF contract, or recorded payment. Plans scale cleanly by your fleet and team size.',
    questionKey: 'marketing.faq.pricingItems.perContractQ',
    answerKey: 'marketing.faq.pricingItems.perContractA',
  },
  {
    id: 'multi-agency-billing',
    question: 'How does multi-agency billing work?',
    answer:
      'Each agency workspace carries its own subscription, currency settings, and isolated customer records, managed independently by its owner.',
    questionKey: 'marketing.faq.pricingItems.multiAgencyQ',
    answerKey: 'marketing.faq.pricingItems.multiAgencyA',
  },
] as const
