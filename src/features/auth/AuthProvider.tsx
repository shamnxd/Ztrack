import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getSupabaseClient } from '@/lib/supabase/client'

import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context'

/**
 * Owns the session for the whole application.
 *
 * Restoration order matters: `getSession()` resolves from storage first so a
 * reload does not flash the sign-in screen, and only then does the subscription
 * take over. Until that first resolution the status stays `loading`, which is
 * what keeps ProtectedRoute from redirecting a signed-in user to sign in.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [isRecoverySession, setIsRecoverySession] = useState(false)
  const lastUserIdRef = useRef<string | null>(null)

  useEffect(() => {
    const supabase = getSupabaseClient()
    let active = true

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return
        lastUserIdRef.current = data.session?.user?.id ?? null
        setSession(data.session)
        setStatus(data.session ? 'authenticated' : 'unauthenticated')
      })
      .catch(() => {
        if (!active) return
        // A corrupt or unreachable session store must not leave the app stuck
        // on a loading screen; treat it as signed out.
        lastUserIdRef.current = null
        setSession(null)
        setStatus('unauthenticated')
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return

      const nextUserId = nextSession?.user?.id ?? null
      if (lastUserIdRef.current !== null && lastUserIdRef.current !== nextUserId) {
        queryClient.clear()
      }
      lastUserIdRef.current = nextUserId

      // Never call back into supabase-js from this callback — it runs while the
      // client holds its internal lock and re-entrant calls can deadlock.
      setSession(nextSession)
      setStatus(nextSession ? 'authenticated' : 'unauthenticated')

      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoverySession(true)
      } else if (event === 'SIGNED_OUT') {
        setIsRecoverySession(false)
        queryClient.clear()
      }
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [queryClient])

  const signOut = useCallback(async () => {
    await getSupabaseClient().auth.signOut()
    lastUserIdRef.current = null
    setSession(null)
    setStatus('unauthenticated')
    setIsRecoverySession(false)
    queryClient.clear()
  }, [queryClient])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      isRecoverySession,
      signOut,
    }),
    [status, session, isRecoverySession, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
