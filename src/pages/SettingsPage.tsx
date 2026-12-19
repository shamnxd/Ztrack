import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Bell,
  Building2,
  ChevronRight,
  CreditCard,
  FileSignature,
  Globe2,
  Info,
  Palette,
  ReceiptText,
  Sparkles,
  Users,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'

import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  SaveBar,
  Select,
  Switch,
  useToast,
} from '@/components/ui'
import { ContractTermsSection } from '@/features/rentals/components/ContractTermsSection'
import { NotificationPreferences } from '@/features/notifications/components/NotificationPreferences'
import { AboutSection } from '@/features/settings/components/AboutSection'
import { InvoiceTemplatesSection } from '@/features/settings/components/InvoiceTemplatesSection'
import { AppearanceSection } from '@/features/settings/components/AppearanceSection'
import { LogoUploader } from '@/features/settings/components/LogoUploader'
import { SignatureSealUploader } from '@/features/settings/components/SignatureSealUploader'
import { SettingsNav } from '@/features/settings/components/SettingsNav'
import { type AgencySettingsInput, agencySettingsSchema } from '@/features/settings/schemas'
import { updateOrganization, updateOrganizationSettings } from '@/features/workspace/api'
import {
  useOrganizationSettings,
  useShowArabicFields,
} from '@/features/workspace/useOrganizationSettings'
import { queryKeys } from '@/lib/query/keys'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
  useWorkspace,
} from '@/features/workspace/workspace-context'
import { ROLE_LABELS } from '@/lib/authz/permissions'
import {
  DATE_FORMAT_OPTIONS,
  normalizeDateFormat,
  normalizeTimeFormat,
  setDateTimeFormatPreferences,
} from '@/lib/datetime/format'
import { listTimeZones } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { setLocalePreference } from '@/lib/i18n/locale-preference'
import {
  SUPPORTED_LOCALES,
  formatTimeZoneLabel,
  listCountries,
  listCurrencies,
} from '@/lib/i18n/regions'
import { toErrorMessage } from '@/lib/supabase/errors'
import { getAppName } from '@/lib/config/env'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

const SECTION_IDS = [
  'general',
  'regional',
  'branding',
  'contract',
  'invoices',
  'notifications',
  'appearance',
  'about',
] as const

type SectionId = (typeof SECTION_IDS)[number]

function isSectionId(value: string): value is SectionId {
  return (SECTION_IDS as readonly string[]).includes(value)
}

/** Which section a field belongs to, so the rail can mark what is unsaved. */
const REGIONAL_FIELDS = [
  'defaultCurrency',
  'timeZone',
  'locale',
  'dateFormat',
  'timeFormat',
] as const

/**
 * Agency settings.
 *
 * Editing is restricted to administrators and owners — the same boundary the
 * `organizations_update` RLS policy enforces. Everyone else sees the values,
 * because knowing the agency's currency and time zone matters to whoever is
 * writing contracts, even if they cannot change them.
 *
 * The page shows one section at a time. Every section is still mounted, hidden
 * rather than unmounted, so a half-finished edit survives a look at another
 * section and the rail can say which sections are holding one.
 */
export function SettingsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const { data: organizationSettings } = useOrganizationSettings()
  const { role, refresh } = useWorkspace()
  const canEdit = usePermission('organization.update')
  const hasCustomBranding = usePlanFeature('custom_branding')
  const hasBilingualAgreement = usePlanFeature('bilingual_arabic_agreement')
  const showArabicFields = useShowArabicFields()
  const canEditBranding = canEdit && hasCustomBranding
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const [isTermsDirty, setIsTermsDirty] = useState(false)
  const [isInvoiceDirty, setIsInvoiceDirty] = useState(false)
  const isMobileV2 = useIsMobileV2()

  const hash = location.hash.replace('#', '')
  const hasSelectedHash = Boolean(hash) && isSectionId(hash)
  const activeSection: SectionId = isSectionId(hash) ? hash : 'general'

  const selectSection = useCallback(
    (id: string) => {
      void navigate({ hash: `#${id}` }, { replace: true })
      window.scrollTo({ top: 0 })
    },
    [navigate],
  )

  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])
  const currencies = useMemo(() => listCurrencies(activeLocale), [activeLocale])
  const timeZones = useMemo(
    () => listTimeZones().map((zone) => ({ value: zone, label: formatTimeZoneLabel(zone) })),
    [],
  )

  const savedDateFormat = normalizeDateFormat(organizationSettings?.date_format)
  const savedTimeFormat = normalizeTimeFormat(organizationSettings?.time_format)

  const {
    control,
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting, isDirty, dirtyFields },
  } = useForm<AgencySettingsInput>({
    resolver: zodResolver(agencySettingsSchema),
    defaultValues: {
      name: organization.name,
      nameAr: organization.name_ar ?? '',
      legalName: organization.legal_name ?? '',
      taxIdentifier: organization.tax_identifier ?? '',
      commercialRegistrationNo: organization.commercial_registration_no ?? '',
      email: organization.email ?? '',
      phone: organization.phone ?? '',
      website: organization.website ?? '',
      addressLine1: organization.address_line1 ?? '',
      addressLine2: organization.address_line2 ?? '',
      addressAr: organization.address_ar ?? '',
      city: organization.city ?? '',
      region: organization.region ?? '',
      postalCode: organization.postal_code ?? '',
      countryCode: organization.country_code ?? '',
      defaultCurrency: organization.default_currency,
      timeZone: organization.time_zone,
      locale: organization.locale,
      dateFormat: savedDateFormat,
      timeFormat: savedTimeFormat,
    },
  })

  useEffect(() => {
    if (!dirtyFields.dateFormat) {
      setValue('dateFormat', savedDateFormat, { shouldDirty: false })
    }
    if (!dirtyFields.timeFormat) {
      setValue('timeFormat', savedTimeFormat, { shouldDirty: false })
    }
  }, [savedDateFormat, savedTimeFormat, dirtyFields.dateFormat, dirtyFields.timeFormat, setValue])

  const mutation = useMutation({
    mutationFn: async (values: AgencySettingsInput) => {
      const parsed = agencySettingsSchema.parse(values)
      const settingsChanged =
        parsed.dateFormat !== savedDateFormat || parsed.timeFormat !== savedTimeFormat

      const updated = await updateOrganization(organization.id, {
        name: parsed.name,
        name_ar: showArabicFields ? parsed.nameAr : (organization.name_ar ?? null),
        legal_name: parsed.legalName,
        tax_identifier: parsed.taxIdentifier,
        commercial_registration_no: parsed.commercialRegistrationNo,
        email: parsed.email,
        phone: parsed.phone,
        website: parsed.website,
        address_line1: parsed.addressLine1,
        address_line2: parsed.addressLine2,
        address_ar: showArabicFields ? parsed.addressAr : (organization.address_ar ?? null),
        city: parsed.city,
        region: parsed.region,
        postal_code: parsed.postalCode,
        country_code: parsed.countryCode,
        default_currency: parsed.defaultCurrency,
        time_zone: parsed.timeZone,
        locale: parsed.locale,
      })

      let nextDateFormat = parsed.dateFormat
      let nextTimeFormat = parsed.timeFormat
      if (settingsChanged) {
        const updatedSettings = await updateOrganizationSettings(organization.id, {
          date_format: parsed.dateFormat,
          time_format: parsed.timeFormat,
        })
        nextDateFormat = normalizeDateFormat(updatedSettings.date_format)
        nextTimeFormat = normalizeTimeFormat(updatedSettings.time_format)
      }

      return { updated, dateFormat: nextDateFormat, timeFormat: nextTimeFormat }
    },
    onSuccess: async ({ updated, dateFormat, timeFormat }) => {
      setFormError(null)
      setDateTimeFormatPreferences({ dateFormat, timeFormat })
      if (dirtyFields.locale) {
        await setLocalePreference('auto')
      }
      await refresh()
      await queryClient.invalidateQueries()
      // Re-baseline the form so `isDirty` reflects the saved state.
      reset({
        name: updated.name,
        nameAr: updated.name_ar ?? '',
        legalName: updated.legal_name ?? '',
        taxIdentifier: updated.tax_identifier ?? '',
        commercialRegistrationNo: updated.commercial_registration_no ?? '',
        email: updated.email ?? '',
        phone: updated.phone ?? '',
        website: updated.website ?? '',
        addressLine1: updated.address_line1 ?? '',
        addressLine2: updated.address_line2 ?? '',
        addressAr: updated.address_ar ?? '',
        city: updated.city ?? '',
        region: updated.region ?? '',
        postalCode: updated.postal_code ?? '',
        countryCode: updated.country_code ?? '',
        defaultCurrency: updated.default_currency,
        timeZone: updated.time_zone,
        locale: updated.locale,
        dateFormat,
        timeFormat,
      })
      toast.success(t('workspace.settingsGeneral.settingsSaved'))
    },
    onError: (error: unknown) => {
      setFormError(toErrorMessage(error))
    },
  })

  const isRegional = (key: string) => (REGIONAL_FIELDS as readonly string[]).includes(key)

  const onSubmit = handleSubmit(
    (values) => {
      setFormError(null)
      mutation.mutate(values)
    },
    (invalid) => {
      /*
       * A rejected field can be in the section the reader is not looking at.
       *
       * The agency form spans General and Regional, so clearing the agency name
       * and then saving from Regional made the Save button do nothing at all:
       * the message was rendered, correctly, inside a section that was hidden.
       * Silence is the one answer a save button must never give — so the page
       * moves to whichever section is holding the problem.
       */
      const firstInvalidKey = Object.keys(invalid)[0]
      if (firstInvalidKey === undefined) return
      const target: SectionId = isRegional(firstInvalidKey) ? 'regional' : 'general'
      if (target !== activeSection) selectSection(target)
    },
  )

  const selectedCurrency = useWatch({ control, name: 'defaultCurrency' })
  const currencyChanged = selectedCurrency !== organization.default_currency
  const isBusy = isSubmitting || mutation.isPending

  // The agency form spans two sections, so "unsaved" has to be attributed to
  // the section the edit was actually made in.
  const dirtyKeys = Object.entries(dirtyFields)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => key)
  const isRegionalDirty = dirtyKeys.some(isRegional)
  const isGeneralDirty = dirtyKeys.some((key) => !isRegional(key))

  const sections = [
    { id: 'general', label: t('workspace.settings.sections.general'), isDirty: isGeneralDirty },
    { id: 'regional', label: t('workspace.settings.sections.regional'), isDirty: isRegionalDirty },
    { id: 'branding', label: t('workspace.settings.sections.branding') },
    {
      id: 'contract',
      label: t('workspace.settings.sections.contract'),
      isDirty: isTermsDirty,
    },
    {
      id: 'invoices',
      label: t('workspace.settings.sections.invoices'),
      isDirty: isInvoiceDirty,
    },
    { id: 'notifications', label: t('workspace.settings.sections.notifications') },
    { id: 'appearance', label: t('workspace.settings.sections.appearance') },
    { id: 'about', label: t('workspace.settings.sections.about') },
  ]

  const agencySaveBar = canEdit ? (
    <SaveBar
      isDirty={isDirty}
      isSaving={isBusy}
      onDiscard={() =>
        reset({
          name: organization.name,
          nameAr: organization.name_ar ?? '',
          legalName: organization.legal_name ?? '',
          taxIdentifier: organization.tax_identifier ?? '',
          commercialRegistrationNo: organization.commercial_registration_no ?? '',
          email: organization.email ?? '',
          phone: organization.phone ?? '',
          website: organization.website ?? '',
          addressLine1: organization.address_line1 ?? '',
          addressLine2: organization.address_line2 ?? '',
          addressAr: organization.address_ar ?? '',
          city: organization.city ?? '',
          region: organization.region ?? '',
          postalCode: organization.postal_code ?? '',
          countryCode: organization.country_code ?? '',
          defaultCurrency: organization.default_currency,
          timeZone: organization.time_zone,
          locale: organization.locale,
          dateFormat: savedDateFormat,
          timeFormat: savedTimeFormat,
        })
      }
      onSave={() => void onSubmit()}
      message={t('workspace.settings.unsavedChanges')}
    />
  ) : null

  if (isMobileV2 && !hasSelectedHash) {
    const mobileGroups: ReadonlyArray<{
      title: string
      rows: ReadonlyArray<{
        label: string
        value?: string
        icon: typeof Building2
        section?: SectionId
        to?: string
      }>
    }> = [
      {
        title: 'Agency',
        rows: [
          {
            label: t('workspace.settings.sections.general'),
            value: organization.name,
            icon: Building2,
            section: 'general',
          },
          {
            label: t('workspace.settings.sections.branding'),
            value: 'Logo & colours',
            icon: Palette,
            section: 'branding',
          },
          {
            label: t('workspace.settings.sections.contract'),
            value: 'Terms & clauses',
            icon: FileSignature,
            section: 'contract',
          },
          {
            label: t('workspace.settings.sections.invoices'),
            value: 'Templates & tax',
            icon: ReceiptText,
            section: 'invoices',
          },
        ],
      },
      {
        title: 'Preferences',
        rows: [
          {
            label: t('workspace.settings.sections.regional'),
            value: `${organization.default_currency} · ${organization.locale}`,
            icon: Globe2,
            section: 'regional',
          },
          {
            label: t('workspace.settings.sections.appearance'),
            value: 'Theme',
            icon: Sparkles,
            section: 'appearance',
          },
          {
            label: t('workspace.settings.sections.notifications'),
            icon: Bell,
            section: 'notifications',
          },
        ],
      },
      {
        title: 'Access & billing',
        rows: [
          {
            label: t('nav.items.team'),
            icon: Users,
            to: paths.team,
          },
          {
            label: t('nav.items.billing'),
            icon: CreditCard,
            to: paths.billing,
          },
        ],
      },
      {
        title: 'System',
        rows: [
          {
            label: t('workspace.settings.sections.about'),
            value: getAppName(),
            icon: Info,
            section: 'about',
          },
        ],
      },
    ]

    return (
      <div className="space-y-3.5 pb-6">
        <div className="pt-1">
          <Link
            to={paths.more}
            className="text-brand-800 inline-flex items-center gap-1.5 text-[14px] font-medium"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t('common.more')}</span>
          </Link>
        </div>

        <div className="px-1">
          <h1 className="text-ink text-[24px] leading-tight font-bold tracking-[-0.02em]">
            {t('workspace.settings.title')}
          </h1>
        </div>

        {mobileGroups.map((group) => (
          <section key={group.title} className="space-y-1.5">
            <p className="text-ink-subtle px-1 text-[11px] font-semibold tracking-[0.5px] uppercase">
              {group.title}
            </p>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
              {group.rows.map((row) => {
                const RowIcon = row.icon
                const content = (
                  <>
                    <div className="bg-surface-inset text-ink-muted flex size-8 shrink-0 items-center justify-center rounded-[9px]">
                      <RowIcon className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-[13.5px] font-semibold">{row.label}</p>
                    </div>
                    {row.value ? (
                      <span className="text-ink-muted max-w-[140px] truncate text-[12px]">
                        {row.value}
                      </span>
                    ) : null}
                    <ChevronRight className="text-ink-subtle size-3.5 shrink-0 rtl:rotate-180" />
                  </>
                )
                return row.to ? (
                  <Link
                    key={row.label}
                    to={row.to}
                    className="active:bg-surface-muted flex min-h-[50px] items-center gap-2.5 px-3.5 py-2.5"
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    key={row.label}
                    type="button"
                    onClick={() => row.section && selectSection(row.section)}
                    className="active:bg-surface-muted flex min-h-[50px] w-full items-center gap-2.5 px-3.5 py-2.5 text-start"
                  >
                    {content}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    )
  }

  return (
    <div className={isMobileV2 ? 'space-y-5 lg:space-y-6' : 'space-y-6'}>
      {isMobileV2 && hasSelectedHash ? (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => void navigate({ hash: '' }, { replace: true })}
            className="text-brand-800 inline-flex items-center gap-1.5 text-[14px] font-medium"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t('workspace.settings.title')}</span>
          </button>
        </div>
      ) : null}

      <div className={isMobileV2 ? 'hidden' : undefined}>
        <PageHeader
          title={t('workspace.settings.title')}
          description={t('workspace.settings.description', { org: organization.name })}
        />
      </div>

      {!canEdit ? (
        <Alert tone="info" title={t('workspace.settings.viewOnlyTitle')}>
          {t('workspace.settings.viewOnlyBody', {
            role: role
              ? t(`workspace.roles.${role}`, { defaultValue: ROLE_LABELS[role] })
              : 'member',
          })}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div className={isMobileV2 ? 'hidden lg:block' : undefined}>
          <SettingsNav sections={sections} activeId={activeSection} onSelect={selectSection} />
        </div>

        {/* A settings form is read line by line, not scanned across: past about
            720px the label and its control drift apart and the eye loses the
            row it was on. */}
        <div className="min-w-0 max-w-3xl">
          {formError ? (
            <Alert tone="critical" className="mb-6">
              {formError}
            </Alert>
          ) : null}

          {/* One form across General and Regional: they are one row in one
              table, and splitting the save would mean two round trips to change
              a currency and an address. */}
          <form onSubmit={(event) => void onSubmit(event)} noValidate>
            <Section
              id="general"
              isActive={activeSection === 'general'}
              title={t('workspace.settingsGeneral.generalTitle')}
              description={t('workspace.settingsGeneral.generalDesc')}
            >
              <Card>
                <CardHeader
                  title={t('workspace.settingsGeneral.agencyCardTitle')}
                  description={t('workspace.settingsGeneral.agencyCardDesc')}
                />
                <CardBody className="space-y-5">
                  <div className="grid gap-5">
                    <Field
                      label={t('workspace.settingsGeneral.agencyName')}
                      error={errors.name?.message}
                      required
                    >
                      <Input disabled={!canEdit} {...register('name')} />
                    </Field>
                  </div>

                  <div className={showArabicFields ? 'grid gap-5 sm:grid-cols-2' : 'grid gap-5'}>
                    <Field
                      label={t('workspace.settingsGeneral.legalName')}
                      error={errors.legalName?.message}
                      hint={t('workspace.settingsGeneral.legalNameHint')}
                    >
                      <Input disabled={!canEdit} {...register('legalName')} />
                    </Field>

                    {showArabicFields ? (
                      <Field
                        label={t('workspace.settingsGeneral.legalNameAr')}
                        error={errors.nameAr?.message}
                        hint={t('workspace.settingsGeneral.legalNameArHint')}
                      >
                        <Input
                          dir="rtl"
                          placeholder="مثال: العربية الدولية للتجارة والاستثمار ش م م"
                          disabled={!canEdit}
                          {...register('nameAr')}
                        />
                      </Field>
                    ) : null}
                  </div>

                  {hasBilingualAgreement ? (
                    <div className="grid gap-5 sm:max-w-md">
                      <Field
                        label={t('workspace.settingsGeneral.commercialReg')}
                        error={errors.commercialRegistrationNo?.message}
                        hint={t('workspace.settingsGeneral.commercialRegHint')}
                      >
                        <Input disabled={!canEdit} {...register('commercialRegistrationNo')} />
                      </Field>
                    </div>
                  ) : null}

                  <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    <Field
                      label={t('workspace.settingsGeneral.taxIdentifier')}
                      error={errors.taxIdentifier?.message}
                    >
                      <Input disabled={!canEdit} {...register('taxIdentifier')} />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.email')}
                      error={errors.email?.message}
                    >
                      <Input
                        type="email"
                        autoComplete="email"
                        disabled={!canEdit}
                        {...register('email')}
                      />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.phone')}
                      error={errors.phone?.message}
                    >
                      <Input
                        type="tel"
                        autoComplete="tel"
                        disabled={!canEdit}
                        {...register('phone')}
                      />
                    </Field>
                  </div>

                  <Field
                    label={t('workspace.settingsGeneral.website')}
                    error={errors.website?.message}
                    hint={t('workspace.settingsGeneral.websiteHint')}
                    className="sm:max-w-md"
                  >
                    <Input
                      type="url"
                      inputMode="url"
                      autoComplete="url"
                      disabled={!canEdit}
                      {...register('website')}
                    />
                  </Field>
                </CardBody>
              </Card>

              <Card>
                <CardHeader
                  title={t('workspace.settingsGeneral.addressCardTitle')}
                  description={t('workspace.settingsGeneral.addressCardDesc')}
                />
                <CardBody className="space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field
                      label={t('workspace.settingsGeneral.addressLine1')}
                      error={errors.addressLine1?.message}
                    >
                      <Input
                        disabled={!canEdit}
                        autoComplete="address-line1"
                        {...register('addressLine1')}
                      />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.addressLine2')}
                      error={errors.addressLine2?.message}
                    >
                      <Input
                        disabled={!canEdit}
                        autoComplete="address-line2"
                        {...register('addressLine2')}
                      />
                    </Field>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label={t('workspace.settingsGeneral.city')} error={errors.city?.message}>
                      <Input
                        disabled={!canEdit}
                        autoComplete="address-level2"
                        {...register('city')}
                      />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.region')}
                      error={errors.region?.message}
                    >
                      <Input
                        disabled={!canEdit}
                        autoComplete="address-level1"
                        {...register('region')}
                      />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.postalCode')}
                      error={errors.postalCode?.message}
                    >
                      <Input
                        disabled={!canEdit}
                        autoComplete="postal-code"
                        {...register('postalCode')}
                      />
                    </Field>

                    <Field
                      label={t('workspace.settingsGeneral.country')}
                      error={errors.countryCode?.message}
                    >
                      <Select
                        disabled={!canEdit}
                        options={countries}
                        placeholder={t('workspace.settingsGeneral.chooseCountry')}
                        {...register('countryCode')}
                      />
                    </Field>
                  </div>

                  {showArabicFields ? (
                    <Field
                      label={t('workspace.settingsGeneral.addressAr')}
                      error={errors.addressAr?.message}
                      hint={t('workspace.settingsGeneral.addressArHint')}
                    >
                      <Input
                        dir="rtl"
                        placeholder="مثال: روي، مسقط، سلطنة عُمان"
                        disabled={!canEdit}
                        {...register('addressAr')}
                      />
                    </Field>
                  ) : null}
                </CardBody>
              </Card>

              {agencySaveBar}
            </Section>

            <Section
              id="regional"
              isActive={activeSection === 'regional'}
              title={t('workspace.settings.regionalTitle')}
              description={t('workspace.settings.regionalDesc')}
            >
              <Card>
                <CardHeader
                  title={t('workspace.settings.regionalCardTitle')}
                  description={t('workspace.settings.regionalCardDesc')}
                />
                <CardBody className="divide-line divide-y">
                  <Field
                    layout="row"
                    label={t('workspace.settings.defaultCurrency')}
                    error={errors.defaultCurrency?.message}
                    hint={t('workspace.settings.defaultCurrencyHint')}
                    required
                    className="pb-5"
                  >
                    <Select
                      disabled={!canEdit}
                      options={currencies}
                      {...register('defaultCurrency')}
                    />
                  </Field>

                  <Field
                    layout="row"
                    label={t('workspace.settings.timeZone')}
                    error={errors.timeZone?.message}
                    hint={t('workspace.settings.timeZoneHint')}
                    required
                    className="py-5"
                  >
                    <Select disabled={!canEdit} options={timeZones} {...register('timeZone')} />
                  </Field>

                  <Field
                    layout="row"
                    label={t('workspace.settings.language')}
                    error={errors.locale?.message}
                    hint={t('workspace.settings.languageHint')}
                    required
                    className="py-5"
                  >
                    <Select
                      disabled={!canEdit}
                      options={SUPPORTED_LOCALES.map((opt) => ({
                        value: opt.value,
                        label: `${opt.label} (${opt.englishLabel})`,
                      }))}
                      {...register('locale')}
                    />
                  </Field>

                  <Field
                    layout="row"
                    label={t('workspace.settings.dateFormat')}
                    error={errors.dateFormat?.message}
                    hint={t('workspace.settings.dateFormatHint')}
                    required
                    className="py-5"
                  >
                    <Select
                      disabled={!canEdit}
                      options={DATE_FORMAT_OPTIONS.map((opt) => ({
                        value: opt.value,
                        label: opt.label,
                      }))}
                      {...register('dateFormat')}
                    />
                  </Field>

                  <Field
                    layout="row"
                    label={t('workspace.settings.timeFormat')}
                    error={errors.timeFormat?.message}
                    hint={t('workspace.settings.timeFormatHint')}
                    required
                    className="pt-5"
                  >
                    <Select
                      disabled={!canEdit}
                      options={[
                        { value: '24h', label: t('workspace.settings.timeFormat24h') },
                        { value: '12h', label: t('workspace.settings.timeFormat12h') },
                      ]}
                      {...register('timeFormat')}
                    />
                  </Field>
                </CardBody>
              </Card>

              {currencyChanged ? (
                <Alert tone="caution" title={t('workspace.settingsGeneral.currencyChangedTitle')}>
                  {t('workspace.settingsGeneral.currencyChangedBody', {
                    currency: organization.default_currency,
                  })}
                </Alert>
              ) : null}

              {agencySaveBar}
            </Section>
          </form>

          <Section
            id="branding"
            isActive={activeSection === 'branding'}
            title={t('workspace.settingsGeneral.brandingTitle')}
            description={t('workspace.settingsGeneral.brandingDesc')}
          >
            {!hasCustomBranding ? (
              <Alert tone="info">{t('workspace.settingsGeneral.brandingUpgrade')}</Alert>
            ) : null}
            <Card>
              <CardHeader
                title={t('workspace.settingsGeneral.logoCardTitle')}
                description={t('workspace.settingsGeneral.logoCardDesc')}
              />
              <CardBody>
                <LogoUploader organization={organization} canEdit={canEditBranding} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title={t('workspace.settingsGeneral.signatureSealCardTitle')}
                description={t('workspace.settingsGeneral.signatureSealCardDesc')}
              />
              <CardBody>
                <SignatureSealUploader organization={organization} canEdit={canEdit} />
              </CardBody>
            </Card>
          </Section>

          <Section
            id="contract"
            isActive={activeSection === 'contract'}
            title={t('workspace.settingsGeneral.contractTitle')}
            description={t('workspace.settingsGeneral.contractDesc')}
          >
            <ContractTermsSection canEdit={canEdit} onDirtyChange={setIsTermsDirty} />
          </Section>

          <Section
            id="invoices"
            isActive={activeSection === 'invoices'}
            title={t('workspace.settingsGeneral.invoicesTitle')}
            description={t('workspace.settingsGeneral.invoicesDesc')}
          >
            <InvoiceTemplatesSection canEdit={canEdit} onDirtyChange={setIsInvoiceDirty} />
            <ReceiptNumberingCard canEdit={canEdit} />
          </Section>

          {/*
            Personal, and last: everything above this line is the agency's and
            needs an administrator, while this is one person's own choice about
            what they are told.
          */}
          <Section
            id="notifications"
            isActive={activeSection === 'notifications'}
            title="Notifications"
            description={`What ${getAppName()} tells you about in this agency. These preferences are yours alone.`}
          >
            <NotificationPreferences />
          </Section>

          <Section
            id="appearance"
            isActive={activeSection === 'appearance'}
            title="Appearance"
            description="Choose Light or Dark colour mode and switch between four workspace themes. These preferences stay on this device."
          >
            <AppearanceSection />
          </Section>

          {/*
            Last, and about the software rather than the agency. Everything above
            is the agency's own identity; this is the only section that names who
            wrote the product, which is why it sits at the end of the rail.
          */}
          <Section
            id="about"
            isActive={activeSection === 'about'}
            title={`About ${getAppName()}`}
            description="The software itself: what it is, which build you are running, and who made it."
          >
            <AboutSection />
          </Section>
        </div>
      </div>
    </div>
  )
}

interface SectionProps {
  id: SectionId
  isActive: boolean
  title: string
  description: string
  children: ReactNode
}

/**
 * One settings section.
 *
 * Hidden rather than unmounted: an administrator who edits the address, checks
 * which currency is set and comes back should find their edit where they left
 * it, and unmounting a form is the quickest way to lose it.
 */
function Section({ id, isActive, title, description, children }: SectionProps) {
  const isMobileV2 = useIsMobileV2()
  return (
    <section
      id={`settings-${id}`}
      aria-label={title}
      hidden={!isActive}
      className={isActive ? 'space-y-5' : undefined}
    >
      <div className={isMobileV2 ? 'space-y-1 px-0.5' : 'space-y-1'}>
        <h2
          className={
            isMobileV2
              ? 'text-[22px] leading-tight font-bold tracking-[-0.02em] lg:text-[1.0625rem] lg:leading-6 lg:font-semibold lg:tracking-tight'
              : 'text-[1.0625rem] leading-6 font-semibold tracking-tight'
          }
        >
          {title}
        </h2>
        <p
          className={
            isMobileV2
              ? 'text-ink-muted max-w-2xl text-[12.5px] leading-5 lg:text-[0.8125rem]'
              : 'text-ink-muted max-w-2xl text-[0.8125rem] leading-5'
          }
        >
          {description}
        </p>
      </div>

      {children}
    </section>
  )
}

function ReceiptNumberingCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const { data: settings } = useOrganizationSettings()
  const client = useQueryClient()
  const toast = useToast()

  const savedPrefix = settings?.receipt_prefix ?? 'RCP'
  const savedNext = settings?.receipt_number_next ?? 1
  const savedIncludeYear = settings?.receipt_include_year ?? false

  const [prefix, setPrefix] = useState<string | null>(null)
  const [nextRaw, setNextRaw] = useState<string | null>(null)
  const [includeYear, setIncludeYear] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  const currentPrefix = (prefix ?? savedPrefix)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12)
  const parsedNext = Math.max(
    1,
    Math.min(999999, Number.parseInt(nextRaw ?? String(savedNext), 10) || 1),
  )
  const currentIncludeYear = includeYear ?? savedIncludeYear
  const isDirty =
    currentPrefix !== savedPrefix ||
    parsedNext !== savedNext ||
    currentIncludeYear !== savedIncludeYear

  const yearPart = currentIncludeYear ? `${new Date().getFullYear()}-` : ''
  const preview = `${currentPrefix || 'RCP'}-${yearPart}${String(parsedNext).padStart(4, '0')}`

  async function save() {
    setSaving(true)
    try {
      await updateOrganizationSettings(organization.id, {
        receipt_prefix: currentPrefix || 'RCP',
        receipt_number_next: parsedNext,
        receipt_include_year: currentIncludeYear,
      })
      setPrefix(null)
      setNextRaw(null)
      setIncludeYear(null)
      await client.invalidateQueries({ queryKey: queryKeys.organizationSettings(organization.id) })
      toast.success(t('workspace.settingsGeneral.receiptSaved'))
    } catch (error) {
      toast.error('Could not save receipt numbering', toErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardBody className="space-y-4">
        <div>
          <h3 className="text-ink text-sm font-semibold">
            {t('workspace.settingsGeneral.receiptCardTitle')}
          </h3>
          <p className="text-ink-subtle text-xs">
            {t('workspace.settingsGeneral.receiptCardDesc')}{' '}
            <code className="text-ink font-semibold">{preview}</code>
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('workspace.settingsGeneral.receiptPrefix')}
            hint="Letters, digits or hyphens (e.g. RCP, RV)."
          >
            <Input
              disabled={!canEdit}
              maxLength={12}
              value={prefix ?? savedPrefix}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label={t('workspace.settingsGeneral.receiptStartNumber')}>
            <Input
              type="number"
              min={1}
              max={999999}
              disabled={!canEdit}
              value={nextRaw ?? String(savedNext)}
              onChange={(e) => setNextRaw(e.target.value)}
            />
          </Field>
        </div>

        <div className="border-line bg-surface-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-ink text-xs font-medium">
              {t('workspace.extra.peopleAndSettingsUi.includeYearReceipt')}
            </p>
            <p className="text-ink-subtle text-xs">Formats receipts as {preview}.</p>
          </div>
          <Switch
            aria-label={t('workspace.extra.peopleAndSettingsUi.includeYearReceipt')}
            disabled={!canEdit}
            checked={currentIncludeYear}
            onChange={(e) => setIncludeYear(e.target.checked)}
          />
        </div>

        {canEdit && isDirty ? (
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => {
                setPrefix(null)
                setNextRaw(null)
                setIncludeYear(null)
              }}
            >
              {t('common.discard')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={saving}
              onClick={() => void save()}
            >
              {t('workspace.settingsGeneral.saveNumbering')}
            </Button>
          </div>
        ) : null}
      </CardBody>
    </Card>
  )
}
