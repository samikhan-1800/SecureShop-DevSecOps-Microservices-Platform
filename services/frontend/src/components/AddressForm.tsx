'use client';

import type { AddressInput } from '@/lib/types';

const COUNTRIES = ['United States', 'Canada', 'United Kingdom', 'Pakistan', 'Germany', 'France', 'Australia', 'India', 'United Arab Emirates', 'Saudi Arabia'];

/** Controlled address fields shared by checkout and the account page. */
export function AddressFields({
  value,
  errors,
  onChange,
  showLabel = true,
}: {
  value: AddressInput;
  errors: Partial<Record<keyof AddressInput, string>>;
  onChange: (v: AddressInput) => void;
  showLabel?: boolean;
}) {
  const set = (k: keyof AddressInput, v: string | boolean) => onChange({ ...value, [k]: v });
  const field = (k: keyof AddressInput, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, span2 = false) => (
    <label className={`ss-field ${span2 ? 'ss-span-2' : ''}`}>
      <span className="ss-label">{label}</span>
      <input
        className="ss-input"
        value={String(value[k] ?? '')}
        aria-invalid={Boolean(errors[k])}
        data-testid={`address-${k}`}
        onChange={(e) => set(k, e.target.value)}
        {...props}
      />
      {errors[k] && <span className="ss-field__error">{errors[k]}</span>}
    </label>
  );
  return (
    <div className="ss-form-grid">
      {field('fullName', 'Full name', { autoComplete: 'name', maxLength: 80 })}
      {field('phone', 'Phone', { autoComplete: 'tel', inputMode: 'tel', placeholder: '+1 555 0100', maxLength: 32 })}
      {field('line1', 'Street address', { autoComplete: 'address-line1', maxLength: 120 }, true)}
      {field('line2', 'Apartment, suite (optional)', { autoComplete: 'address-line2', maxLength: 120 }, true)}
      {field('city', 'City', { autoComplete: 'address-level2', maxLength: 60 })}
      {field('state', 'State / region', { autoComplete: 'address-level1', maxLength: 60 })}
      {field('postalCode', 'Postal code', { autoComplete: 'postal-code', maxLength: 16 })}
      <label className="ss-field">
        <span className="ss-label">Country</span>
        <input className="ss-input" list="ss-countries" value={value.country} autoComplete="country-name" aria-invalid={Boolean(errors.country)} data-testid="address-country" onChange={(e) => set('country', e.target.value)} />
        <datalist id="ss-countries">
          {COUNTRIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {errors.country && <span className="ss-field__error">{errors.country}</span>}
      </label>
      {showLabel && field('label', 'Save as', { placeholder: 'Home, Work…', maxLength: 30 })}
      {showLabel && (
        <label className="ss-check">
          <input type="checkbox" checked={value.isDefault} onChange={(e) => set('isDefault', e.target.checked)} />
          Use as my default address
        </label>
      )}
    </div>
  );
}

export function AddressBlock({ a }: { a: { fullName: string; phone: string; line1: string; line2?: string | null; city: string; state: string; postalCode: string; country: string } }) {
  return (
    <address className="ss-address">
      <strong>{a.fullName}</strong>
      <span>{a.line1}</span>
      {a.line2 && <span>{a.line2}</span>}
      <span>
        {a.city}, {a.state} {a.postalCode}
      </span>
      <span>{a.country}</span>
      <span className="ss-subtle">{a.phone}</span>
    </address>
  );
}
