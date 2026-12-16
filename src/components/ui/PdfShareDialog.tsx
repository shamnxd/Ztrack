import { Download, ExternalLink, Eye, Mail, MessageCircle, Share2 } from 'lucide-react'
import { useState } from 'react'

import { Button, Dialog, DialogContent, useToast } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  canNativeSharePdfFile,
  downloadPdfBlob,
  openPdfBlobInTab,
  type PdfShareTarget,
  sharePdfBlob,
} from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'

export type { PdfShareTarget }

export interface PdfShareDialogProps {
  readonly target: PdfShareTarget | null
  readonly onClose: () => void
}

function whatsAppDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/[^\d]/g, '')
}

export function PdfShareDialog({ target, onClose }: PdfShareDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const [isSharing, setIsSharing] = useState(false)

  if (!target) return null

  const supportsNativeFileShare = canNativeSharePdfFile(target.fileName)

  const handleNativeShare = async () => {
    setIsSharing(true)
    try {
      const result = await sharePdfBlob(target.blob, target.fileName, {
        title: target.title,
        text: target.shareText,
      })
      if (result === 'shared' || result === 'cancelled') {
        onClose()
      } else {
        toast.toast({
          title: t('common.sharePdf'),
          description: t('common.sharePdfUnsupportedDesc'),
          tone: 'info',
        })
      }
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setIsSharing(false)
    }
  }

  const openWhatsApp = () => {
    const digits = whatsAppDigits(target.recipientPhone)
    const url = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(target.shareText)}`
      : `https://wa.me/?text=${encodeURIComponent(target.shareText)}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const openEmail = () => {
    const to = target.recipientEmail?.trim() ?? ''
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(target.title)}&body=${encodeURIComponent(target.shareText)}`
    window.location.href = mailtoUrl
  }

  const handleViewOrOpen = () => {
    if (target.onView) {
      onClose()
      target.onView()
      return
    }
    const opened = openPdfBlobInTab(target.blob)
    if (!opened) {
      toast.toast({
        title: t('common.openPdf'),
        description: t('common.popupBlockedOpenPdf'),
        tone: 'info',
      })
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={target.title}
        description={target.description}
        size="md"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leadingIcon={<Download />}
              onClick={() => downloadPdfBlob(target.blob, target.fileName)}
            >
              {t('common.downloadPdf')}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-ink-muted text-[0.8125rem] leading-relaxed">
            {supportsNativeFileShare
              ? t('common.sharePdfReadyDesc')
              : t('common.sharePdfUnsupportedDesc')}
          </p>

          {supportsNativeFileShare ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              className="w-full justify-center"
              leadingIcon={<Share2 />}
              isLoading={isSharing}
              onClick={() => void handleNativeShare()}
            >
              {t('common.sharePdf')}
            </Button>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button
              type="button"
              variant={supportsNativeFileShare ? 'secondary' : 'primary'}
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

          <Button
            type="button"
            variant="secondary"
            size="md"
            className="w-full justify-center"
            leadingIcon={target.onView ? <Eye /> : <ExternalLink />}
            onClick={handleViewOrOpen}
          >
            {target.onView ? t('common.view') : t('common.openPdf')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
