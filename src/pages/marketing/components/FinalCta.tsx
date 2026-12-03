import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'

import { LandingRail } from './LandingFrame'
import { PrimaryCta } from './PrimaryCta'

export function FinalCta() {
  return (
    <section
      id="get-started"
      className="bg-brand-700 border-line-strong scroll-mt-20 border-t border-dashed"
    >
      <LandingRail className="border-white/20 px-4 py-20 text-center sm:px-8 sm:py-24">
        <p className="text-ink-inverse/85 text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
          Get started
        </p>
        <h2 className="text-ink-inverse mx-auto mt-3 max-w-xl text-[1.875rem] font-semibold tracking-tight sm:text-[2.25rem]">
          Ready to run your rental business from one place?
        </h2>
        <p className="text-ink-inverse/90 mx-auto mt-4 max-w-md text-[0.9375rem] leading-6 font-light">
          Set up your agency in minutes with fleet, contracts, payments, and reporting ready from
          day one.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          <PrimaryCta
            variant="secondary"
            className="rounded-full px-6 font-semibold"
            trailingIcon={<ArrowUpRight className="size-4" aria-hidden="true" />}
          />
          <Link
            to={paths.signIn}
            className="text-ink-inverse hover:text-ink-inverse rounded-full border border-white/35 px-6 py-2.5 text-sm font-medium transition-colors hover:bg-white/15"
          >
            Sign in
          </Link>
        </div>
      </LandingRail>
    </section>
  )
}
