import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImageUp, Stamp, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Alert, Button, useToast } from '@/components/ui'
import {
  LOGO_ACCEPTED_TYPES,
  removeOrganizationLogo,
  updateOrganization,
  uploadOrganizationAsset,
} from '@/features/workspace/api'
import { useOrganizationLogo } from '@/features/workspace/useOrganizationLogo'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Organization } from '@/types/database'

export interface SignatureSealUploaderProps {
  readonly organization: Organization
  readonly canEdit: boolean
}

interface BrandingAssetSlotProps {
  readonly organization: Organization
  readonly canEdit: boolean
  readonly kind: 'org-signature' | 'org-seal'
  readonly column: 'signature_path' | 'seal_path'
  readonly path: string | null
  readonly title: string
  readonly description: string
  readonly uploadLabel: string
  readonly replaceLabel: string
  readonly removeLabel: string
  readonly emptyLabel: string
  readonly updatedToast: string
  readonly removedToast: string
}

function BrandingAssetSlot({
  organization,
  canEdit,
  kind,
  column,
  path,
  title,
  description,
  uploadLabel,
  replaceLabel,
  removeLabel,
  emptyLabel,
  updatedToast,
  removedToast,
}: BrandingAssetSlotProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const { refresh } = useWorkspace()
  const toast = useToast()
  const [error, setError] = useState<string | null>(null)

  const { data: signedUrl } = useOrganizationLogo(organization.id, path)

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const nextPath = await uploadOrganizationAsset(organization.id, kind, file)
      await updateOrganization(organization.id, { [column]: nextPath })
      if (path) {
        try {
          await removeOrganizationLogo(path)
        } catch {
          /* ignore cleanup failure */
        }
      }
    },
    onSuccess: async () => {
      setError(null)
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['organization', organization.id] })
      toast.success(updatedToast)
    },
    onError: (cause: unknown) => {
      setError(toErrorMessage(cause))
    },
  })

  const removeMutation = useMutation({
    mutationFn: async () => {
      await updateOrganization(organization.id, { [column]: null })
      if (path) {
        try {
          await removeOrganizationLogo(path)
        } catch {
          /* ignore cleanup failure */
        }
      }
    },
    onSuccess: async () => {
      setError(null)
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['organization', organization.id] })
      toast.success(removedToast)
    },
    onError: (cause: unknown) => {
      setError(toErrorMessage(cause))
    },
  })

  const isBusy = uploadMutation.isPending || removeMutation.isPending

  return (
    <div className="border-line bg-surface-muted flex flex-col justify-between gap-4 rounded-lg border p-4">
      <div className="space-y-3">
        <div>
          <p className="text-ink text-[0.875rem] font-medium">{title}</p>
          <p className="text-ink-muted mt-0.5 text-[0.75rem] leading-4">{description}</p>
        </div>

        <div className="border-line flex h-28 items-center justify-center rounded-md border bg-white p-3">
          {signedUrl ? (
            <img src={signedUrl} alt={title} className="max-h-22 max-w-full object-contain" />
          ) : (
            <div className="text-ink-subtle flex flex-col items-center gap-1 text-center">
              <Stamp className="size-6 opacity-45" aria-hidden="true" />
              <span className="text-[0.75rem]">{emptyLabel}</span>
            </div>
          )}
        </div>

        {error ? <p className="text-critical-600 text-[0.75rem] font-medium">{error}</p> : null}
      </div>

      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={LOGO_ACCEPTED_TYPES.join(',')}
            className="sr-only"
            aria-label={title}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) uploadMutation.mutate(file)
              event.target.value = ''
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            leadingIcon={<ImageUp />}
            isLoading={uploadMutation.isPending}
            onClick={() => inputRef.current?.click()}
            disabled={isBusy}
          >
            {path ? replaceLabel : uploadLabel}
          </Button>
          {path ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              leadingIcon={<Trash2 />}
              isLoading={removeMutation.isPending}
              onClick={() => removeMutation.mutate()}
              disabled={isBusy}
            >
              {removeLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Agency-wide reusable signature and company seal/stamp uploaders in Settings → Branding.
 */
export function SignatureSealUploader({ organization, canEdit }: SignatureSealUploaderProps) {
  const { t } = useAppTranslation()

  return (
    <div className="space-y-4">
      <Alert tone="info" title={t('workspace.settingsGeneral.removeBgHintTitle')}>
        {t('workspace.settingsGeneral.removeBgHintBody')}
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2">
        <BrandingAssetSlot
          organization={organization}
          canEdit={canEdit}
          kind="org-signature"
          column="signature_path"
          path={organization.signature_path ?? null}
          title={t('workspace.settingsGeneral.agencySignatureLabel')}
          description={t('workspace.settingsGeneral.agencySignatureDesc')}
          uploadLabel={t('workspace.settingsGeneral.uploadSignatureBtn')}
          replaceLabel={t('workspace.settingsGeneral.replaceSignatureBtn')}
          removeLabel={t('workspace.extra.workspaceOpsDeep.removeBtn')}
          emptyLabel={t('workspace.settingsGeneral.noSignatureUploaded')}
          updatedToast={t('workspace.settingsGeneral.agencySignatureUpdated')}
          removedToast={t('workspace.settingsGeneral.agencySignatureRemoved')}
        />

        <BrandingAssetSlot
          organization={organization}
          canEdit={canEdit}
          kind="org-seal"
          column="seal_path"
          path={organization.seal_path ?? null}
          title={t('workspace.settingsGeneral.agencySealLabel')}
          description={t('workspace.settingsGeneral.agencySealDesc')}
          uploadLabel={t('workspace.settingsGeneral.uploadSealBtn')}
          replaceLabel={t('workspace.settingsGeneral.replaceSealBtn')}
          removeLabel={t('workspace.extra.workspaceOpsDeep.removeBtn')}
          emptyLabel={t('workspace.settingsGeneral.noSealUploaded')}
          updatedToast={t('workspace.settingsGeneral.agencySealUpdated')}
          removedToast={t('workspace.settingsGeneral.agencySealRemoved')}
        />
      </div>
    </div>
  )
}
