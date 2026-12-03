import { useQuery } from '@tanstack/react-query'

import { fetchAvailablePlans, fetchPaymentHistory, fetchPlanOverview } from './api'

export const subscriptionKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'subscription'] as const,
}

export function usePlanOverview(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'overview'],
    queryFn: () => fetchPlanOverview(organizationId),
  })
}

export function useAvailablePlans(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'plans'],
    queryFn: () => fetchAvailablePlans(organizationId),
  })
}

export function usePaymentHistory(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'payments'],
    queryFn: () => fetchPaymentHistory(organizationId),
  })
}
