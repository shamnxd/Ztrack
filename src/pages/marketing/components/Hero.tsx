import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Button } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'

import { BookDemoDialog } from './BookDemoDialog'
import { LandingRail } from './LandingFrame'
import { OverviewMock } from './ProductMocks'

export function Hero() {
  const { t } = useAppTranslation()
  const [isDemoOpen, setIsDemoOpen] = useState(false)

  return (
    <section className="w-full">
      <LandingRail
        showBottomNodes
        className="max-sm:bg-linear-to-t max-sm:from-brand-50/70 max-sm:via-transparent max-sm:to-transparent flex flex-col items-center px-5 py-16 text-center sm:px-8 sm:pt-24 sm:pb-0 lg:pt-28"
      >
        <h1 className="text-ink max-w-[780px] text-[2.25rem] leading-[1.12] font-medium tracking-tight sm:text-5xl lg:text-[4rem]">
          {t('marketing.hero.titleBefore')}{' '}
          <span className="border-line-strong bg-surface mt-2 inline-block border border-dashed px-3 py-0.5 font-semibold sm:mt-1.5 sm:px-3.5">
            {t('marketing.hero.titleHighlight')}
          </span>
        </h1>

        <p className="text-ink-muted mt-5 max-w-[360px] text-[0.9375rem] leading-6 font-light sm:max-w-[540px]">
          {t('marketing.hero.subtitle')}
        </p>

        <div className="mt-8 flex w-full flex-row flex-wrap items-center justify-center gap-3 sm:mt-7 sm:w-auto sm:gap-3.5">
          <Button
            variant="primary"
            size="lg"
            onClick={() => setIsDemoOpen(true)}
            className="h-11 w-auto rounded-full px-5 text-sm font-semibold whitespace-nowrap transition-transform duration-200 hover:scale-[1.02] active:scale-100 sm:px-6"
            trailingIcon={<ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />}
          >
            {t('marketing.cta.bookDemo')}
          </Button>
          <Link
            to={paths.signIn}
            className="border-line-strong bg-surface text-ink hover:bg-surface-inset inline-flex h-11 w-auto items-center justify-center rounded-full border px-5 text-sm font-medium whitespace-nowrap transition-colors sm:px-6"
          >
            {t('marketing.cta.signIn')}
          </Link>
        </div>

        <div id="overview" className="mt-12 hidden w-full max-w-[1220px] scroll-mt-24 sm:block">
          <div className="border-line-strong bg-surface shadow-raised relative overflow-hidden rounded-t-xl rounded-b-none border-x border-t border-b-0 sm:max-h-[340px] lg:max-h-none">
            <OverviewMock />
            <div
              aria-hidden="true"
              className="from-surface/95 via-surface/40 pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t to-transparent lg:hidden"
            />
          </div>
        </div>
      </LandingRail>

      <BookDemoDialog open={isDemoOpen} onOpenChange={setIsDemoOpen} />
    </section>
  )
}
