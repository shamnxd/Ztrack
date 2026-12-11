import type { BillingCycle } from '@/features/subscription/domain'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

export function BillingCycleToggle({
  value,
  onChange,
  className,
}: {
  readonly value: BillingCycle
  readonly onChange: (next: BillingCycle) => void
  readonly className?: string
}) {
  const { t } = useAppTranslation()
  const isYearly = value === 'yearly'

  return (
    <div
      role="group"
      aria-label="Billing interval"
      className={cn(
        'border-line-strong bg-surface inline-flex shrink-0 items-center gap-1 rounded-full border p-1',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onChange('monthly')}
        aria-pressed={!isYearly}
        className={cn(
          'min-h-11 rounded-full px-4 py-1.5 text-sm font-medium transition-colors sm:min-h-0',
          !isYearly ? 'bg-brand-700 text-ink-inverse' : 'text-ink-muted hover:text-ink',
        )}
      >
        {t('marketing.pricing.monthly')}
      </button>
      <button
        type="button"
        onClick={() => onChange('yearly')}
        aria-pressed={isYearly}
        className={cn(
          'inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors sm:min-h-0',
          isYearly ? 'bg-brand-700 text-ink-inverse' : 'text-ink-muted hover:text-ink',
        )}
      >
        <span>{t('marketing.pricing.yearly')}</span>
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-xs font-semibold',
            isYearly ? 'bg-white/20 text-white' : 'bg-brand-50 text-brand-700',
          )}
        >
          {t('marketing.pricing.saveBadge')}
        </span>
      </button>
    </div>
  )
}
