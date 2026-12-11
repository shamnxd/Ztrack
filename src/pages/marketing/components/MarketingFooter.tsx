import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { getAppName } from '@/lib/config/env'
import { useAppTranslation } from '@/lib/i18n/i18n'

import { LandingRail } from './LandingFrame'

const PRODUCT_LINKS = [
  { labelKey: 'marketing.nav.overview', to: `${paths.overview}#overview` },
  { labelKey: 'marketing.nav.features', to: `${paths.overview}#features` },
  { labelKey: 'marketing.nav.operations', to: `${paths.overview}#operations` },
  { labelKey: 'marketing.nav.faq', to: `${paths.overview}#faq` },
  { labelKey: 'marketing.nav.pricing', to: paths.pricing },
] as const

/**
 * Restrained by design — creator attribution lives only here on the public site,
 * keeping product identity and agency branding cleanly separated.
 */
export function MarketingFooter() {
  const { t } = useAppTranslation()

  return (
    <footer className="border-line-strong bg-surface/60 border-t border-dashed">
      <LandingRail className="px-4 py-12 sm:px-8 sm:py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.7fr)_minmax(0,0.8fr)]">
          <div className="space-y-3">
            <Wordmark size="lg" />
            <p className="text-ink-muted max-w-sm text-[0.8125rem] leading-6 font-light">
              {t('marketing.footer.tagline')}
            </p>
          </div>

          <div>
            <p className="text-ink text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              {t('marketing.footer.productHeading')}
            </p>
            <nav aria-label="Footer product" className="mt-3.5 flex flex-col gap-2.5">
              {PRODUCT_LINKS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
                >
                  {t(item.labelKey)}
                </Link>
              ))}
            </nav>
          </div>

          <div>
            <p className="text-ink text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              {t('marketing.footer.accountHeading')}
            </p>
            <nav aria-label="Account" className="mt-3.5 flex flex-col gap-2.5">
              <Link
                to={paths.signIn}
                className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
              >
                {t('marketing.cta.signIn')}
              </Link>
              <Link
                to={paths.signUp}
                className="text-ink-muted hover:text-ink text-[0.8125rem] transition-colors"
              >
                {t('marketing.cta.createAgencyAccount')}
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
