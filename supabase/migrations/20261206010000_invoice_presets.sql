-- Agency invoice template preset, invoice numbering & default PDF remittance settings
-- Allows agencies to pick a standardized PDF invoice layout, configure invoice
-- & credit-note numbering prefixes, starting sequence, and payment/footer wording.

ALTER TABLE public.organization_settings
  ADD COLUMN IF NOT EXISTS invoice_preset text NOT NULL DEFAULT 'minimal',
  ADD COLUMN IF NOT EXISTS invoice_payment_details text,
  ADD COLUMN IF NOT EXISTS invoice_footer text,
  ADD COLUMN IF NOT EXISTS invoice_number_prefix text NOT NULL DEFAULT 'INV',
  ADD COLUMN IF NOT EXISTS credit_note_prefix text NOT NULL DEFAULT 'CN',
  ADD COLUMN IF NOT EXISTS invoice_number_next integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS invoice_number_include_year boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'organization_settings_invoice_preset_check'
  ) THEN
    ALTER TABLE public.organization_settings
      ADD CONSTRAINT organization_settings_invoice_preset_check
      CHECK (invoice_preset IN ('classic', 'modern', 'minimal', 'executive'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'organization_settings_invoice_prefix_check'
  ) THEN
    ALTER TABLE public.organization_settings
      ADD CONSTRAINT organization_settings_invoice_prefix_check
      CHECK (invoice_number_prefix ~ '^[A-Z0-9-]{1,12}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'organization_settings_credit_note_prefix_check'
  ) THEN
    ALTER TABLE public.organization_settings
      ADD CONSTRAINT organization_settings_credit_note_prefix_check
      CHECK (credit_note_prefix ~ '^[A-Z0-9-]{1,12}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'organization_settings_invoice_next_check'
  ) THEN
    ALTER TABLE public.organization_settings
      ADD CONSTRAINT organization_settings_invoice_next_check
      CHECK (invoice_number_next >= 1);
  END IF;
END
$$;
