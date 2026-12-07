import { useCallback, useEffect, useState } from 'react'

/** Tracks a per-second cooldown timer for email resend actions. */
export function useResendCooldown(defaultSeconds = 60) {
  const [secondsRemaining, setSecondsRemaining] = useState(0)

  useEffect(() => {
    if (secondsRemaining <= 0) return
    const timer = window.setTimeout(() => {
      setSecondsRemaining((current) => Math.max(0, current - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [secondsRemaining])

  const startCooldown = useCallback(
    (seconds = defaultSeconds) => {
      setSecondsRemaining(Math.max(0, Math.floor(seconds)))
    },
    [defaultSeconds],
  )

  const resetCooldown = useCallback(() => {
    setSecondsRemaining(0)
  }, [])

  return {
    secondsRemaining,
    isCoolingDown: secondsRemaining > 0,
    startCooldown,
    resetCooldown,
  }
}
