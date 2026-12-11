import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'
import { ArrowLeft, Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useForceLightTheme } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'
import { LandingRail } from '@/pages/marketing/components/LandingFrame'

export interface AuthLayoutProps {
  title: string
  description?: ReactNode
  children: ReactNode
  /** Secondary line beneath the card: "Already have an account?" and similar. */
  footer?: ReactNode
  /** Renders full-screen white without the outer card on `< sm` mobile viewports while preserving tablet and desktop. */
  fullScreenOnMobile?: boolean
}

/**
 * Shared frame for authentication and agency onboarding screens, visually aligned
 * with the Ztrack marketing pages using the light architectural grid, Urbanist
 * display headings, Geist body copy, and brand-blue accents without an extra top navbar.
 */
export function AuthLayout({
  title,
  description,
  children,
  footer,
  fullScreenOnMobile = false,
}: AuthLayoutProps) {
  useForceLightTheme()
  const { t } = useAppTranslation()
  const highlights = [
    t('auth.layout.highlight1'),
    t('auth.layout.highlight2'),
    t('auth.layout.highlight3'),
  ]

  return (
    <div
      className={cn(
        'marketing-landing flex min-h-dvh flex-col',
        fullScreenOnMobile ? 'bg-white sm:bg-canvas' : 'bg-canvas',
      )}
    >
      <main className="flex flex-1 flex-col">
        <LandingRail
          fillHeight
          flushBelow={fullScreenOnMobile ? 'sm' : undefined}
          className={cn(
            'flex',
            fullScreenOnMobile
              ? 'flex-col items-stretch p-0 sm:flex-row sm:items-center sm:justify-center sm:px-8 sm:py-12'
              : 'items-center justify-center px-4 py-8 sm:px-8 sm:py-12',
          )}
        >
          <div
            className={cn(
              'mx-auto grid w-full max-w-[920px] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]',
              fullScreenOnMobile
                ? 'flex-1 bg-white sm:flex-none sm:overflow-hidden sm:rounded-2xl sm:border sm:border-line-strong sm:bg-surface sm:shadow-[0_12px_36px_-18px_rgba(15,23,42,0.12)]'
                : 'border-line-strong bg-surface overflow-hidden rounded-2xl border shadow-[0_12px_36px_-18px_rgba(15,23,42,0.12)]',
            )}
          >
            <aside className="border-line hidden flex-col justify-between border-e border-dashed bg-linear-to-t from-brand-100/75 via-brand-50/40 to-surface p-9 lg:flex">
              <div>
                <Link
                  to={paths.overview}
                  className="inline-flex rounded-md focus-visible:outline-offset-4"
                  aria-label="Ztrack home"
                >
                  <Wordmark size="lg" />
                </Link>

                <p className="text-ink-subtle mt-8 text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
                  {t('auth.layout.eyebrow')}
                </p>
                <h2 className="text-ink mt-2.5 text-[1.625rem] leading-[1.2] font-semibold tracking-tight">
                  {t('auth.layout.headline')}
                </h2>
                <p className="text-ink-muted mt-3 text-sm leading-6 font-light">
                  {t('auth.layout.description')}
                </p>

                <ul className="mt-7 space-y-3">
                  {highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-[0.8125rem] leading-5">
                      <Check className="text-brand-600 mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <span className="text-ink">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="border-line border-t border-dashed pt-4">
                <p className="text-ink-subtle text-[0.75rem]">
                  {PRODUCT_BRAND.fullName} ·{' '}
                  <a
                    href={PRODUCT_BRAND.creatorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-ink underline underline-offset-2 transition-colors"
                  >
                    {PRODUCT_BRAND.attribution}
                  </a>
                </p>
              </div>
            </aside>

            <div
              className={cn(
                'flex flex-col justify-center',
                fullScreenOnMobile ? 'px-5 py-6 sm:p-8 lg:p-10' : 'p-6 sm:p-8 lg:p-10',
              )}
            >
              <div className="mb-5 flex items-center justify-between gap-4">
                <Link
                  to={paths.overview}
                  className="inline-flex rounded-md focus-visible:outline-offset-4 lg:hidden"
                  aria-label="Ztrack home"
                >
                  <Wordmark />
                </Link>

                <div className="ms-auto flex items-center gap-3">
                  <LanguageSwitcher variant="header" />
                  <Link
                    to={paths.overview}
                    className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
                  >
                    <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                    <span>{t('common.backHome')}</span>
                  </Link>
                </div>
              </div>

              <div>
                <h1 className="text-ink text-[1.5rem] leading-tight font-semibold tracking-tight sm:text-[1.75rem]">
                  {title}
                </h1>
                {description ? (
                  <p className="text-ink-muted mt-2 text-[0.8125rem] leading-5 font-light sm:text-sm">
                    {description}
                  </p>
                ) : null}
              </div>

              <div className="mt-6">{children}</div>

              {footer ? (
                <div className="text-ink-muted border-line mt-6 border-t border-dashed pt-5 text-center text-[0.8125rem]">
                  {footer}
                </div>
              ) : null}
            </div>
          </div>
        </LandingRail>
      </main>

      <footer
        className={cn(
          'pb-6 text-center lg:hidden',
          fullScreenOnMobile && 'bg-white px-5 sm:bg-transparent sm:px-0',
        )}
      >
        <p className="text-ink-subtle text-[0.75rem]">
          {PRODUCT_BRAND.fullName} ·{' '}
          <a
            href={PRODUCT_BRAND.creatorUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ink underline underline-offset-2 transition-colors"
          >
            {PRODUCT_BRAND.attribution}
          </a>
        </p>
      </footer>
    </div>
  )
}
