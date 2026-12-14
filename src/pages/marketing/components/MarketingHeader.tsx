import * as Dialog from '@radix-ui/react-dialog'
import { Menu, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { Wordmark } from '@/components/brand/Wordmark'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import { LandingRail } from './LandingFrame'
import { PrimaryCta } from './PrimaryCta'

const NAV_LINKS = [
  { key: 'marketing.nav.overview', to: `${paths.overview}#overview` },
  { key: 'marketing.nav.features', to: `${paths.overview}#features` },
  { key: 'marketing.nav.operations', to: `${paths.overview}#operations` },
  { key: 'marketing.nav.pricing', to: paths.pricing },
] as const

export function MarketingHeader() {
  const { t } = useAppTranslation()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const { pathname } = useLocation()

  return (
    <header className="border-line-strong bg-canvas/90 sticky top-0 z-40 w-full border-b border-dashed backdrop-blur">
      <LandingRail showBottomNodes flushOnMobile className="bg-surface/95">
        <div className="flex items-center justify-between gap-4 px-4 py-3.5 md:px-6">
          <Link
            to={paths.overview}
            className="rounded-md focus-visible:outline-offset-4"
            aria-label="Ztrack home"
          >
            <Wordmark size="lg" />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-10 text-sm md:flex">
            {NAV_LINKS.map((link) => {
              const isActive = link.to === paths.pricing && pathname === paths.pricing
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  onMouseEnter={() => prefetchRoute(link.to)}
                  onFocus={() => prefetchRoute(link.to)}
                  onTouchStart={() => prefetchRoute(link.to)}
                  className={cn(
                    'font-medium transition-colors',
                    isActive ? 'text-ink' : 'text-ink-muted hover:text-ink',
                  )}
                >
                  {t(link.key)}
                </Link>
              )
            })}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <LanguageSwitcher variant="header" />
            <PrimaryCta size="md" className="rounded-full px-5 font-semibold" />
          </div>

          <div className="flex items-center gap-1.5 md:hidden">
            <LanguageSwitcher variant="header" />
            <Dialog.Root open={isMenuOpen} onOpenChange={setIsMenuOpen}>
              <Dialog.Trigger
                className="text-ink hover:text-ink-muted inline-flex items-center justify-center bg-transparent p-1.5 transition-colors"
                aria-label={t('common.openMenu')}
              >
                <Menu className="size-5" aria-hidden="true" />
              </Dialog.Trigger>

              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
                <Dialog.Content
                  className="bg-canvas fixed inset-x-0 top-0 z-50 outline-none"
                  aria-describedby={undefined}
                >
                  <Dialog.Title className="sr-only">Menu</Dialog.Title>
                  <div className="border-line-strong flex h-16 items-center justify-between border-b border-dashed px-4 sm:px-6">
                    <Wordmark size="lg" />
                    <Dialog.Close
                      className="text-ink hover:text-ink-muted inline-flex items-center justify-center bg-transparent p-1.5 transition-colors"
                      aria-label={t('common.closeMenu')}
                    >
                      <X className="size-5" aria-hidden="true" />
                    </Dialog.Close>
                  </div>

                  <nav aria-label="Mobile" className="flex flex-col gap-1 px-4 py-4 sm:px-6">
                    {NAV_LINKS.map((link) => (
                      <Link
                        key={link.to}
                        to={link.to}
                        onTouchStart={() => prefetchRoute(link.to)}
                        onFocus={() => prefetchRoute(link.to)}
                        onClick={() => setIsMenuOpen(false)}
                        className="text-ink hover:bg-surface-inset rounded-md px-3 py-2.5 text-sm font-medium transition-colors"
                      >
                        {t(link.key)}
                      </Link>
                    ))}
                  </nav>

                  <div className="border-line-strong flex flex-col gap-2.5 border-t border-dashed px-4 py-4 sm:px-6">
                    <PrimaryCta size="lg" className="w-full rounded-full font-semibold" />
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </div>
      </LandingRail>
    </header>
  )
}
