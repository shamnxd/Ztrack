import {
  Download,
  FileSignature,
  PenLine,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'

import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  useToast,
} from '@/components/ui'
import { useOrganization, usePlanFeature } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { downloadPdfBlob } from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalContract, RentalStatus } from '@/types/database'

import { deriveAgreementStatus, saveReusableCustomerSignature } from '../api'
import { contractFileName } from '../contract-pdf'
import {
  useDeleteRentalContract,
  useIssueContract,
  useRentalContracts,
  useSignContract,
} from '../queries'
import {
  resolveAndRenderContractPdf,
  storeContractPdf,
  storeContractSignatureAsset,
} from '../storage'
import { ContractStatusBadge } from './RentalBadges'
import { ShareSigningLinkDialog } from './ShareSigningLinkDialog'
import { RenterSignaturePad } from './SignaturePad'

export interface ContractPanelProps {
  rentalId: string
  organizationId: string
  canIssue: boolean
  canIssueReason: string
  locale: string
  timeZone: string
  rentalStatus?: RentalStatus
  canDelete?: boolean
  onReopen?: () => void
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
  rentalStatus = 'active',
  canDelete = false,
  onReopen,
}: ContractPanelProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const organization = useOrganization()
  const hasPdfContracts = usePlanFeature('pdf_contracts')
  const hasVersionedContracts = usePlanFeature('versioned_contracts')
  const contractsQuery = useRentalContracts(rentalId)
  const issueContract = useIssueContract(rentalId)
  const signContract = useSignContract()
  const deleteContract = useDeleteRentalContract()

  const [generating, setGenerating] = useState<string | null>(null)
  const [signing, setSigning] = useState<RentalContract | null>(null)
  const [sharing, setSharing] = useState<RentalContract | null>(null)
  const [deleting, setDeleting] = useState<RentalContract | null>(null)

  const allContracts = contractsQuery.data ?? []
  const contracts = hasVersionedContracts
    ? allContracts
    : allContracts.filter((contract) => contract.status !== 'superseded')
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

  const confirmDelete = async () => {
    if (!deleting) return
    const targetNumber = deleting.contract_number
    try {
      await deleteContract.mutateAsync(deleting.id)
      toast.success(
        t('workspace.extra.rentalOps.agreementDeletedToast'),
        t('workspace.extra.rentalOps.agreementDeletedDesc', { number: targetNumber }),
      )
      setDeleting(null)
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotDeleteAgreement'), toErrorMessage(error))
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('workspace.extra.rentalsUi.contractTitle')}
        description={
          hasVersionedContracts
            ? t('workspace.extra.rentalsUi.contractDesc')
            : t('workspace.extra.rentalOps.liveAgreementDesc')
        }
        actions={
          hasVersionedContracts ? (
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
          ) : rentalStatus === 'completed' && onReopen ? (
            <Button variant="secondary" size="sm" leadingIcon={<RotateCcw />} onClick={onReopen}>
              {t('workspace.extra.rentalOps.reopenAgreementBtn')}
            </Button>
          ) : null
        }
      />

      <CardBody className="space-y-3">
        {!current && (!hasVersionedContracts || !canIssue) ? (
          <EmptyState
            icon={FileSignature}
            title={
              hasVersionedContracts
                ? t('workspace.extra.rentalsUi.noContractYet')
                : t('workspace.extra.rentalOps.noLiveAgreementYet')
            }
            description={
              hasVersionedContracts
                ? canIssueReason || 'Confirm the reservation to issue a contract.'
                : t('workspace.extra.rentalOps.noLiveAgreementHint')
            }
          />
        ) : null}

        {hasVersionedContracts && current && current.snapshot.pricing.total_minor === 0 ? (
          <Alert tone="caution" title="This contract charges nothing">
            It was issued with no priced lines. Add the charges and reissue before the customer
            signs.
          </Alert>
        ) : null}

        {contracts.length > 0 ? (
          <ul className="divide-line divide-y">
            {contracts.map((contract) => {
              const liveStatus = deriveAgreementStatus(contract.status, rentalStatus)
              const liveBadge =
                liveStatus === 'closed'
                  ? { label: t('workspace.ui.statusClosed'), tone: 'positive' as const }
                  : liveStatus === 'cancelled'
                    ? { label: t('workspace.ui.statusCancelled'), tone: 'critical' as const }
                    : { label: t('workspace.ui.statusOpen'), tone: 'info' as const }
              const canSignOrShare =
                contract.status !== 'superseded' &&
                contract.status !== 'signed' &&
                contract.status !== 'voided' &&
                rentalStatus !== 'cancelled'

              return (
                <li key={contract.id} className="flex flex-col gap-2.5 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-ink flex items-center gap-1.5 text-[0.8125rem] font-medium">
                        <span className="identifier whitespace-nowrap">
                          {contract.contract_number}
                        </span>
                        {hasVersionedContracts ? (
                          <span className="text-ink-subtle">v{contract.version}</span>
                        ) : null}
                      </p>
                      {hasVersionedContracts ? (
                        <ContractStatusBadge status={contract.status} />
                      ) : (
                        <Badge tone={liveBadge.tone}>{liveBadge.label}</Badge>
                      )}
                    </div>
                    <p className="text-ink-subtle text-[0.75rem] leading-snug">
                      {hasVersionedContracts ? 'Issued ' : 'Created '}
                      {formatDateTime(new Date(contract.issued_at), { locale, timeZone })}
                      {contract.signed_at
                        ? ` · signed ${formatDateTime(new Date(contract.signed_at), { locale, timeZone })}`
                        : ''}
                      {contract.pdf_byte_size
                        ? ` · ${Math.round(contract.pdf_byte_size / 1024)} kB`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canSignOrShare ? (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="flex-1 justify-center whitespace-nowrap"
                          leadingIcon={<PenLine />}
                          onClick={() => setSigning(contract)}
                        >
                          {t('workspace.extra.rentalsUi.signBtn')}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="flex-1 justify-center whitespace-nowrap"
                          leadingIcon={<Share2 />}
                          onClick={() => setSharing(contract)}
                        >
                          {t('workspace.extra.rentalOps.sendLinkBtn')}
                        </Button>
                      </>
                    ) : null}
                    {hasPdfContracts ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className={
                          canSignOrShare
                            ? 'whitespace-nowrap'
                            : 'w-full justify-center whitespace-nowrap sm:w-auto'
                        }
                        leadingIcon={<Download />}
                        onClick={() => void generate(contract)}
                        isLoading={generating === contract.id}
                      >
                        PDF
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-critical-600 whitespace-nowrap"
                        leadingIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                        onClick={() => setDeleting(contract)}
                      >
                        {t('workspace.extra.rentalOps.deleteAgreementBtn')}
                      </Button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : null}

        {!hasPdfContracts && contracts.length > 0 ? (
          <Alert tone="info">{t('workspace.extra.rentalOps.pdfNotInPlan')}</Alert>
        ) : null}
      </CardBody>

      {signing ? (
        <SignContractDialog
          contract={signing}
          organizationId={organizationId}
          rentalId={rentalId}
          onClose={() => setSigning(null)}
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

      {sharing ? (
        <ShareSigningLinkDialog
          contract={sharing}
          locale={locale}
          timeZone={timeZone}
          onClose={() => setSharing(null)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title={t('workspace.extra.rentalOps.deleteAgreementTitle', {
          number: deleting?.contract_number ?? '',
        })}
        description={t('workspace.extra.rentalOps.deleteAgreementDesc')}
        confirmLabel={t('workspace.extra.rentalOps.deleteAgreementBtn')}
        tone="danger"
        isPending={deleteContract.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </Card>
  )
}

function SignContractDialog({
  contract,
  organizationId,
  rentalId,
  onClose,
  onSign,
  isPending,
}: {
  contract: RentalContract
  organizationId: string
  rentalId: string
  onClose: () => void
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

  const [renterName, setRenterName] = useState(contract.snapshot.renter.display_name)
  const [agencyName, setAgencyName] = useState('')
  const [drawnSignature, setDrawnSignature] = useState<Blob | null>(null)
  const [isUploading, setIsUploading] = useState(false)

  const submit = async () => {
    if (renterName.trim() === '') return

    setIsUploading(true)
    try {
      let renterSignaturePath: string | null = null
      if (drawnSignature) {
        renterSignaturePath = await storeContractSignatureAsset(
          organizationId,
          rentalId,
          'renter-signature',
          drawnSignature,
        )
        try {
          await saveReusableCustomerSignature(contract.snapshot.renter.id, renterSignaturePath)
        } catch {
          /* ignore permission limits for customer profile updates */
        }
      }

      await onSign({
        contractId: contract.id,
        renterSignatureName: renterName.trim(),
        renterSignaturePath,
        agencySignatureName: agencyName.trim() || null,
        agencySignaturePath: null,
        agencySealPath: null,
      })
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotSaveSignature'), toErrorMessage(error))
    } finally {
      setIsUploading(false)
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
            <Button variant="ghost" onClick={onClose} disabled={isPending || isUploading}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={isPending || isUploading}
              disabled={renterName.trim() === ''}
            >
              {t('workspace.extra.rentalsUi.recordSignature')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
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

          <RenterSignaturePad
            label={t('workspace.extra.rentalOps.renterSignatureOptional')}
            hint={t('workspace.extra.rentalOps.drawSignatureOptionalHint')}
            clearLabel={t('workspace.extra.rentalOps.clearSignatureBtn')}
            placeholderLabel={t('workspace.extra.rentalOps.drawSignaturePlaceholder')}
            signedBadgeLabel={t('workspace.extra.rentalOps.signatureCapturedBadge')}
            hasSignature={Boolean(drawnSignature)}
            onChange={setDrawnSignature}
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

          <Alert tone="info" title={t('workspace.extra.rentalOps.whatSignatureRecordsTitle')}>
            {t('workspace.extra.rentalOps.whatSignatureRecordsBody')}
          </Alert>
        </div>
      </DialogContent>
    </Dialog>
  )
}
