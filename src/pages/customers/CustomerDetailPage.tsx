import {
  Archive as ArchiveIcon,
  ArchiveRestore,
  ArrowLeft,
  Building2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { customerEditPath, paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES } from '@/features/finance/invoices'
import { useInvoices } from '@/features/finance/queries'
import { CustomerActivityPanel } from '@/features/customers/components/CustomerActivityPanel'
import { ArchivedBadge, DriverLicenceBadge } from '@/features/customers/components/CustomerBadges'
import { CustomerDocumentsPanel } from '@/features/customers/components/CustomerDocumentsPanel'
import { getCorporateCustomerLabels } from '@/features/customers/identity'
import {
  useArchiveCustomer,
  useCustomer,
  useCustomerUsage,
  useDeleteCustomer,
  useRestoreCustomer,
  useUpdateCustomerNotes,
} from '@/features/customers/queries'
import { useComplianceOptions } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getCountryName } from '@/lib/i18n/regions'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

/**
 * The customer profile.
 *
 * Ordered by what somebody at the counter needs: who this is and whether they
 * may drive, then identification, then history. No identifier appears in the
 * header — a name and a phone number are what identify a person across a desk,
 * and a passport number on permanent display is a liability with no operational
 * benefit.
 */
export function CustomerDetailPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const { customerId } = useParams<{ customerId: string }>()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const compliance = useComplianceOptions()
  const navigate = useNavigate()
  const toast = useToast()

  const canEdit = usePermission('customers.update')
  const canDelete = usePermission('customers.delete')
  const canManageDocuments = usePermission('customerDocuments.create')
  const canDeleteDocuments = usePermission('customerDocuments.delete')
  const canViewInvoices = usePermission('invoices.view')
  const canCreateInvoices = usePermission('invoices.create')
  const canViewPayments = usePermission('payments.view')

  const hasInvoices = usePlanFeature('invoices')
  const hasAr = usePlanFeature('accounts_receivable')

  const invoicesQuery = useInvoices()

  const [isArchiving, setIsArchiving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isEditingNotes, setIsEditingNotes] = useState(false)
  const [notesDraft, setNotesDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const isMobileV2 = useIsMobileV2()

  const customerQuery = useCustomer(customerId)
  const usageQuery = useCustomerUsage(customerId)

  const updateNotes = useUpdateCustomerNotes(customerId ?? '')
  const archive = useArchiveCustomer(customerId ?? '')
  const restore = useRestoreCustomer(customerId ?? '')
  const remove = useDeleteCustomer(customerId ?? '')

  if (customerQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    )
  }

  if (customerQuery.isError || !customerQuery.data) {
    // A customer belonging to another agency and one that never existed land
    // here identically. The interface must not confirm that an identifier
    // belongs to somebody, somewhere.
    return (
      <div className="space-y-6">
        <BackLink />
        <Card className="mx-auto max-w-lg">
          <ErrorState
            title={t('workspace.extra.fleetPeopleDeep.customerNotFoundTitle')}
            error={
              customerQuery.error ?? new Error(t('workspace.extra.fleetPeopleDeep.notFoundLabel'))
            }
          />
          <div className="flex justify-center pb-6">
            <Button variant="secondary" onClick={() => void navigate(paths.customers)}>
              {t('workspace.extra.fleetPeopleDeep.backToCustomers')}
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  const customer = customerQuery.data
  const usage = usageQuery.data
  const isArchived = customer.archived_at !== null
  const isCompany = customer.customer_type === 'company'
  const Icon = isCompany ? Building2 : UserRound
  const nameParts = customer.display_name.trim().split(/\s+/).filter(Boolean)
  const initials =
    nameParts.length <= 1
      ? (nameParts[0]?.slice(0, 2) ?? 'C').toUpperCase()
      : `${nameParts[0]?.[0] ?? ''}${nameParts[nameParts.length - 1]?.[0] ?? ''}`.toUpperCase()
  const phoneDigits = customer.phone?.replace(/[^0-9]/g, '') ?? ''
  const waHref = phoneDigits ? `https://wa.me/${phoneDigits}` : null

  return (
    <div className="min-w-0 space-y-6">
      {isMobileV2 ? (
        <div className="space-y-4">
          {/* Mobile top nav */}
          <div className="flex items-center justify-between pt-1">
            <BackLink />
            {canEdit ? (
              <div className="flex items-center gap-2">
                <Link
                  to={customerEditPath(customer.customer_id)}
                  className="bg-surface border-line/60 text-brand-800 inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold shadow-sm"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  <span>{t('common.edit')}</span>
                </Link>
                {!isArchived || (canDelete && usage?.can_delete) ? (
                  <button
                    type="button"
                    onClick={() => (!isArchived ? setIsArchiving(true) : setIsDeleting(true))}
                    aria-label={t('workspace.extra.rentalsUi.moreActions')}
                    className="bg-surface border-line/60 text-ink flex size-9 items-center justify-center rounded-full border shadow-sm"
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Centered Profile Hero (16 · Customer detail) */}
          <div className="flex flex-col items-center pt-1 text-center">
            <div className="bg-brand-50 text-brand-800 flex size-[68px] items-center justify-center rounded-full text-[22px] font-bold">
              {initials}
            </div>
            <h1 className="text-ink mt-3 text-[24px] font-bold tracking-[-0.02em]">
              {customer.display_name}
            </h1>
            <p className="text-ink-muted mt-0.5 text-[14px]">
              Customer since{' '}
              {new Intl.DateTimeFormat(locale, {
                month: 'short',
                year: 'numeric',
                timeZone: compliance.timeZone,
              }).format(new Date(customer.created_at))}
              {customer.rental_count > 0
                ? ` · ${customer.rental_count} rental${customer.rental_count === 1 ? '' : 's'}`
                : ''}
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              {isArchived ? <ArchivedBadge /> : null}
              <DriverLicenceBadge customer={customer} compliance={compliance} />
            </div>

            {/* 4 Quick Action Buttons */}
            <div className="mt-4 grid w-full max-w-[320px] grid-cols-4 gap-2">
              <a
                href={customer.phone ? `tel:${customer.phone}` : undefined}
                aria-disabled={!customer.phone}
                className={
                  customer.phone
                    ? 'flex flex-col items-center gap-1.5'
                    : 'pointer-events-none flex flex-col items-center gap-1.5 opacity-40'
                }
              >
                <span className="bg-surface border-line/60 text-brand-800 flex size-11 items-center justify-center rounded-full border shadow-sm">
                  <Phone className="size-5" aria-hidden="true" />
                </span>
                <span className="text-ink-muted text-[12px] font-medium">Call</span>
              </a>

              <a
                href={waHref ?? undefined}
                target="_blank"
                rel="noreferrer"
                aria-disabled={!waHref}
                className={
                  waHref
                    ? 'flex flex-col items-center gap-1.5'
                    : 'pointer-events-none flex flex-col items-center gap-1.5 opacity-40'
                }
              >
                <span className="bg-surface border-line/60 text-positive-700 flex size-11 items-center justify-center rounded-full border shadow-sm">
                  <MessageCircle className="size-5" aria-hidden="true" />
                </span>
                <span className="text-ink-muted text-[12px] font-medium">WhatsApp</span>
              </a>

              <a
                href={customer.email ? `mailto:${customer.email}` : undefined}
                aria-disabled={!customer.email}
                className={
                  customer.email
                    ? 'flex flex-col items-center gap-1.5'
                    : 'pointer-events-none flex flex-col items-center gap-1.5 opacity-40'
                }
              >
                <span className="bg-surface border-line/60 text-brand-800 flex size-11 items-center justify-center rounded-full border shadow-sm">
                  <Mail className="size-5" aria-hidden="true" />
                </span>
                <span className="text-ink-muted text-[12px] font-medium">Email</span>
              </a>

              <Link to={paths.rentalNew} className="flex flex-col items-center gap-1.5">
                <span className="bg-surface border-line/60 text-brand-800 flex size-11 items-center justify-center rounded-full border shadow-sm">
                  <Plus className="size-5" aria-hidden="true" />
                </span>
                <span className="text-ink-muted text-[12px] font-medium">New rental</span>
              </Link>
            </div>
          </div>

          {/* Overdue balance banner */}
          {customer.outstanding_minor &&
          customer.outstanding_minor > 0 &&
          customer.outstanding_currency ? (
            <div className="bg-critical-50 text-critical-700 flex items-center justify-between gap-3 rounded-[16px] px-4 py-3">
              <div>
                <p className="text-[12.5px] font-semibold">Overdue balance</p>
                <p data-numeric="" className="text-[18px] font-bold">
                  {formatMoney(customer.outstanding_minor, customer.outstanding_currency, {
                    locale,
                  })}
                </p>
              </div>
              <Link
                to={paths.receivables}
                className="bg-critical-600 rounded-full px-4 py-1.5 text-[14px] font-semibold text-white"
              >
                Collect
              </Link>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <BackLink />
        </>
      )}

      {error ? <Alert tone="critical">{error}</Alert> : null}

      {isArchived ? (
        <Alert
          tone="info"
          title={t('workspace.extra.fleetPeopleDeep.customerArchivedTitle')}
          actions={
            canEdit ? (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<ArchiveRestore />}
                isLoading={restore.isPending}
                onClick={() =>
                  restore.mutate(undefined, {
                    onSuccess: () =>
                      toast.success(t('workspace.extra.fleetPeopleDeep.customerRestoredToast')),
                    onError: (cause) => setError(toErrorMessage(cause)),
                  })
                }
              >
                {t('workspace.extra.fleetPeopleDeep.restoreBtn')}
              </Button>
            ) : null
          }
        >
          {t('workspace.extra.fleetPeopleDeep.customerArchivedDesc', {
            when: formatDate(new Date(customer.archived_at!), {
              locale,
              timeZone: compliance.timeZone,
            }),
          })}
        </Alert>
      ) : null}

      {!isMobileV2 ? (
        <PageHeaderRow
          icon={Icon}
          name={customer.display_name}
          isArchived={isArchived}
          customer={customer}
          compliance={compliance}
          actions={
            canEdit ? (
              <div className="flex items-center gap-2">
                <ButtonLink
                  variant="secondary"
                  leadingIcon={<Pencil />}
                  to={customerEditPath(customer.customer_id)}
                >
                  {t('common.edit')}
                </ButtonLink>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="border-line-strong bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink flex size-9 items-center justify-center rounded-md border shadow-raised transition-colors"
                    aria-label={t('workspace.extra.rentalsUi.moreActions')}
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </DropdownMenuTrigger>

                  <DropdownMenuContent align="end">
                    {!isArchived ? (
                      <DropdownMenuItem onSelect={() => setIsArchiving(true)}>
                        <ArchiveIcon aria-hidden="true" />
                        {t('workspace.extra.fleetPeopleDeep.archiveCustomerBtn')}
                      </DropdownMenuItem>
                    ) : null}
                    {canDelete && usage?.can_delete ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem tone="critical" onSelect={() => setIsDeleting(true)}>
                          <Trash2 aria-hidden="true" />
                          {t('workspace.extra.fleetPeopleDeep.deletePermanentlyBtn')}
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null
          }
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title={t('workspace.extra.fleetPeopleDeep.detailsTitle')} />
            <CardBody className="p-0">
              <dl className="divide-line grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-x">
                {customer.name_ar ? (
                  <DetailRow label={t('workspace.extra.fleetPeopleDeep.nameInArabicLabel')}>
                    <span dir="rtl">{customer.name_ar}</span>
                  </DetailRow>
                ) : null}
                {customer.customer_type === 'company' || customer.tax_identifier ? (
                  <DetailRow
                    label={getCorporateCustomerLabels(organization.country_code).taxIdentifierLabel}
                  >
                    {customer.tax_identifier ? (
                      <span className="identifier">{customer.tax_identifier}</span>
                    ) : (
                      '—'
                    )}
                  </DetailRow>
                ) : null}
                <DetailRow label={t('workspace.settingsGeneral.phone')}>
                  {customer.phone ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.secondPhoneLabel')}>
                  {customer.secondary_phone ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.settingsGeneral.email')}>
                  {customer.email ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.dateOfBirthLabel')}>
                  {customer.date_of_birth
                    ? formatDate(new Date(`${customer.date_of_birth}T00:00:00Z`), {
                        locale,
                        timeZone: 'UTC',
                      })
                    : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.peopleAndSettingsUi.nationalityCol')}>
                  {customer.nationality_country_code
                    ? getCountryName(customer.nationality_country_code, locale)
                    : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.settingsGeneral.country')}>
                  {customer.country_code ? getCountryName(customer.country_code, locale) : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.settingsGeneral.city')}>
                  {customer.city ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.customerSinceLabel')}>
                  {formatDate(new Date(customer.created_at), {
                    locale,
                    timeZone: compliance.timeZone,
                  })}
                </DetailRow>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CustomerDocumentsPanel
              organizationId={organization.id}
              customerId={customer.customer_id}
              customerType={customer.customer_type}
              compliance={compliance}
              locale={locale}
              canEdit={canManageDocuments && !isArchived}
              canDelete={canDeleteDocuments && !isArchived}
            />
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CustomerActivityPanel customer={customer} compliance={compliance} locale={locale} />
          </Card>

          {hasInvoices && canViewInvoices ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.fleetPeopleDeep.invoicesBillingTitle')}
                description={t('workspace.extra.fleetPeopleDeep.invoicesBillingDesc')}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {hasAr && canViewPayments ? (
                      <Link
                        to={paths.receivables}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.arLedgerBtn')}
                      </Link>
                    ) : null}
                    {canCreateInvoices ? (
                      <Link
                        to={`${paths.invoiceNew}?customerId=${customer.customer_id}`}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.newInvoiceBtn')}
                      </Link>
                    ) : null}
                  </div>
                }
              />
              <CardBody>
                {(() => {
                  const list = (invoicesQuery.data ?? []).filter(
                    (i) => i.customer_id === customer.customer_id,
                  )
                  if (list.length === 0) {
                    return (
                      <p className="text-ink-subtle text-xs">
                        {t('workspace.extra.fleetPeopleDeep.noInvoicesIssuedYet')}
                      </p>
                    )
                  }
                  return (
                    <ul className="divide-line divide-y">
                      {list.slice(0, 5).map((inv) => (
                        <li
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <Link
                            to={paths.invoices}
                            className="text-ink min-w-0 truncate font-medium hover:underline"
                          >
                            {inv.invoice_number}
                          </Link>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="numeric text-ink-muted">
                              {formatMoney(inv.total_minor, inv.currency, {
                                locale,
                              })}
                            </span>
                            <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                              {INVOICE_STATUS_LABELS[inv.status]}
                            </Badge>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                })()}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.internalNotesTitle')}
              description={t('workspace.extra.fleetPeopleDeep.internalNotesShortDesc')}
              actions={
                canEdit && !isEditingNotes ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setNotesDraft(customerNotes(customer))
                      setIsEditingNotes(true)
                    }}
                  >
                    {t('workspace.extra.fleetPeopleDeep.editBtn')}
                  </Button>
                ) : null
              }
            />
            <CardBody>
              {isEditingNotes ? (
                <div className="space-y-3">
                  <Field label={t('workspace.extra.fleetPeopleDeep.notesLabel')} hideLabel>
                    <Textarea
                      rows={4}
                      autoFocus
                      value={notesDraft}
                      onChange={(event) => setNotesDraft(event.target.value)}
                    />
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setIsEditingNotes(false)}
                      disabled={updateNotes.isPending}
                    >
                      {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      isLoading={updateNotes.isPending}
                      onClick={() =>
                        updateNotes.mutate(notesDraft.trim() || null, {
                          onSuccess: () => {
                            setIsEditingNotes(false)
                            toast.success(t('workspace.extra.fleetPeopleDeep.notesSavedToast'))
                          },
                          onError: (cause) => setError(toErrorMessage(cause)),
                        })
                      }
                    >
                      {t('workspace.extra.fleetPeopleDeep.saveNotesBtn')}
                    </Button>
                  </div>
                </div>
              ) : customerNotes(customer) ? (
                <p className="text-ink-muted text-[0.8125rem] leading-6 break-words whitespace-pre-line">
                  {customerNotes(customer)}
                </p>
              ) : (
                <p className="text-ink-subtle text-[0.8125rem]">
                  {t('workspace.extra.fleetPeopleDeep.noNotesRecorded')}
                </p>
              )}
            </CardBody>
          </Card>

          {usage ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.fleetPeopleDeep.referencesTitle')}
                description={t('workspace.extra.fleetPeopleDeep.referencesDesc')}
              />
              <CardBody className="p-0">
                <dl className="divide-line divide-y">
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.contractsLabel')}
                    value={usage.rentals_count}
                  />
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.namedAsDriverLabel')}
                    value={usage.driver_on_count}
                  />
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.paymentsLabel')}
                    value={usage.payments_count}
                  />
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.documentsTitle')}
                    value={usage.documents_count}
                  />
                </dl>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={isArchiving}
        onOpenChange={setIsArchiving}
        title={t('workspace.extra.fleetPeopleDeep.archiveCustomerTitle')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.archiveCustomerBtn')}
        isPending={archive.isPending}
        onConfirm={() =>
          archive.mutate(undefined, {
            onSuccess: () => {
              setIsArchiving(false)
              toast.success(t('workspace.extra.fleetPeopleDeep.customerArchivedToast'))
            },
            onError: (cause) => {
              setIsArchiving(false)
              setError(toErrorMessage(cause))
            },
          })
        }
      >
        <p className="text-ink-muted text-[0.8125rem] leading-6">
          {t('workspace.extra.fleetPeopleDeep.archiveCustomerDesc')}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title={t('workspace.extra.fleetPeopleDeep.deleteCustomerTitle')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.deletePermanentlyBtn')}
        isPending={remove.isPending}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success(t('workspace.extra.fleetPeopleDeep.customerDeletedToast'))
              void navigate(paths.customers, { replace: true })
            },
            onError: (cause) => {
              setIsDeleting(false)
              setError(toErrorMessage(cause))
            },
          })
        }
      >
        <p className="text-ink-muted text-[0.8125rem] leading-6">
          {t('workspace.extra.fleetPeopleDeep.deleteCustomerDesc')}
        </p>
      </ConfirmDialog>
    </div>
  )
}

/** The directory view omits `notes`; the edit dialog reads it from the form values. */
function customerNotes(customer: { notes?: string | null }): string {
  return customer.notes ?? ''
}

function BackLink() {
  const { t } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  return (
    <Link
      to={paths.customers}
      className={
        isMobileV2
          ? 'text-brand-800 lg:text-ink-muted lg:hover:text-ink inline-flex items-center gap-1.5 text-[14px] font-medium lg:text-[0.8125rem] lg:font-normal'
          : 'text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]'
      }
    >
      <ArrowLeft
        className={isMobileV2 ? 'size-4 lg:size-3.5 rtl:rotate-180' : 'size-3.5 rtl:rotate-180'}
        aria-hidden="true"
      />
      {t('nav.items.customers')}
    </Link>
  )
}

function PageHeaderRow({
  icon: Icon,
  name,
  isArchived,
  customer,
  compliance,
  actions,
}: {
  icon: typeof UserRound
  name: string
  isArchived: boolean
  customer: Parameters<typeof DriverLicenceBadge>[0]['customer'] & {
    phone: string | null
    email: string | null
    name_ar?: string | null
  }
  compliance: Parameters<typeof DriverLicenceBadge>[0]['compliance']
  actions: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden="true"
          className="border-line bg-surface-inset text-ink-subtle flex size-11 shrink-0 items-center justify-center rounded-full border"
        >
          <Icon className="size-5" />
        </span>

        <div className="min-w-0 flex-1 space-y-1.5">
          <h1 className="text-xl leading-7 font-semibold tracking-tight break-words">{name}</h1>
          {customer.name_ar && customer.name_ar !== name ? (
            <p dir="rtl" className="text-ink-muted text-[0.875rem] break-words">
              {customer.name_ar}
            </p>
          ) : null}
          <p className="text-ink-muted text-[0.8125rem] break-words">
            {[customer.phone, customer.email].filter(Boolean).join(' · ') || 'No contact details'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <DriverLicenceBadge customer={customer} compliance={compliance} />
            {isArchived ? <ArchivedBadge /> : null}
          </div>
        </div>
      </div>

      {actions ? (
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">{actions}</div>
      ) : null}
    </header>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3 sm:px-5">
      <dt className="eyebrow">{label}</dt>
      <dd className="text-ink mt-1 text-[0.8125rem] break-words">{children}</dd>
    </div>
  )
}

function UsageRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
      <dt className="text-ink-muted text-[0.8125rem]">{label}</dt>
      <dd data-numeric="" className="text-ink text-[0.8125rem] font-medium">
        {value}
      </dd>
    </div>
  )
}
