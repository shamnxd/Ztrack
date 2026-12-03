import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'
import { ArrowLeft, Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { useForceLightTheme } from '@/lib/theme/theme'
import { LandingRail } from '@/pages/marketing/components/LandingFrame'

export interface AuthLayoutProps {
  title: string
  description?: ReactNode
  children: ReactNode
  /** Secondary line beneath the card: "Already have an account?" and similar. */
  footer?: ReactNode
}

const HIGHLIGHTS = [
  'Live calendar lock prevents overlapping vehicle bookings',
  'Rental revenue, deposits, and financing tracked separately',
  'Each agency stays strictly isolated with role permissions',
] as const

/**
 * Shared frame for authentication and agency onboarding screens, visually aligned
 * with the Ztrack marketing pages using the light architectural grid, Urbanist
 * display headings, Geist body copy, and brand-blue accents without an extra top navbar.
 */
export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
  useForceLightTheme()

  return (
    <div className="marketing-landing bg-canvas flex min-h-dvh flex-col">
      <main className="flex flex-1 flex-col">
        <LandingRail
          fillHeight
          className="flex items-center justify-center px-4 py-8 sm:px-8 sm:py-12"
        >
          <div className="border-line-strong bg-surface mx-auto grid w-full max-w-[920px] overflow-hidden rounded-2xl border shadow-[0_12px_36px_-18px_rgba(15,23,42,0.12)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <aside className="border-line hidden flex-col justify-between border-r border-dashed bg-linear-to-t from-brand-100/75 via-brand-50/40 to-surface p-9 lg:flex">
              <div>
                <Link
                  to={paths.overview}
                  className="inline-flex rounded-md focus-visible:outline-offset-4"
                  aria-label="Ztrack home"
                >
                  <Wordmark size="lg" />
                </Link>

                <p className="text-ink-subtle mt-8 text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
                  Vehicle rental platform
                </p>
                <h2 className="text-ink mt-2.5 text-[1.625rem] leading-[1.2] font-semibold tracking-tight">
                  Every vehicle, contract and payment in one place.
                </h2>
                <p className="text-ink-muted mt-3 text-sm leading-6 font-light">
                  Track availability, issue agreements, record deposits, and review unit economics
                  across your fleet.
                </p>

                <ul className="mt-7 space-y-3">
                  {HIGHLIGHTS.map((item) => (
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

            <div className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
              <div className="mb-5 flex items-center justify-between gap-4">
                <Link
                  to={paths.overview}
                  className="inline-flex rounded-md focus-visible:outline-offset-4 lg:hidden"
                  aria-label="Ztrack home"
                >
                  <Wordmark />
                </Link>

                <Link
                  to={paths.overview}
                  className="text-ink-muted hover:text-ink ml-auto inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  <span>Back to home</span>
                </Link>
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

      <footer className="pb-6 text-center lg:hidden">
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
