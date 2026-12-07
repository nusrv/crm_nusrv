'use client';
import {
  INVOICE_VISIBILITY_KEYS,
  OFFICIAL_PRINT_REQUIRED,
  effectiveInvoiceVisibility,
  type InvoiceVisibility,
} from '@cp/shared';
const labels: Record<string, string> = {
  logo: 'Logo',
  nameEn: 'English / legal name',
  nameAr: 'Arabic name',
  address: 'Address',
  country: 'Country',
  taxNumber: 'Tax / National number',
  phone: 'Phone',
  fax: 'Fax',
  email: 'Email',
  website: 'Website',
  bankName: 'Bank name',
  bankBranch: 'Bank branch',
  swift: 'SWIFT',
  jodBank: 'JOD account / IBAN',
  usdBank: 'USD account / IBAN',
  eurBank: 'EUR account / IBAN',
};
export function InvoiceVisibilityEditor({
  value,
  onChange,
  readOnly = false,
}: {
  value: InvoiceVisibility;
  onChange: (v: InvoiceVisibility) => void;
  readOnly?: boolean;
}) {
  // Both printable drafts and final invoices use the same required identity fields.
  const shown = effectiveInvoiceVisibility(value, true);
  return (
    <fieldset className="branding-visibility">
      <legend>Optional printed fields</legend>
      {INVOICE_VISIBILITY_KEYS.filter(k => !(OFFICIAL_PRINT_REQUIRED as readonly string[]).includes(k)).map((k) => {
        return (
          <label key={k}>
            <input
              type="checkbox"
              checked={shown[k]}
              disabled={readOnly}
              onChange={(e) => onChange({ ...value, [k]: e.target.checked })}
            />
            {labels[k]}
          </label>
        );
      })}
    </fieldset>
  );
}
