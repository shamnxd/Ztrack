import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as supportApi from '@/features/support/api'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { AdminSupportPage } from '@/pages/admin/AdminSupportPage'
import { SupportPage } from '@/pages/support/SupportPage'
import type {
  AgencySupportTicketRow,
  Organization,
  PlatformSupportTicketRow,
  SupportCommentRow,
} from '@/types/database'

const org = {
  id: 'org-1',
  name: 'Deccan Fleet Rentals',
  country_code: 'IN',
  default_currency: 'INR',
  time_zone: 'UTC',
  locale: 'en-IN',
  created_at: '2026-12-04T00:00:00Z',
  updated_at: '2026-12-04T00:00:00Z',
} as Organization

const workspaceValue: WorkspaceContextValue = {
  status: 'ready',
  memberships: [],
  organization: org,
  membership: null,
  role: 'owner',
  planSelected: true,
  planLimits: { support: true },
  error: null,
  switchOrganization: vi.fn(),
  refresh: () => Promise.resolve(),
}

describe('Support pages (agency & admin)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps tickets closed on load until clicked, displays real admin names & attachments, and lets users reply', async () => {
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const tickets: AgencySupportTicketRow[] = [
      {
        id: 'ticket-1',
        ticket_number: 'SUP-00001',
        subject: 'GPS unit offline',
        category: 'bug',
        priority: 'high',
        status: 'waiting_on_customer',
        created_by: 'user-1',
        creator_name: 'Owner',
        creator_email: 'owner@agency.test',
        comment_count: 2,
        last_reply_at: '2026-12-04T12:00:00Z',
        last_reply_by_role: 'admin',
        has_unread: true,
        resolved_at: null,
        created_at: '2026-12-04T10:00:00Z',
      },
    ]

    const comments: SupportCommentRow[] = [
      {
        id: 'c-1',
        ticket_id: 'ticket-1',
        author_id: 'user-1',
        author_role: 'agency',
        author_name: 'Owner',
        body: 'Vehicle MH01 unit is not syncing.',
        attachment_path: null,
        attachment_name: null,
        attachment_content_type: null,
        attachment_byte_size: null,
        created_at: '2026-12-04T10:00:00Z',
      },
      {
        id: 'c-2',
        ticket_id: 'ticket-1',
        author_id: 'admin-1',
        author_role: 'admin',
        author_name: 'Abhishek Sharma',
        body: 'Please confirm the device IMEI.',
        attachment_path: 'org-1/ticket-1/guide.pdf',
        attachment_name: 'setup-guide.pdf',
        attachment_content_type: 'application/pdf',
        attachment_byte_size: 4096,
        created_at: '2026-12-04T12:00:00Z',
      },
    ]

    vi.spyOn(supportApi, 'fetchAgencySupportTickets').mockResolvedValue(tickets)
    vi.spyOn(supportApi, 'fetchAgencySupportComments').mockResolvedValue(comments)
    const markReadSpy = vi
      .spyOn(supportApi, 'markAgencySupportTicketRead')
      .mockResolvedValue(undefined)
    const replySpy = vi.spyOn(supportApi, 'replyAgencySupportTicket').mockResolvedValue('c-3')
    const createSpy = vi.spyOn(supportApi, 'createSupportTicket').mockResolvedValue('ticket-2')

    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <WorkspaceContext.Provider value={workspaceValue}>
            <MemoryRouter>
              <SupportPage />
            </MemoryRouter>
          </WorkspaceContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    // Does NOT auto-open ticket details on initial render
    const ticketButton = await screen.findByRole('button', { name: /GPS unit offline/i })
    expect(screen.queryByText('Vehicle MH01 unit is not syncing.')).not.toBeInTheDocument()

    // Clicking the ticket opens the thread, marks it read, and shows real admin name + attachment
    await user.click(ticketButton)
    expect(markReadSpy).toHaveBeenCalledWith('org-1', 'ticket-1')
    expect(await screen.findByText('Vehicle MH01 unit is not syncing.')).toBeInTheDocument()
    expect(screen.getByText('Abhishek Sharma')).toBeInTheDocument()
    expect(screen.getByText('setup-guide.pdf')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Reply to support/i), 'IMEI is 359881090012345.')
    await user.click(screen.getByRole('button', { name: /Send reply/i }))

    expect(replySpy.mock.calls[0]?.[0]).toEqual({
      organizationId: 'org-1',
      ticketId: 'ticket-1',
      body: 'IMEI is 359881090012345.',
      attachment: null,
    })

    await user.click(screen.getByRole('button', { name: /New ticket/i }))
    await user.type(screen.getByPlaceholderText(/Need help syncing/i), 'Need invoice export')
    await user.type(
      screen.getByPlaceholderText(/Include vehicle plate/i),
      'How do I download VAT receipts?',
    )
    await user.click(screen.getByRole('button', { name: /Submit ticket/i }))

    expect(createSpy.mock.calls[0]?.[0]).toEqual({
      organizationId: 'org-1',
      subject: 'Need invoice export',
      category: 'general',
      priority: 'normal',
      message: 'How do I download VAT receipts?',
      attachment: null,
    })
  })

  it('keeps admin tickets closed until clicked, then allows commenting and changing status', async () => {
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const adminTickets: PlatformSupportTicketRow[] = [
      {
        id: 'ticket-1',
        ticket_number: 'SUP-00001',
        organization_id: 'org-1',
        organization_name: 'Deccan Fleet Rentals',
        subject: 'GPS unit offline',
        category: 'bug',
        priority: 'high',
        status: 'open',
        created_by: 'user-1',
        creator_name: 'Owner',
        creator_email: 'owner@agency.test',
        comment_count: 1,
        last_reply_at: '2026-12-04T10:00:00Z',
        last_reply_by_role: 'agency',
        has_unread: true,
        resolved_at: null,
        created_at: '2026-12-04T10:00:00Z',
      },
    ]

    vi.spyOn(supportApi, 'fetchPlatformSupportTickets').mockResolvedValue(adminTickets)
    vi.spyOn(supportApi, 'fetchPlatformSupportComments').mockResolvedValue([
      {
        id: 'c-1',
        ticket_id: 'ticket-1',
        author_id: 'user-1',
        author_role: 'agency',
        author_name: 'Owner',
        body: 'Vehicle MH01 unit is not syncing.',
        attachment_path: null,
        attachment_name: null,
        attachment_content_type: null,
        attachment_byte_size: null,
        created_at: '2026-12-04T10:00:00Z',
      },
    ])
    const markReadSpy = vi
      .spyOn(supportApi, 'markPlatformSupportTicketRead')
      .mockResolvedValue(undefined)
    const adminReplySpy = vi
      .spyOn(supportApi, 'replyPlatformSupportTicket')
      .mockResolvedValue('c-2')
    const statusSpy = vi
      .spyOn(supportApi, 'updatePlatformSupportTicketStatus')
      .mockResolvedValue(undefined)

    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <MemoryRouter>
            <AdminSupportPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )

    const ticketButton = await screen.findByRole('button', { name: /GPS unit offline/i })
    expect(screen.queryByText('Vehicle MH01 unit is not syncing.')).not.toBeInTheDocument()

    await user.click(ticketButton)
    expect(markReadSpy).toHaveBeenCalledWith('ticket-1')
    expect(await screen.findByText('Vehicle MH01 unit is not syncing.')).toBeInTheDocument()

    await user.type(
      screen.getByLabelText(/Comment \/ reply to agency/i),
      'Checking your sync logs now.',
    )
    await user.click(screen.getByRole('button', { name: /Send reply/i }))

    expect(adminReplySpy.mock.calls[0]?.[0]).toEqual({
      organizationId: 'org-1',
      ticketId: 'ticket-1',
      body: 'Checking your sync logs now.',
      attachment: null,
    })

    await user.selectOptions(screen.getByLabelText(/^Ticket status$/i), 'resolved')
    expect(statusSpy.mock.calls[0]?.[0]).toEqual({ ticketId: 'ticket-1', status: 'resolved' })
  })
})
