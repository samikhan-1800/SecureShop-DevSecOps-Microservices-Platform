/** Pure payment rules (mock sandbox processor) - easy to unit test. */

export const TEST_CARDS = {
  approve: '4242424242424242',
  decline: '4000000000000002',
} as const;

export const MAX_AMOUNT_CENTS = 1_000_000;

export function luhnValid(digits: string): boolean {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function isExpired(expiry: string, now = new Date()): boolean {
  const [mm, yy] = expiry.split('/').map(Number);
  if (!mm || mm < 1 || mm > 12 || Number.isNaN(yy)) return true;
  // Valid through the last day of the expiry month.
  const endOfMonth = new Date(Date.UTC(2000 + yy, mm, 1));
  return now.getTime() >= endOfMonth.getTime();
}

export type Decision = { status: 'approved' } | { status: 'declined'; reason: string };

export function decide(card: { number: string; expiry: string }, amountCents: number, now = new Date()): Decision {
  const digits = card.number.replace(/[\s-]/g, '');
  if (!luhnValid(digits)) return { status: 'declined', reason: 'invalid_card_number' };
  if (isExpired(card.expiry, now)) return { status: 'declined', reason: 'card_expired' };
  if (digits === TEST_CARDS.decline) return { status: 'declined', reason: 'insufficient_funds' };
  if (amountCents > MAX_AMOUNT_CENTS) return { status: 'declined', reason: 'amount_limit_exceeded' };
  return { status: 'approved' };
}
