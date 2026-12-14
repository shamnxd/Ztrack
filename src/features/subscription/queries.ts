import { useQuery } from '@tanstack/react-query'

import { fetchAvailablePlans, fetchPaymentHistory, fetchPlanOverview } from './api'

export const subscriptionKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'subscription'] as const,
}

export function usePlanOverview(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'overview'],
    queryFn: () => fetchPlanOverview(organizationId),
    staleTime: 2 * 60_000,
  })
}

export function useAvailablePlans(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'plans'],
    queryFn: () => fetchAvailablePlans(organizationId),
    staleTime: 5 * 60_000,
  })
}

export function usePaymentHistory(organizationId: string) {
  return useQuery({
    queryKey: [...subscriptionKeys.all(organizationId), 'payments'],
    queryFn: () => fetchPaymentHistory(organizationId),
  })
}
