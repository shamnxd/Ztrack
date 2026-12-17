import { useQueryClient } from '@tanstack/react-query'

import { paths } from '@/app/routes/paths'
import { ButtonLink, PageHeader } from '@/components/ui'
import { SubscriptionPaymentsSection } from '@/features/platform/components/SubscriptionPaymentsSection'

/** Subscription charges (Razorpay & manual) with refund tracking. */
export function AdminPaymentsPage() {
  const client = useQueryClient()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payments"
        description="Subscription charges, manual collections, and refunds across Ztrack."
        actions={
          <ButtonLink to={paths.adminFinance} size="sm" variant="secondary">
            Open Finance & Partners
          </ButtonLink>
        }
      />

      <SubscriptionPaymentsSection
        onChanged={() => client.invalidateQueries({ queryKey: ['platform'] })}
      />
    </div>
  )
}
