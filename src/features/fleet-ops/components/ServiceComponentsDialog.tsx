import { Plus, Trash2, Wrench } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  useToast,
} from '@/components/ui'
import {
  MAINTENANCE_SERVICE_TYPE_LABELS,
  MAINTENANCE_SERVICE_TYPE_OPTIONS,
} from '@/features/fleet-ops/domain'
import {
  useCreateServiceComponent,
  useDeleteServiceComponent,
  useServiceComponents,
} from '@/features/fleet-ops/queries'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { MaintenanceServiceComponent, MaintenanceServiceType } from '@/types/database'

export interface ServiceComponentsDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly canCreate?: boolean
  readonly canDelete?: boolean
  readonly onCreated?: (component: MaintenanceServiceComponent) => void
}

export function ServiceComponentsDialog({
  open,
  onOpenChange,
  canCreate = true,
  canDelete = true,
  onCreated,
}: ServiceComponentsDialogProps) {
  const { t, locale } = useAppTranslation()
  const distanceUnit = useDistanceUnit()
  const toast = useToast()

  const componentsQuery = useServiceComponents()
  const createComponent = useCreateServiceComponent()
  const deleteComponent = useDeleteServiceComponent()

  const [name, setName] = useState('')
  const [baseServiceType, setBaseServiceType] = useState<MaintenanceServiceType>('preventive')
  const [intervalKm, setIntervalKm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const components = componentsQuery.data ?? []

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const cleanedName = name.trim()
    if (!cleanedName) {
      setError(t('workspace.extra.opsFinancingDeep.enterComponentNameError'))
      return
    }

    let parsedInterval: number | null = null
    if (intervalKm.trim()) {
      const value = Number(intervalKm.trim())
      if (!Number.isInteger(value) || value <= 0) {
        setError(t('workspace.extra.opsFinancingDeep.componentIntervalPositiveError'))
        return
      }
      parsedInterval = value
    }

    try {
      const created = await createComponent.mutateAsync({
        name: cleanedName,
        baseServiceType,
        intervalKm: parsedInterval,
      })
      toast.success(t('workspace.extra.opsFinancingDeep.componentSavedToast'), created.name)
      setName('')
      setIntervalKm('')
      onCreated?.(created)
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  const handleDelete = async (component: MaintenanceServiceComponent) => {
    try {
      await deleteComponent.mutateAsync(component.id)
      toast.success(t('workspace.extra.opsFinancingDeep.componentDeletedToast'), component.name)
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotDeleteJobToast'),
        toErrorMessage(cause),
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.opsFinancingDeep.serviceComponentsTitle')}
        description={t('workspace.extra.opsFinancingDeep.serviceComponentsDesc')}
        size="md"
        footer={
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        }
      >
        <div className="space-y-5">
          {canCreate ? (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="border-line bg-surface-muted space-y-3 rounded-lg border p-3.5"
            >
              {error ? <Alert tone="critical">{error}</Alert> : null}

              <Field label={t('workspace.extra.opsFinancingDeep.componentNameLabel')} required>
                <Input
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('workspace.extra.opsFinancingDeep.componentNamePlaceholder')}
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('workspace.extra.opsFinancingDeep.componentCategoryLabel')}>
                  <Select
                    value={baseServiceType}
                    onChange={(e) => setBaseServiceType(e.target.value as MaintenanceServiceType)}
                    options={MAINTENANCE_SERVICE_TYPE_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.opsFinancingDeep.componentIntervalLabel', {
                    unit: distanceUnit.toUpperCase(),
                  })}
                  hint={t('workspace.extra.opsFinancingDeep.componentIntervalHint')}
                >
                  <Input
                    type="number"
                    min={1}
                    suffix={distanceUnit}
                    value={intervalKm}
                    onChange={(e) => setIntervalKm(e.target.value)}
                    placeholder="10000"
                  />
                </Field>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  leadingIcon={<Plus />}
                  isLoading={createComponent.isPending}
                >
                  {t('workspace.extra.opsFinancingDeep.addComponentBtn')}
                </Button>
              </div>
            </form>
          ) : null}

          {components.length === 0 ? (
            <div className="border-line text-ink-subtle flex items-center gap-2.5 rounded-lg border border-dashed px-4 py-5 text-xs">
              <Wrench className="size-4 shrink-0" aria-hidden="true" />
              <span>{t('workspace.extra.opsFinancingDeep.noCustomComponentsYet')}</span>
            </div>
          ) : (
            <ul className="border-line divide-line divide-y rounded-lg border">
              {components.map((component) => (
                <li
                  key={component.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-ink truncate text-sm font-medium">{component.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge tone="neutral">
                        {MAINTENANCE_SERVICE_TYPE_LABELS[component.base_service_type]}
                      </Badge>
                      {component.interval_km ? (
                        <span className="text-ink-subtle">
                          {t('workspace.extra.opsFinancingDeep.componentEverySummary', {
                            value: component.interval_km.toLocaleString(locale),
                            unit: distanceUnit,
                          })}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {canDelete ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('workspace.extra.opsFinancingDeep.deleteBtn')} ${component.name}`}
                      disabled={deleteComponent.isPending}
                      onClick={() => void handleDelete(component)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
