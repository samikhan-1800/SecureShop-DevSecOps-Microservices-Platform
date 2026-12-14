import { expect, test } from './fixtures';

test.describe('Storefront', () => {
  test('shows the catalogue with search and filters', async ({ page }) => {
    await page.goto('/');
    const cards = page.getByTestId('product-card');
    await expect(cards.first()).toBeVisible();
    const total = await cards.count();
    expect(total).toBeGreaterThan(3);

    await page.getByTestId('search').fill('zzzz-no-such-product');
    await expect(page.getByTestId('catalog-empty')).toBeVisible();

    await page.getByTestId('search').fill('');
    await expect(cards).toHaveCount(total);
  });

  test('opens a product page', async ({ page }) => {
    await page.goto('/');
    const first = page.getByTestId('product-card').first();
    const name = (await first.locator('.ss-product__name').innerText()).trim();
    await first.locator('.ss-product__name').click();
    await expect(page.getByTestId('product-name')).toHaveText(name);
  });

  test('anonymous add-to-cart redirects to sign in', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('add-to-cart').first().click();
    await expect(page).toHaveURL(/\/login\?next=/);
  });

  test('sends security headers', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.headers()['x-frame-options']).toBe('DENY');
    expect(res?.headers()['x-content-type-options']).toBe('nosniff');
  });
});
