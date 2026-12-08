import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { fetchMyEmailVerificationStatus } from './api'
import { useAuth } from './auth-context'

export const emailVerificationKeys = {
  byUser: (userId: string | null) => ['auth', 'email-verification', userId] as const,
}

export function useEmailVerificationStatus() {
  const { user, status } = useAuth()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: emailVerificationKeys.byUser(user?.id ?? null),
    queryFn: () => fetchMyEmailVerificationStatus(user!.id, user?.email ?? null),
    enabled: status === 'authenticated' && Boolean(user?.id),
    staleTime: 60_000,
    retry: false,
  })

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: ['auth', 'email-verification'],
      }),
    [queryClient],
  )

  return {
    ...query,
    email: query.data?.email ?? user?.email ?? null,
    isVerified: query.data ? query.data.isVerified : true,
    needsVerification: Boolean(query.data && !query.data.isVerified),
    refresh,
  }
}
