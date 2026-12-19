import { Check, LayoutTemplate, Moon, RotateCcw, Smartphone, Sun } from 'lucide-react'

import { Button, Card, CardBody, CardHeader } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  THEME_STYLES,
  type ThemePreference,
  type ThemeStyleDefinition,
  type UiExperience,
  setThemePreference,
  setThemeStyle,
  setUiExperience,
  useThemePreference,
  useThemeStyle,
  useUiExperience,
} from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

const MODE_OPTIONS: readonly {
  id: ThemePreference
  label: string
  description: string
  icon: typeof Sun
}[] = [
  {
    id: 'light',
    label: 'Light',
    description: 'Bright daylight surfaces for daytime counter work.',
    icon: Sun,
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Low-glare evening surfaces tuned for dark-desk operations.',
    icon: Moon,
  },
]

const UI_EXPERIENCE_OPTIONS: readonly {
  id: UiExperience
  label: string
  badge?: string
  description: string
  icon: typeof LayoutTemplate
}[] = [
  {
    id: 'classic',
    label: 'Classic UI',
    badge: 'Default',
    description: 'The current Ztrack layout and navigation across mobile and desktop.',
    icon: LayoutTemplate,
  },
  {
    id: 'v2',
    label: 'Mobile v2 UI',
    badge: 'New',
    description:
      'Redesigned phone navigation, floating dock, streamlined hubs, and updated mobile views.',
    icon: Smartphone,
  },
]

const VIVID_TILE_SWATCHES = ['#16a34a', '#f97316', '#0ea5e9', '#6d4aff'] as const

/**
 * Workspace appearance settings: Light / Dark colour mode, four workspace themes,
 * and an opt-in Mobile UI layout toggle (`Classic` default vs `Mobile v2 UI`).
 */
export function AppearanceSection() {
  const { t } = useAppTranslation()
  const mode = useThemePreference()
  const activeStyle = useThemeStyle()
  const activeUi = useUiExperience()
  const isCustomised = mode !== 'light' || activeStyle !== 'default' || activeUi !== 'classic'

  const resetDefaults = () => {
    setThemeStyle('default', { syncRecommendedMode: true })
    setUiExperience('classic')
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={t('workspace.extra.peopleAndSettingsUi.themeTitle')}
          description={t('workspace.extra.peopleAndSettingsUi.themeDesc')}
          actions={
            isCustomised ? (
              <Button
                variant="ghost"
                size="sm"
                leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                onClick={resetDefaults}
              >
                {t('workspace.extra.peopleAndSettingsUi.resetToDefault')}
              </Button>
            ) : null
          }
        />
        <CardBody>
          <div
            role="radiogroup"
            aria-label={t('workspace.extra.peopleAndSettingsUi.themeTitle')}
            className="grid gap-4 sm:grid-cols-2"
          >
            {THEME_STYLES.map((theme) => (
              <ThemeStyleCard
                key={theme.id}
                theme={theme}
                mode={mode}
                isSelected={activeStyle === theme.id}
                onSelect={() => setThemeStyle(theme.id, { syncRecommendedMode: true })}
              />
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.peopleAndSettingsUi.colourMode')}
          description="Override Light or Dark mode for the active theme. Syncs with the quick toggle in your sidebar and header."
        />
        <CardBody>
          <div
            role="radiogroup"
            aria-label={t('workspace.extra.peopleAndSettingsUi.colourMode')}
            className="grid gap-3 sm:grid-cols-2"
          >
            {MODE_OPTIONS.map((option) => {
              const isSelected = mode === option.id
              const Icon = option.icon
              const label = option.id === 'light' ? t('common.themeLight') : t('common.themeDark')
              const description =
                option.id === 'light'
                  ? t('workspace.extra.peopleAndSettingsUi.lightDesc')
                  : t('workspace.extra.peopleAndSettingsUi.darkDesc')
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={label}
                  onClick={() => setThemePreference(option.id)}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-3.5 text-start transition-all outline-none',
                    'focus-visible:ring-brand-500 focus-visible:ring-2',
                    isSelected
                      ? 'border-brand-600 bg-brand-50/40 ring-brand-500/20 ring-2'
                      : 'border-line bg-surface hover:bg-surface-muted',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border',
                      isSelected
                        ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                        : 'border-line bg-surface-inset text-ink-muted',
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-ink text-[0.875rem] font-semibold">{label}</span>
                      {isSelected ? (
                        <Check className="text-brand-700 size-4 shrink-0" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className="text-ink-muted mt-0.5 block text-[0.75rem] leading-4">
                      {description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Mobile interface"
          description="Choose between the classic mobile layout or the new opt-in Mobile v2 design. Desktop layout stays unchanged."
        />
        <CardBody>
          <div
            role="radiogroup"
            aria-label="Mobile interface"
            className="grid gap-3 sm:grid-cols-2"
          >
            {UI_EXPERIENCE_OPTIONS.map((option) => {
              const isSelected = activeUi === option.id
              const Icon = option.icon
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={option.label}
                  onClick={() => setUiExperience(option.id)}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-3.5 text-start transition-all outline-none',
                    'focus-visible:ring-brand-500 focus-visible:ring-2',
                    isSelected
                      ? 'border-brand-600 bg-brand-50/40 ring-brand-500/20 ring-2'
                      : 'border-line bg-surface hover:bg-surface-muted',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border',
                      isSelected
                        ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                        : 'border-line bg-surface-inset text-ink-muted',
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-ink text-[0.875rem] font-semibold">
                          {option.label}
                        </span>
                        {option.badge ? (
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase',
                              isSelected
                                ? 'bg-brand-600 text-ink-on-brand'
                                : 'bg-surface-inset text-ink-subtle',
                            )}
                          >
                            {option.badge}
                          </span>
                        ) : null}
                      </span>
                      {isSelected ? (
                        <Check className="text-brand-700 size-4 shrink-0" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className="text-ink-muted mt-0.5 block text-[0.75rem] leading-4">
                      {option.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </CardBody>
      </Card>
    </div>
  )
}

interface ThemeStyleCardProps {
  theme: ThemeStyleDefinition
  mode: ThemePreference
  isSelected: boolean
  onSelect: () => void
}

function ThemeStyleCard({ theme, mode, isSelected, onSelect }: ThemeStyleCardProps) {
  const previewMode = isSelected ? mode : theme.recommendedMode
  const palette = theme.swatches[previewMode]
  const isVolt = theme.id === 'volt'
  const isVivid = theme.id === 'vivid'
  const isMono = theme.id === 'mono'

  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      aria-label={theme.name}
      onClick={onSelect}
      className={cn(
        'group flex flex-col overflow-hidden rounded-lg border text-start transition-all outline-none',
        'focus-visible:ring-brand-500 focus-visible:ring-2',
        isSelected
          ? 'border-brand-600 bg-surface ring-brand-500/20 shadow-raised ring-2'
          : 'border-line bg-surface hover:border-line-strong hover:bg-surface-muted/60',
      )}
    >
      {/* Live miniature UI preview showcasing sidebar icon style, KPI cards & chart palette */}
      <div
        aria-hidden="true"
        className="w-full border-b p-3"
        style={{
          backgroundColor: palette.canvas,
          borderColor: palette.line,
        }}
      >
        <div
          className="flex h-28 overflow-hidden border"
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.line,
            borderRadius: `${theme.cardRadiusPx}px`,
          }}
        >
          {/* Mini sidebar showcasing theme's exact icon treatment */}
          <div
            className="flex w-16 shrink-0 flex-col gap-1.5 border-e p-2"
            style={{
              backgroundColor: palette.sidebar,
              borderColor: palette.line,
            }}
          >
            {/* Active row */}
            <div
              className="flex items-center gap-1.5 border px-1.5 py-1"
              style={{
                backgroundColor: isVolt || isMono ? palette.line : palette.accent,
                borderColor: isMono ? palette.line : 'transparent',
                borderRadius: `${Math.max(4, theme.controlRadiusPx - 3)}px`,
              }}
            >
              <span
                className="size-2.5 shrink-0"
                style={{
                  backgroundColor: isVolt
                    ? palette.accent
                    : isMono
                      ? palette.ink
                      : palette.accentInk,
                  borderRadius: isVolt ? '999px' : isVivid ? '3px' : '2px',
                }}
              />
              <span
                className="h-1.5 flex-1"
                style={{
                  backgroundColor: isVolt || isMono ? palette.ink : palette.accentInk,
                  borderRadius: '999px',
                  opacity: 0.9,
                }}
              />
            </div>

            {/* Secondary rows with theme-specific mini icon style */}
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex items-center gap-1.5 px-1.5 py-0.5">
                <span
                  className="size-2.5 shrink-0"
                  style={{
                    backgroundColor: isVivid
                      ? VIVID_TILE_SWATCHES[index]
                      : isVolt
                        ? palette.line
                        : palette.inkMuted,
                    borderRadius: isVolt ? '999px' : isVivid ? '3px' : '2px',
                    opacity: isVivid ? 1 : isMono ? 0.65 : 0.75,
                  }}
                />
                <span
                  className="h-1.5 flex-1"
                  style={{
                    backgroundColor: palette.inkMuted,
                    borderRadius: '999px',
                    opacity: 0.45,
                  }}
                />
              </div>
            ))}
          </div>

          {/* Mini content area: KPI row + bar trend */}
          <div
            className="flex flex-1 flex-col gap-2 p-2.5"
            style={{ backgroundColor: palette.canvas }}
          >
            <div className="grid grid-cols-2 gap-1.5">
              {/* Tile 1 (Volt highlights hero card!) */}
              <div
                className="flex flex-col justify-between border p-1.5"
                style={{
                  backgroundColor: isVolt ? palette.accent : palette.surface,
                  borderColor: isVolt ? palette.accent : palette.line,
                  borderRadius: `${Math.max(5, theme.controlRadiusPx - 1)}px`,
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="h-1.5 w-8"
                    style={{
                      backgroundColor: isVolt ? palette.accentInk : palette.inkMuted,
                      borderRadius: '999px',
                      opacity: isVolt ? 0.7 : 0.6,
                    }}
                  />
                  {isVivid || isMono || isVolt ? (
                    <span
                      className="size-2.5 shrink-0"
                      style={{
                        backgroundColor: isVivid
                          ? VIVID_TILE_SWATCHES[0]
                          : isVolt
                            ? `${palette.accentInk}22`
                            : palette.secondaryAccent,
                        borderRadius: isVivid ? '3px' : '999px',
                      }}
                    />
                  ) : null}
                </div>
                <span
                  className="mt-1.5 block h-2.5 w-11"
                  style={{
                    backgroundColor: isVolt ? palette.accentInk : palette.ink,
                    borderRadius: '999px',
                    opacity: 0.9,
                  }}
                />
              </div>

              {/* Tile 2 */}
              <div
                className="flex flex-col justify-between border p-1.5"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.line,
                  borderRadius: `${Math.max(5, theme.controlRadiusPx - 1)}px`,
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="h-1.5 w-7"
                    style={{
                      backgroundColor: palette.inkMuted,
                      borderRadius: '999px',
                      opacity: 0.6,
                    }}
                  />
                  {isVivid || isMono || isVolt ? (
                    <span
                      className="size-2.5 shrink-0"
                      style={{
                        backgroundColor: isVivid
                          ? VIVID_TILE_SWATCHES[1]
                          : isVolt
                            ? palette.line
                            : palette.inkMuted,
                        borderRadius: isVivid ? '3px' : '999px',
                        opacity: isMono ? 0.55 : 1,
                      }}
                    />
                  ) : null}
                </div>
                <span
                  className="mt-1.5 block h-2.5 w-9"
                  style={{
                    backgroundColor: palette.ink,
                    borderRadius: '999px',
                    opacity: 0.85,
                  }}
                />
              </div>
            </div>

            {/* Mini chart bars reflecting revenue + expenses chart series */}
            <div
              className="flex flex-1 items-end gap-1.5 border px-2 py-1.5"
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.line,
                borderRadius: `${Math.max(5, theme.controlRadiusPx - 1)}px`,
              }}
            >
              {[
                { h1: '60%', h2: '35%' },
                { h1: '85%', h2: '45%' },
                { h1: '70%', h2: '40%' },
                { h1: '95%', h2: '50%' },
              ].map((pair, index) => (
                <div key={index} className="flex h-full flex-1 items-end gap-0.5">
                  <span
                    className="flex-1 rounded-t-xs"
                    style={{
                      height: pair.h1,
                      backgroundColor:
                        isVivid || isVolt || isMono ? palette.accent : palette.secondaryAccent,
                    }}
                  />
                  <span
                    className="flex-1 rounded-t-xs"
                    style={{
                      height: pair.h2,
                      backgroundColor: isMono
                        ? palette.inkMuted
                        : isVivid || isVolt
                          ? palette.secondaryAccent
                          : palette.accent,
                      opacity: isMono ? 0.5 : 0.85,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Label & swatches */}
      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-ink text-[0.875rem] font-semibold">{theme.name}</span>
              <span className="border-line bg-surface-inset text-ink-muted rounded-full border px-2 py-0.5 text-xs font-medium">
                {theme.tag}
              </span>
            </div>
            {isSelected ? (
              <span className="bg-brand-600 text-ink-on-brand flex size-5 shrink-0 items-center justify-center rounded-full">
                <Check className="size-3" aria-hidden="true" />
              </span>
            ) : (
              <span
                className="border-line-strong size-5 shrink-0 rounded-full border"
                aria-hidden="true"
              />
            )}
          </div>
          <p className="text-ink-muted mt-1 text-[0.75rem] leading-4.5">{theme.description}</p>
        </div>

        <div className="flex items-center gap-1.5" aria-hidden="true">
          {[palette.canvas, palette.surface, palette.accent, palette.secondaryAccent].map(
            (hex, index) => (
              <span
                key={`${theme.id}-${index}`}
                className="border-line-strong/60 size-3.5 rounded-full border"
                style={{ backgroundColor: hex }}
              />
            ),
          )}
        </div>
      </div>
    </button>
  )
}
