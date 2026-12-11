import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'

import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { useForceLightTheme } from '@/lib/theme/theme'

import { DynamicPricingSection } from './components/DynamicPricingSection'
import { FaqAccordion } from './components/FaqAccordion'
import { FinalCta } from './components/FinalCta'
import { LandingRail } from './components/LandingFrame'
import { MarketingFooter } from './components/MarketingFooter'
import { MarketingHeader } from './components/MarketingHeader'
import { PRICING_FAQS } from './faq-data'

export function PricingPage() {
  const { t } = useAppTranslation()
  useForceLightTheme()
  useDocumentSeo({ publicRoute: 'pricing' })

  const translatedFaqs = PRICING_FAQS.map((item) => ({
    ...item,
    question: item.questionKey
      ? t(item.questionKey, { defaultValue: item.question })
      : item.question,
    answer: item.answerKey ? t(item.answerKey, { defaultValue: item.answer }) : item.answer,
  }))

  return (
    <div className="marketing-landing bg-canvas min-h-dvh">
      <MarketingHeader />

      <main id="main">
        {/* Hero */}
        <section className="w-full">
          <LandingRail
            showBottomNodes
            className="flex flex-col items-center px-4 pt-16 pb-10 text-center sm:px-8 sm:pt-24 sm:pb-12"
          >
            <h1 className="text-ink max-w-[760px] text-[2.25rem] leading-[1.1] font-medium tracking-tight sm:text-5xl lg:text-[3.75rem]">
              {t('marketing.pricing.pageTitleBefore')}{' '}
              <span className="border-line-strong bg-surface mt-2 inline-block border border-dashed px-3 py-0.5 font-semibold sm:mt-1.5 sm:px-3.5">
                {t('marketing.pricing.pageTitleHighlight')}
              </span>
            </h1>

            <p className="text-ink-muted mt-5 max-w-[520px] text-sm/6 font-light sm:text-[0.9375rem]/6">
              {t('marketing.pricing.pageSubtitle')}
            </p>
          </LandingRail>
        </section>

        {/* Live Admin-configured Plan cards */}
        <section id="pricing" className="border-line-strong border-t border-dashed">
          <LandingRail showBottomNodes className="px-4 py-12 sm:px-8 sm:py-16">
            <DynamicPricingSection defaultInterval="yearly" />
          </LandingRail>
        </section>

        {/* Questions */}
        <section className="border-line-strong border-t border-dashed">
          <LandingRail showBottomNodes className="px-4 py-14 sm:px-8 sm:py-18">
            <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
              <div>
                <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
                  {t('marketing.pricing.faqEyebrow')}
                </p>
                <h2 className="text-ink mt-2.5 text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2.125rem]">
                  {t('marketing.pricing.faqTitle')}
                </h2>
                <p className="text-ink-muted mt-3 max-w-[360px] text-sm/6 font-light">
                  {t('marketing.pricing.faqSubtitle')}
                </p>
              </div>

              <FaqAccordion items={translatedFaqs} />
            </div>
          </LandingRail>
        </section>

        <FinalCta />
      </main>

      <MarketingFooter />
    </div>
  )
}
