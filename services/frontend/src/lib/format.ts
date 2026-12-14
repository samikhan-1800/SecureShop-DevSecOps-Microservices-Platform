const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatPrice(cents: number): string {
  return money.format(cents / 100);
}

export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function pluralize(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PAID: 'Paid',
  PENDING: 'Processing',
  PAYMENT_FAILED: 'Payment failed',
};

/** Human message for API error codes returned by the gateway/services. */
export function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    invalid_credentials: 'That e-mail and password do not match.',
    email_taken: 'An account with this e-mail already exists.',
    validation_error: 'Please check the highlighted fields.',
    rate_limited: 'Too many attempts. Please wait a minute and try again.',
    authentication_required: 'Please sign in to continue.',
    cart_empty: 'Your cart is empty.',
    payment_declined: 'Your payment was declined.',
    insufficient_funds: 'The card was declined (insufficient funds).',
    card_expired: 'This card has expired.',
    invalid_card_number: 'That card number is not valid.',
    upstream_unavailable: 'The service is temporarily unavailable. Please try again.',
  };
  return messages[code] ?? 'Something went wrong. Please try again.';
}
