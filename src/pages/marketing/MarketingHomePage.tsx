import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { useForceLightTheme } from '@/lib/theme/theme'

import { Differentiation } from './components/Differentiation'
import { DynamicPricingSection } from './components/DynamicPricingSection'
import { FaqSection } from './components/FaqSection'
import { FeatureGrid } from './components/FeatureGrid'
import { FinalCta } from './components/FinalCta'
import { Hero } from './components/Hero'
import { LandingRail } from './components/LandingFrame'
import { MarketingFooter } from './components/MarketingFooter'
import { MarketingHeader } from './components/MarketingHeader'

/**
 * The public, customer-facing homepage — shown at `/` to a signed-out
 * visitor only (see the `publicHome` branch in `RequireAuth`). An
 * authenticated user never sees this: `/` opens the Overview dashboard for
 * them exactly as it always has.
 *
 * This is its own lazy route chunk (see AppRouter.tsx), so nothing here pulls
 * in the authenticated shell, its feature modules, MapLibre or React PDF —
 * a signed-out visit to `/` downloads only this page.
 */
export function MarketingHomePage() {
  const { t } = useAppTranslation()
  useForceLightTheme()
  useDocumentSeo({ publicRoute: 'home' })
  const { hash } = useLocation()

  useEffect(() => {
    if (!hash) return
    const target = document.getElementById(hash.slice(1))
    target?.scrollIntoView({ behavior: 'smooth' })
  }, [hash])

  return (
    <div className="marketing-landing bg-canvas min-h-dvh">
      <MarketingHeader />
      <main id="main">
        <Hero />
        <FeatureGrid />
        <Differentiation />
        <section id="pricing" className="border-line-strong border-t border-dashed">
          <LandingRail showBottomNodes className="px-4 py-14 sm:px-8 sm:py-18">
            <DynamicPricingSection
              heading={t('marketing.pricing.homeHeading')}
              subheading={t('marketing.pricing.homeSubheading')}
              defaultInterval="yearly"
            />
          </LandingRail>
        </section>
        <FaqSection />
        <FinalCta />
      </main>
      <MarketingFooter />
    </div>
  )
}
