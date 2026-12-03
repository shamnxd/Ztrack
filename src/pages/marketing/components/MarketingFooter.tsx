import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { getAppName } from '@/lib/config/env'

import { LandingRail } from './LandingFrame'

const PRODUCT_LINKS = [
  { label: 'Overview', to: `${paths.overview}#overview` },
  { label: 'Features', to: `${paths.overview}#features` },
  { label: 'Operations', to: `${paths.overview}#operations` },
  { label: 'FAQ', to: `${paths.overview}#faq` },
  { label: 'Pricing', to: paths.pricing },
] as const

/**
 * Restrained by design — creator attribution lives only here on the public site,
 * keeping product identity and agency branding cleanly separated.
 */
export function MarketingFooter() {
  return (
    <footer className="border-line-strong bg-surface/60 border-t border-dashed">
      <LandingRail className="px-4 py-12 sm:px-8 sm:py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.7fr)_minmax(0,0.8fr)]">
          <div className="space-y-3">
            <Wordmark size="lg" />
            <p className="text-ink-muted max-w-sm text-[0.8125rem] leading-6 font-light">
              Built for vehicle rental agencies to manage vehicles, contracts, payments, expenses,
              and daily desk operations from one workspace.
            </p>
          </div>

          <div>
            <p className="text-ink text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              Product
            </p>
            <nav aria-label="Footer product" className="mt-3.5 flex flex-col gap-2.5">
              {PRODUCT_LINKS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div>
            <p className="text-ink text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              Account
            </p>
            <nav aria-label="Account" className="mt-3.5 flex flex-col gap-2.5">
              <Link
                to={paths.signIn}
                className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
              >
                Sign in
              </Link>
              <Link
                to={paths.signUp}
                className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
              >
                Create agency account
              </Link>
            </nav>
          </div>
        </div>

        <div className="border-line-strong mt-10 flex flex-col items-start justify-between gap-2 border-t border-dashed pt-6 sm:flex-row sm:items-center">
          <p className="text-ink-subtle text-[0.75rem]">
            © {new Date().getFullYear()} {getAppName()}
          </p>
          <a
            href={PRODUCT_BRAND.creatorUrl}
            target="_blank"
            rel="noreferrer"
            className="text-ink-subtle hover:text-ink text-[0.75rem] underline decoration-transparent underline-offset-2 transition-colors hover:decoration-current"
          >
            {PRODUCT_BRAND.attribution}
          </a>
        </div>
      </LandingRail>
    </footer>
  )
}
