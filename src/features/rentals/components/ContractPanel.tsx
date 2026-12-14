import { Download, FileSignature, PenLine, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  useToast,
} from '@/components/ui'
import { updateOrganization, uploadOrganizationAsset } from '@/features/workspace/api'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
  useWorkspace,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { downloadPdfBlob } from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalContract } from '@/types/database'

import { saveReusableCustomerSignature } from '../api'
import { contractFileName } from '../contract-pdf'
import {
  useIssueContract,
  useRentalContracts,
  useReusableContractSignatures,
  useSignContract,
} from '../queries'
import {
  resolveAndRenderContractPdf,
  storeContractPdf,
  storeContractSignatureAsset,
} from '../storage'
import { ContractStatusBadge } from './RentalBadges'
import { type SignatureAssetChoice, SignatureImageUploader } from './SignaturePad'

export interface ContractPanelProps {
  rentalId: string
  organizationId: string
  canIssue: boolean
  canIssueReason: string
  locale: string
  timeZone: string
}

/**
 * The contract, its versions, and the PDF.
 *
 * Issuing freezes everything legally relevant into a snapshot; the PDF is
 * rendered from that snapshot and from nothing else. Correcting a customer's
 * surname afterwards therefore changes the customer record and leaves the
 * signed agreement exactly as it was — which is the entire point of issuing a
 * document rather than displaying one.
 *
 * Amendments create a new version and supersede the previous one. Nothing is
 * ever edited in place.
 */
export function ContractPanel({
  rentalId,
  organizationId,
  canIssue,
  canIssueReason,
  locale,
  timeZone,
}: ContractPanelProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const organization = useOrganization()
  const hasPdfContracts = usePlanFeature('pdf_contracts')
  const contractsQuery = useRentalContracts(rentalId)
  const issueContract = useIssueContract(rentalId)
  const signContract = useSignContract()

  const [generating, setGenerating] = useState<string | null>(null)
  const [signing, setSigning] = useState<RentalContract | null>(null)

  const contracts = contractsQuery.data ?? []
  const current = contracts[0]

  /**
   * Renders the PDF, stores it privately and records its size and checksum.
   *
   * Storing rather than only downloading means the agency and the customer can
   * be shown the same file later, and the checksum makes "is this the document
   * we issued?" answerable.
   */
  const generate = async (contract: RentalContract, { download = true } = {}) => {
    setGenerating(contract.id)
    try {
      const blob = await resolveAndRenderContractPdf(contract, organization)

      if (!contract.pdf_path) {
        await storeContractPdf({
          organizationId,
          rentalId,
          contractId: contract.id,
          version: contract.version,
          bytes: blob,
        })
        await contractsQuery.refetch()
      }

      if (download) {
        downloadPdfBlob(blob, contractFileName(contract.snapshot))
      }
    } catch (error) {
      toast.error('Could not produce the contract', toErrorMessage(error))
    } finally {
      setGenerating(null)
    }
  }

  const issue = async (reason: string | null) => {
    try {
      const contract = await issueContract.mutateAsync(reason)
      toast.success(
        contract.version === 1 ? 'Contract issued' : `Version ${contract.version} issued`,
        'The document is frozen as it stands now.',
      )
      if (hasPdfContracts) {
        await generate(contract, { download: false })
      }
    } catch (error) {
      toast.error('Could not issue the contract', toErrorMessage(error))
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('workspace.extra.rentalsUi.contractTitle')}
        description={t('workspace.extra.rentalsUi.contractDesc')}
        actions={
          canIssue ? (
            <Button
              variant={current ? 'secondary' : 'primary'}
              size="sm"
              leadingIcon={current ? <RefreshCw /> : <FileSignature />}
              onClick={() => void issue(current ? 'Reissued after a change' : null)}
              isLoading={issueContract.isPending}
            >
              {current
                ? t('workspace.extra.rentalsUi.reissue')
                : t('workspace.extra.rentalsUi.issueContract')}
            </Button>
          ) : null
        }
      />

      <CardBody className="space-y-3">
        {!canIssue && !current ? (
          <EmptyState
            icon={FileSignature}
            title={t('workspace.extra.rentalsUi.noContractYet')}
            description={canIssueReason || 'Confirm the reservation to issue a contract.'}
          />
        ) : null}

        {current && current.snapshot.pricing.total_minor === 0 ? (
          <Alert tone="caution" title="This contract charges nothing">
            It was issued with no priced lines. Add the charges and reissue before the customer
            signs.
          </Alert>
        ) : null}

        {contracts.length > 0 ? (
          <ul className="divide-line divide-y">
            {contracts.map((contract) => (
              <li key={contract.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-ink flex flex-wrap items-center gap-2 text-[0.8125rem] font-medium">
                    <span className="identifier whitespace-nowrap">{contract.contract_number}</span>
                    <span className="text-ink-subtle">v{contract.version}</span>
                    <ContractStatusBadge status={contract.status} />
                  </p>
                  <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                    Issued {formatDateTime(new Date(contract.issued_at), { locale, timeZone })}
                    {contract.signed_at
                      ? ` · signed ${formatDateTime(new Date(contract.signed_at), { locale, timeZone })}`
                      : ''}
                    {contract.pdf_byte_size
                      ? ` · ${Math.round(contract.pdf_byte_size / 1024)} kB`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {contract.status !== 'superseded' && contract.status !== 'signed' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={<PenLine />}
                      onClick={() => setSigning(contract)}
                    >
                      {t('workspace.extra.rentalsUi.signBtn')}
                    </Button>
                  ) : null}
                  {hasPdfContracts ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Download />}
                      onClick={() => void generate(contract)}
                      isLoading={generating === contract.id}
                    >
                      PDF
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {!hasPdfContracts && contracts.length > 0 ? (
          <Alert tone="info">{t('workspace.extra.rentalOps.pdfNotInPlan')}</Alert>
        ) : null}
      </CardBody>

      {signing ? (
        <SignContractDialog
          contract={signing}
          onClose={() => setSigning(null)}
          organizationId={organizationId}
          rentalId={rentalId}
          onSign={async (input) => {
            await signContract.mutateAsync(input)
            toast.success(
              t('workspace.extra.rentalOps.contractSignedToast'),
              t('workspace.extra.rentalOps.contractSignedBody'),
            )
            setSigning(null)
          }}
          isPending={signContract.isPending}
        />
      ) : null}
    </Card>
  )
}

function SignContractDialog({
  contract,
  onClose,
  organizationId,
  rentalId,
  onSign,
  isPending,
}: {
  contract: RentalContract
  onClose: () => void
  organizationId: string
  rentalId: string
  onSign: (input: {
    contractId: string
    renterSignatureName: string
    renterSignaturePath: string | null
    agencySignatureName: string | null
    agencySignaturePath: string | null
    agencySealPath: string | null
  }) => Promise<void>
  isPending: boolean
}) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const organization = useOrganization()
  const { refresh } = useWorkspace()
  const canUpdateOrg = usePermission('organization.update')
  const reusableQuery = useReusableContractSignatures(contract.snapshot.renter.id)

  const [renterName, setRenterName] = useState(contract.snapshot.renter.display_name)
  const [agencyName, setAgencyName] = useState('')
  const [renterOverride, setRenterOverride] = useState<SignatureAssetChoice | null>(null)
  const [agencySigOverride, setAgencySigOverride] = useState<SignatureAssetChoice | null>(null)
  const [saveAgencySigAsDefault, setSaveAgencySigAsDefault] = useState(canUpdateOrg)
  const [agencySealOverride, setAgencySealOverride] = useState<SignatureAssetChoice | null>(null)
  const [saveAgencySealAsDefault, setSaveAgencySealAsDefault] = useState(canUpdateOrg)
  const [isSaving, setIsSaving] = useState(false)

  const savedRenterSig = reusableQuery.data?.renterSignaturePath ?? null
  const savedAgencySig =
    reusableQuery.data?.agencySignaturePath ?? organization.signature_path ?? null
  const savedAgencySeal = reusableQuery.data?.agencySealPath ?? organization.seal_path ?? null

  const renterChoice: SignatureAssetChoice =
    renterOverride ?? (savedRenterSig ? { mode: 'reuse', path: savedRenterSig } : { mode: 'none' })
  const agencySigChoice: SignatureAssetChoice =
    agencySigOverride ??
    (savedAgencySig ? { mode: 'reuse', path: savedAgencySig } : { mode: 'none' })
  const agencySealChoice: SignatureAssetChoice =
    agencySealOverride ??
    (savedAgencySeal ? { mode: 'reuse', path: savedAgencySeal } : { mode: 'none' })

  const submit = async () => {
    if (renterName.trim() === '') return

    setIsSaving(true)
    try {
      let renterSignaturePath: string | null = null
      if (renterChoice.mode === 'reuse') {
        renterSignaturePath = renterChoice.path
      } else if (renterChoice.mode === 'upload') {
        renterSignaturePath = await storeContractSignatureAsset(
          organizationId,
          rentalId,
          'renter-signature',
          renterChoice.file,
        )
        // Best-effort: save for customer reuse across future rentals even if desk role lacks customers.update.
        try {
          await saveReusableCustomerSignature(contract.snapshot.renter.id, renterSignaturePath)
        } catch {
          /* ignore permission limits */
        }
      }

      let agencySignaturePath: string | null = null
      let shouldRefreshOrg = false
      if (agencySigChoice.mode === 'reuse') {
        agencySignaturePath = agencySigChoice.path
      } else if (agencySigChoice.mode === 'upload') {
        if (canUpdateOrg && saveAgencySigAsDefault) {
          agencySignaturePath = await uploadOrganizationAsset(
            organizationId,
            'org-signature',
            agencySigChoice.file,
          )
          await updateOrganization(organizationId, { signature_path: agencySignaturePath })
          shouldRefreshOrg = true
        } else {
          agencySignaturePath = await storeContractSignatureAsset(
            organizationId,
            rentalId,
            'agency-signature',
            agencySigChoice.file,
          )
        }
      }

      let agencySealPath: string | null = null
      if (agencySealChoice.mode === 'reuse') {
        agencySealPath = agencySealChoice.path
      } else if (agencySealChoice.mode === 'upload') {
        if (canUpdateOrg && saveAgencySealAsDefault) {
          agencySealPath = await uploadOrganizationAsset(
            organizationId,
            'org-seal',
            agencySealChoice.file,
          )
          await updateOrganization(organizationId, { seal_path: agencySealPath })
          shouldRefreshOrg = true
        } else {
          agencySealPath = await storeContractSignatureAsset(
            organizationId,
            rentalId,
            'agency-seal',
            agencySealChoice.file,
          )
        }
      }

      if (shouldRefreshOrg) {
        await refresh()
      }

      await onSign({
        contractId: contract.id,
        renterSignatureName: renterName.trim(),
        renterSignaturePath,
        agencySignatureName: agencyName.trim() || null,
        agencySignaturePath,
        agencySealPath,
      })
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotSaveSignature'), toErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t('workspace.extra.rentalsUi.signDialogTitle')}
        description={`${contract.contract_number}, v${contract.version}.`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isPending || isSaving}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={isPending || isSaving}
              disabled={renterName.trim() === ''}
            >
              {t('workspace.extra.rentalsUi.recordSignature')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Alert tone="info" title={t('workspace.settingsGeneral.removeBgHintTitle')}>
            {t('workspace.settingsGeneral.removeBgHintBody')}
          </Alert>

          <Field
            label={t('workspace.extra.rentalsUi.signedBy')}
            required
            hint={t('workspace.extra.rentalOps.signedDialogHint')}
          >
            <Input
              value={renterName}
              onChange={(event) => setRenterName(event.target.value)}
              maxLength={160}
            />
          </Field>

          <SignatureImageUploader
            organizationId={organizationId}
            label={t('workspace.extra.rentalOps.renterSignatureOptional')}
            hint={t('workspace.extra.rentalOps.reuseOrUploadSignatureHint')}
            savedPath={savedRenterSig}
            value={renterChoice}
            onChange={setRenterOverride}
            reuseLabel={t('workspace.extra.rentalOps.reuseSavedSignature')}
            uploadNewLabel={t('workspace.extra.rentalOps.uploadNewSignature')}
            uploadLabel={t('workspace.settingsGeneral.uploadSignatureBtn')}
            replaceLabel={t('workspace.settingsGeneral.replaceSignatureBtn')}
            noneLabel={t('workspace.extra.rentalOps.noSignatureImage')}
            savedBadgeLabel={t('workspace.extra.rentalOps.savedSignatureBadge')}
            emptyText={t('workspace.extra.rentalOps.noRenterSignatureUploaded')}
          />

          <Field
            label={t('workspace.extra.rentalsUi.countersignedBy')}
            hint={t('workspace.extra.rentalOps.deskCountersignHint')}
          >
            <Input
              value={agencyName}
              onChange={(event) => setAgencyName(event.target.value)}
              maxLength={160}
            />
          </Field>

          <SignatureImageUploader
            organizationId={organizationId}
            label={t('workspace.settingsGeneral.agencySignatureLabel')}
            hint={t('workspace.extra.rentalOps.reuseOrUploadAgencySigHint')}
            savedPath={savedAgencySig}
            value={agencySigChoice}
            onChange={setAgencySigOverride}
            reuseLabel={t('workspace.extra.rentalOps.reuseSavedSignature')}
            uploadNewLabel={t('workspace.extra.rentalOps.uploadNewSignature')}
            uploadLabel={t('workspace.settingsGeneral.uploadSignatureBtn')}
            replaceLabel={t('workspace.settingsGeneral.replaceSignatureBtn')}
            noneLabel={t('workspace.extra.rentalOps.noSignatureImage')}
            savedBadgeLabel={t('workspace.extra.rentalOps.savedSignatureBadge')}
            saveAsDefault={saveAgencySigAsDefault}
            onSaveAsDefaultChange={canUpdateOrg ? setSaveAgencySigAsDefault : undefined}
            saveAsDefaultLabel={
              canUpdateOrg ? t('workspace.extra.rentalOps.saveAsAgencyDefault') : undefined
            }
            emptyText={t('workspace.settingsGeneral.noSignatureUploaded')}
          />

          <SignatureImageUploader
            organizationId={organizationId}
            label={t('workspace.settingsGeneral.agencySealLabel')}
            hint={t('workspace.extra.rentalOps.reuseOrUploadSealHint')}
            savedPath={savedAgencySeal}
            value={agencySealChoice}
            onChange={setAgencySealOverride}
            reuseLabel={t('workspace.extra.rentalOps.reuseSavedSeal')}
            uploadNewLabel={t('workspace.extra.rentalOps.uploadNewSeal')}
            uploadLabel={t('workspace.settingsGeneral.uploadSealBtn')}
            replaceLabel={t('workspace.settingsGeneral.replaceSealBtn')}
            noneLabel={t('workspace.extra.rentalOps.noSealImage')}
            savedBadgeLabel={t('workspace.extra.rentalOps.savedSealBadge')}
            saveAsDefault={saveAgencySealAsDefault}
            onSaveAsDefaultChange={canUpdateOrg ? setSaveAgencySealAsDefault : undefined}
            saveAsDefaultLabel={
              canUpdateOrg ? t('workspace.extra.rentalOps.saveSealAsAgencyDefault') : undefined
            }
            emptyText={t('workspace.settingsGeneral.noSealUploaded')}
          />

          <Alert tone="info" title={t('workspace.extra.rentalOps.whatSignatureRecordsTitle')}>
            {t('workspace.extra.rentalOps.whatSignatureRecordsBody')}
          </Alert>
        </div>
      </DialogContent>
    </Dialog>
  )
}
