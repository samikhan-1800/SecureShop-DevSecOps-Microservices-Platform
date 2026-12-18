import { expect, test } from './fixtures';

/**
 * The admin console runs on a separate node and Elastic IP (ADMIN_URL). These
 * checks need no credentials: they prove the isolation and the access control.
 */
const ADMIN_URL = (process.env.ADMIN_URL ?? '').replace(/\/$/, '');

test('the storefront address never serves the admin API', async ({ request }) => {
  for (const path of ['/api/admin/users', '/api/admin/orders', '/api/admin/overview']) {
    expect((await request.get(path)).status()).toBe(404);
  }
});

test.describe('admin console', () => {
  test.skip(!/^https?:\/\//.test(ADMIN_URL), 'ADMIN_URL not set');

  test('admin API requires an admin session', async ({ request }) => {
    expect((await request.get(`${ADMIN_URL}/api/admin/overview`)).status()).toBe(401);
    expect((await request.get(`${ADMIN_URL}/api/admin/users`)).status()).toBe(401);
    const login = await request.post(`${ADMIN_URL}/api/auth/login`, {
      data: { email: 'nobody@example.test', password: 'definitely-wrong' },
    });
    expect(login.status()).toBe(401);
  });

  test('sign-in page loads and refuses bad credentials', async ({ page }) => {
    await page.goto(`${ADMIN_URL}/`);
    await expect(page).toHaveURL(/\/login/);
    await page.locator('#email').fill('nobody@example.test');
    await page.locator('#password').fill('definitely-wrong');
    await page.getByTestId('admin-login-submit').click();
    await expect(page.getByTestId('admin-login-error')).toBeVisible();
  });
});
