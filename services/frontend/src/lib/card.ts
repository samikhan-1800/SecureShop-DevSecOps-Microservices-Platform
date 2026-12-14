/** Checkout form helpers (pure, unit-tested). Card data never leaves the request to the gateway. */

export const TEST_CARD = '4242 4242 4242 4242';
export const DECLINE_CARD = '4000 0000 0000 0002';

/** "4242424242424242" -> "4242 4242 4242 4242" (max 19 digits). */
export function formatCardNumber(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** "1230" -> "12/30" while typing. */
export function formatExpiry(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export function cardBrand(number: string): 'visa' | 'mastercard' | 'amex' | 'card' {
  const d = number.replace(/\D/g, '');
  if (/^4/.test(d)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'mastercard';
  if (/^3[47]/.test(d)) return 'amex';
  return 'card';
}

export interface CardForm {
  number: string;
  expiry: string;
  cvc: string;
  name: string;
}

export function validateCard(card: CardForm): Partial<Record<keyof CardForm, string>> {
  const errors: Partial<Record<keyof CardForm, string>> = {};
  const digits = card.number.replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) errors.number = 'Enter a valid card number';
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry)) errors.expiry = 'Use MM/YY';
  if (!/^\d{3,4}$/.test(card.cvc)) errors.cvc = '3 or 4 digits';
  if (!card.name.trim()) errors.name = 'Name on card is required';
  return errors;
}
