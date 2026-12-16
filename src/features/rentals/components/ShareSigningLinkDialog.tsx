import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Mail, MessageCircle, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { Alert, Button, Dialog, DialogContent, Spinner, useToast } from '@/components/ui'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalContract } from '@/types/database'

import { createContractSigningLink } from '../api'
import { resolveContractTemplate } from '../contract-templates'

export interface ShareSigningLinkDialogProps {
  readonly contract: RentalContract
  readonly locale: string
  readonly timeZone: string
  readonly onClose: () => void
}

function whatsAppDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/[^\d]/g, '')
}

export function ShareSigningLinkDialog({
  contract,
  locale,
  timeZone,
  onClose,
}: ShareSigningLinkDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const [copied, setCopied] = useState(false)

  const linkQuery = useQuery({
    queryKey: ['contract-signing-link', contract.id],
    queryFn: () => createContractSigningLink(contract.id),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })

  const link = linkQuery.data ?? null
  const isGenerating = linkQuery.isFetching
  const error = linkQuery.isError ? toErrorMessage(linkQuery.error) : null

  const regenerateLink = () => {
    setCopied(false)
    void linkQuery.refetch()
  }

  const agencyName =
    contract.snapshot.agency.legal_name || contract.snapshot.agency.name || 'Rental Agency'
  const renterName = contract.snapshot.renter.display_name
  const renterPhone = contract.snapshot.renter.phone
  const renterEmail = contract.snapshot.renter.email

  const shareMessage = link
    ? resolveContractTemplate(contract.snapshot) === 'bilingual_om'
      ? `Hello ${renterName}, please review and sign your rental agreement (${contract.contract_number}) with ${agencyName}:\n${link.url}\n\nمرحباً ${renterName}، يرجى مراجعة وتوقيع عقد الإيجار (${contract.contract_number}) عبر الرابط أعلاه.`
      : `Hello ${renterName}, please review and sign your rental agreement (${contract.contract_number}) with ${agencyName}:\n${link.url}`
    : ''

  const copyLink = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
      toast.success(t('workspace.extra.rentalOps.signingLinkCopied'))
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t('workspace.extra.rentalOps.signingLinkCopyFailed'))
    }
  }

  const openWhatsApp = () => {
    if (!link) return
    const digits = whatsAppDigits(renterPhone)
    const target = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(shareMessage)}`
      : `https://wa.me/?text=${encodeURIComponent(shareMessage)}`
    window.open(target, '_blank', 'noopener,noreferrer')
  }

  const openEmail = () => {
    if (!link) return
    const subject = `Rental agreement ${contract.contract_number} — ${agencyName}`
    const to = renterEmail?.trim() ?? ''
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareMessage)}`
    window.location.href = mailtoUrl
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t('workspace.extra.rentalOps.shareSigningLinkTitle')}
        description={`${contract.contract_number} · ${renterName}`}
        size="md"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leadingIcon={<RefreshCw />}
              onClick={regenerateLink}
              isLoading={isGenerating}
            >
              {t('workspace.extra.rentalOps.regenerateSigningLink')}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {isGenerating && !link ? (
            <div className="flex items-center justify-center py-6">
              <Spinner className="size-5" />
            </div>
          ) : error ? (
            <Alert tone="critical" title={t('workspace.extra.rentalOps.signingLinkErrorTitle')}>
              {error}
            </Alert>
          ) : link ? (
            <>
              <p className="text-ink-muted text-[0.8125rem] leading-relaxed">
                {t('workspace.extra.rentalOps.shareSigningLinkDesc')}
              </p>

              <div className="border-line bg-surface-muted flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readOnly
                  value={link.url}
                  aria-label={t('workspace.extra.rentalOps.signingLinkLabel')}
                  onFocus={(e) => e.currentTarget.select()}
                  className="text-ink min-w-0 flex-1 bg-transparent font-mono text-xs outline-none select-all"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leadingIcon={copied ? <Check /> : <Copy />}
                  onClick={() => void copyLink()}
                >
                  {copied
                    ? t('workspace.extra.rentalOps.copiedBtn')
                    : t('workspace.extra.rentalOps.copyLinkBtn')}
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="w-full justify-center"
                  leadingIcon={<MessageCircle />}
                  onClick={openWhatsApp}
                >
                  {t('workspace.extra.rentalOps.sendViaWhatsApp')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="w-full justify-center"
                  leadingIcon={<Mail />}
                  onClick={openEmail}
                >
                  {t('workspace.extra.rentalOps.sendViaEmail')}
                </Button>
              </div>

              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.rentalOps.signingLinkExpiryNote', {
                  date: formatDateTime(new Date(link.expiresAt), { locale, timeZone }),
                })}
              </p>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
