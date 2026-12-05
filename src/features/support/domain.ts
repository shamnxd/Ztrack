import type { BadgeTone } from '@/components/ui'
import type {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@/types/database'

export const SUPPORT_CATEGORIES: readonly { value: SupportTicketCategory; label: string }[] = [
  { value: 'general', label: 'General question' },
  { value: 'bug', label: 'Bug / issue' },
  { value: 'billing', label: 'Billing & subscription' },
  { value: 'account', label: 'Account & access' },
  { value: 'feature_request', label: 'Feature request' },
]

export const SUPPORT_PRIORITIES: readonly { value: SupportTicketPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
]

export const SUPPORT_STATUSES: readonly { value: SupportTicketStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'waiting_on_customer', label: 'Waiting on reply' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
]

export const CATEGORY_LABEL: Record<SupportTicketCategory, string> = {
  general: 'General',
  bug: 'Bug / issue',
  billing: 'Billing',
  account: 'Account',
  feature_request: 'Feature request',
}

export const PRIORITY_LABEL: Record<SupportTicketPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}

export const PRIORITY_TONE: Record<SupportTicketPriority, BadgeTone> = {
  low: 'neutral',
  normal: 'info',
  high: 'caution',
  urgent: 'critical',
}

export const STATUS_TONE: Record<SupportTicketStatus, BadgeTone> = {
  open: 'info',
  in_progress: 'brand',
  waiting_on_customer: 'caution',
  resolved: 'positive',
  closed: 'neutral',
}

export function statusLabel(status: SupportTicketStatus, viewer: 'agency' | 'admin'): string {
  switch (status) {
    case 'open':
      return 'Open'
    case 'in_progress':
      return 'In progress'
    case 'waiting_on_customer':
      return viewer === 'agency' ? 'Awaiting your reply' : 'Waiting on agency'
    case 'resolved':
      return 'Resolved'
    case 'closed':
      return 'Closed'
  }
}
