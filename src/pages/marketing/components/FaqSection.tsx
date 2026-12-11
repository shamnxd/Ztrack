import { useAppTranslation } from '@/lib/i18n/i18n'

import { HOMEPAGE_FAQS } from '../faq-data'
import { FaqAccordion } from './FaqAccordion'
import { LandingRail } from './LandingFrame'

export function FaqSection() {
  const { t } = useAppTranslation()
  const translatedFaqs = HOMEPAGE_FAQS.map((item) => ({
    ...item,
    question: item.questionKey
      ? t(item.questionKey, { defaultValue: item.question })
      : item.question,
    answer: item.answerKey ? t(item.answerKey, { defaultValue: item.answer }) : item.answer,
  }))

  return (
    <section id="faq" className="border-line-strong scroll-mt-20 border-t border-dashed">
      <LandingRail showBottomNodes className="px-4 py-16 sm:px-8 sm:py-20">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
          <div>
            <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
              {t('marketing.faq.eyebrow')}
            </p>
            <h2 className="text-ink mt-2.5 text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2.125rem]">
              {t('marketing.faq.title')}
            </h2>
            <p className="text-ink-muted mt-3 max-w-md text-sm/6 font-light sm:text-[0.9375rem]/6">
              {t('marketing.faq.subtitle')}
            </p>
          </div>

          <FaqAccordion items={translatedFaqs} />
        </div>
      </LandingRail>
    </section>
  )
}
