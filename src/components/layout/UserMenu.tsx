import { Download, LogOut, Moon, Settings, Sun, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { useAuth } from '@/features/auth/auth-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { promptPwaInstall, usePwaStatus } from '@/lib/pwa/pwa'
import { type ThemePreference, setThemePreference, useThemePreference } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'
import { initialsFrom } from '@/lib/utils/monogram'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'

export function UserMenu({ isCollapsed = false }: { isCollapsed?: boolean }) {
  const { t } = useAppTranslation()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const { canInstall, isStandalone } = usePwaStatus()
  const themePreference = useThemePreference()
  const nextTheme: ThemePreference = themePreference === 'dark' ? 'light' : 'dark'

  if (!user) return null

  const metadata = user.user_metadata as { full_name?: unknown } | undefined
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name.trim() : ''
  const displayName = fullName || user.email || t('common.yourAccount')
  const initials = initialsFrom(fullName || user.email || '?')
  const nextThemeLabel = nextTheme === 'dark' ? t('common.themeDark') : t('common.themeLight')

  const handleSignOut = () => {
    void signOut().then(() => {
      void navigate(paths.signIn, { replace: true })
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'hover:bg-surface-inset flex w-full items-center gap-2.5 rounded-md p-1.5 text-start transition-colors',
          isCollapsed && 'justify-center',
        )}
        aria-label={t('common.accountMenu')}
      >
        <span
          aria-hidden="true"
          className="bg-surface border-line text-ink-muted flex size-7 shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-semibold"
        >
          {initials}
        </span>
        {!isCollapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.8125rem] font-medium">{displayName}</span>
            {fullName && user.email ? (
              <span className="text-ink-subtle block truncate text-xs">{user.email}</span>
            ) : null}
          </span>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="top" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-[0.8125rem] font-medium">{displayName}</span>
          {user.email ? (
            <span className="text-ink-subtle block truncate text-[0.75rem]">{user.email}</span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate(paths.settings)}>
          <UserRound aria-hidden="true" />
          {t('common.yourProfile')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void navigate(paths.settings)}>
          <Settings aria-hidden="true" />
          {t('common.agencySettings')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setThemePreference(nextTheme)}>
          {themePreference === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {t('common.switchToTheme', { theme: nextThemeLabel })}
        </DropdownMenuItem>
        {canInstall && !isStandalone ? (
          <DropdownMenuItem onSelect={() => void promptPwaInstall()}>
            <Download aria-hidden="true" />
            {t('common.installApp')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="critical" onSelect={handleSignOut}>
          <LogOut aria-hidden="true" />
          {t('common.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
