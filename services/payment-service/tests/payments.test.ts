import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { decide, isExpired, luhnValid, TEST_CARDS } from '../src/payments';

const INTERNAL = 'internal-test-token';
const NOW = new Date('2026-12-15T10:00:00Z');

describe('payment rules', () => {
  it('validates card numbers with Luhn', () => {
    expect(luhnValid(TEST_CARDS.approve)).toBe(true);
    expect(luhnValid(TEST_CARDS.decline)).toBe(true);
    expect(luhnValid('4242424242424241')).toBe(false);
    expect(luhnValid('abcd')).toBe(false);
  });

  it('treats a card as valid through the end of its expiry month', () => {
    expect(isExpired('12/26', NOW)).toBe(false);
    expect(isExpired('11/26', NOW)).toBe(true);
    expect(isExpired('13/30', NOW)).toBe(true);
  });

  it('decides approvals and declines', () => {
    expect(decide({ number: '4242 4242 4242 4242', expiry: '12/30' }, 1000, NOW)).toEqual({ status: 'approved' });
    expect(decide({ number: TEST_CARDS.decline, expiry: '12/30' }, 1000, NOW)).toEqual({
      status: 'declined',
      reason: 'insufficient_funds',
    });
    expect(decide({ number: '4242424242424241', expiry: '12/30' }, 1000, NOW)).toMatchObject({ reason: 'invalid_card_number' });
    expect(decide({ number: TEST_CARDS.approve, expiry: '01/20' }, 1000, NOW)).toMatchObject({ reason: 'card_expired' });
    expect(decide({ number: TEST_CARDS.approve, expiry: '12/30' }, 5_000_000, NOW)).toMatchObject({
      reason: 'amount_limit_exceeded',
    });
  });
});

describe('payment-service API', () => {
  const app = createApp({ internalToken: INTERNAL, now: () => NOW });
  const charge = (card: object, amountCents = 2500) =>
    request(app)
      .post('/payments')
      .set('x-internal-token', INTERNAL)
      .send({ orderRef: randomUUID(), amountCents, card: { expiry: '12/30', cvc: '123', name: 'T', ...card } });

  it('approves and keeps only the last 4 digits', async () => {
    const res = await charge({ number: '4242 4242 4242 4242' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'approved', last4: '4242', amountCents: 2500 });
    expect(JSON.stringify(res.body)).not.toContain('4242424242424242');

    const fetched = await request(app).get(`/payments/${res.body.id}`).set('x-internal-token', INTERNAL);
    expect(fetched.body.id).toBe(res.body.id);
  });

  it('declines the test decline card', async () => {
    const res = await charge({ number: TEST_CARDS.decline });
    expect(res.body).toMatchObject({ status: 'declined', reason: 'insufficient_funds' });
  });

  it('is internal-only and validates input', async () => {
    expect((await request(app).post('/payments').send({})).status).toBe(401);
    const bad = await request(app).post('/payments').set('x-internal-token', INTERNAL).send({ orderRef: 'x', amountCents: -1 });
    expect(bad.status).toBe(400);
    expect((await request(app).get('/payments/pay_missing').set('x-internal-token', INTERNAL)).status).toBe(404);
  });

  it('exposes payment metrics', async () => {
    const res = await request(app).get('/metrics');
    expect(res.text).toContain('payments_total{status="approved"}');
  });
});
