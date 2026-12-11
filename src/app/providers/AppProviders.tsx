import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'

import { OfflineBanner } from '@/components/feedback/OfflineBanner'
import { PwaUpdateBanner } from '@/components/feedback/PwaUpdateBanner'
import { ToastProvider } from '@/components/ui/toast/ToastProvider'
import { useToast } from '@/components/ui/toast/toast-context'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { translate } from '@/lib/i18n/i18n'
import { toAppError, toErrorMessage } from '@/lib/supabase/errors'

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      silent?: boolean
    }
  }
}

function QueryProviderWithToasts({ children }: { children: ReactNode }) {
  const toast = useToast()

  // Created once per mount: a client shared across React roots would leak one
  // tenant's cached reads into another's session after a sign-out.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: {
          queries: {
            // Agency data changes when a colleague changes it, not on a timer.
            // Refetching on focus keeps a staff member's screen current when they
            // come back to the tab, without polling all day.
            refetchOnWindowFocus: true,
            staleTime: 30_000,
            retry: (failureCount, error) => {
              const kind = toAppError(error).kind
              // Retrying a permission or validation failure just repeats it.
              if (kind === 'permission' || kind === 'validation' || kind === 'notFound') {
                return false
              }
              return failureCount < 2
            },
          },
          mutations: {
            retry: false,
          },
        },
      }),
  )

  useEffect(() => {
    const cache = queryClient.getMutationCache()
    cache.config.onError = (error, _variables, _context, mutation) => {
      if (mutation.meta?.silent) return
      toast.error(translate('common.changeFailed'), toErrorMessage(error))
    }
    return () => {
      cache.config.onError = undefined
    }
  }, [queryClient, toast])

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <QueryProviderWithToasts>
        <OfflineBanner />
        <PwaUpdateBanner />
        <AuthProvider>{children}</AuthProvider>
      </QueryProviderWithToasts>
    </ToastProvider>
  )
}
