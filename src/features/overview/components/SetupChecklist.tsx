import { Check } from 'lucide-react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatTimeZoneLabel } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'
import type { Organization, OrganizationOverviewRow } from '@/types/database'

interface ChecklistStep {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly isComplete: boolean
  /** Present only when the step can actually be completed today. */
  readonly actionLabel?: string
  readonly actionTo?: string
}

export interface SetupChecklistProps {
  organization: Organization
  overview: OrganizationOverviewRow
  canEditSettings: boolean
}

/**
 * Progress through first-run setup, computed from the agency's actual records.
 *
 * Every state here is read from the database — a step is ticked because the data
 * is there, never because the interface assumed it. Steps whose module is not
 * open yet are listed without a button rather than given one that leads nowhere.
 */
export function SetupChecklist({ organization, overview, canEditSettings }: SetupChecklistProps) {
  const { t } = useAppTranslation()
  const hasContactDetails =
    Boolean(organization.phone) ||
    Boolean(organization.email) ||
    Boolean(organization.address_line1)

  const steps: ChecklistStep[] = [
    {
      id: 'agency',
      title: t('workspace.overview.stepAgencyTitle'),
      detail: t('workspace.overview.stepAgencyDetail', {
        name: organization.name,
        currency: organization.default_currency,
        zone: formatTimeZoneLabel(organization.time_zone),
      }),
      isComplete: true,
      ...(canEditSettings
        ? {
            actionLabel: t('workspace.overview.changeAction'),
            actionTo: `${paths.settings}#regional`,
          }
        : {}),
    },
    {
      id: 'contact',
      title: t('workspace.overview.stepContactTitle'),
      detail: t('workspace.overview.stepContactDetail'),
      isComplete: hasContactDetails,
      ...(canEditSettings
        ? {
            actionLabel: t('workspace.overview.stepContactAction'),
            actionTo: `${paths.settings}#general`,
          }
        : {}),
    },
    {
      id: 'logo',
      title: t('workspace.overview.stepLogoTitle'),
      detail: t('workspace.overview.stepLogoDetail'),
      isComplete: organization.logo_path !== null,
      ...(canEditSettings
        ? {
            actionLabel: t('workspace.overview.stepLogoAction'),
            actionTo: `${paths.settings}#branding`,
          }
        : {}),
    },
    {
      id: 'fleet',
      title: t('workspace.overview.stepFleetTitle'),
      detail: t('workspace.overview.stepFleetDetail'),
      isComplete: overview.fleet_total > 0,
    },
    {
      id: 'customers',
      title: t('workspace.overview.stepCustomersTitle'),
      detail: t('workspace.overview.stepCustomersDetail'),
      isComplete: overview.customers_total > 0,
    },
    {
      id: 'contract',
      title: t('workspace.overview.stepContractTitle'),
      detail: t('workspace.overview.stepContractDetail'),
      isComplete: overview.rentals_total > 0,
    },
  ]

  const completed = steps.filter((step) => step.isComplete).length

  return (
    <div>
      <div className="border-line flex items-baseline justify-between border-b px-5 py-4">
        <div>
          <h2 className="text-[0.9375rem] leading-5 font-semibold">
            {t('workspace.overview.gettingSetUp')}
          </h2>
          <p className="text-ink-muted mt-0.5 text-[0.8125rem]">
            {t('workspace.overview.setupSubtitle')}
          </p>
        </div>
        <p data-numeric="" className="text-ink-subtle text-[0.8125rem] font-medium">
          {t('workspace.overview.stepsCompleted', { done: completed, total: steps.length })}
        </p>
      </div>

      <ol className="divide-line divide-y">
        {steps.map((step) => (
          <li
            key={step.id}
            className="flex flex-wrap items-start gap-3 px-4 py-3.5 sm:flex-nowrap sm:px-5"
          >
            <span
              aria-hidden="true"
              className={cn(
                'mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border',
                step.isComplete
                  ? 'bg-brand-700 border-brand-700 text-ink-on-brand'
                  : 'border-line-strong bg-surface',
              )}
            >
              {step.isComplete ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>

            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'text-[0.8125rem] font-medium',
                  step.isComplete ? 'text-ink-muted' : 'text-ink',
                )}
              >
                {step.title}
                <span className="sr-only">
                  {step.isComplete
                    ? t('workspace.extra.calendarOverview.checklistDoneSr')
                    : t('workspace.extra.calendarOverview.checklistNotDoneSr')}
                </span>
              </p>
              <p className="text-ink-subtle mt-0.5 text-[0.75rem] leading-4">{step.detail}</p>
            </div>

            {step.actionTo && step.actionLabel ? (
              // A link, not a button in link's clothing: this navigates, so it
              // should open in a new tab on middle-click like any other link.
              <Link
                to={step.actionTo}
                className="text-ink-muted hover:bg-surface-inset hover:text-ink shrink-0 rounded-md px-2.5 py-1.5 text-[0.8125rem] font-medium transition-colors"
              >
                {step.actionLabel}
              </Link>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  )
}
