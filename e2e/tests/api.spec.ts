import { expect, test } from '@playwright/test';

test.describe('API gateway', () => {
  test('aggregated health reports every service up', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    for (const svc of ['auth', 'product', 'cart', 'order', 'payment', 'notification']) {
      expect(body.services[svc]?.status, `${svc} should be up`).toBe('up');
    }
  });

  test('catalogue is public', async ({ request }) => {
    const res = await request.get('/api/products');
    expect(res.ok()).toBeTruthy();
    expect((await res.json()).items.length).toBeGreaterThan(0);
  });

  test('cart requires authentication', async ({ request }) => {
    expect((await request.get('/api/cart')).status()).toBe(401);
  });

  test('spoofed identity headers are ignored', async ({ request }) => {
    const res = await request.get('/api/cart', {
      headers: { 'x-user-id': '00000000-0000-0000-0000-000000000001', 'x-internal-token': 'guess' },
    });
    expect(res.status()).toBe(401);
  });

  test('forged session tokens are rejected', async ({ request }) => {
    const unsigned = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.';
    const res = await request.get('/api/auth/me', { headers: { cookie: `ss_token=${unsigned}` } });
    expect(res.status()).toBe(401);
  });

  test('internal routes are not exposed', async ({ request }) => {
    expect((await request.post('/api/payments', { data: {} })).status()).toBe(404);
    expect((await request.post('/api/products', { data: {} })).status()).not.toBe(201);
  });
});
