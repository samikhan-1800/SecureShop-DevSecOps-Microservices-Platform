import { expect, test, uniqueUser } from './fixtures';

test('sign up, add to cart, check out and see the order', async ({ page }) => {
  const user = uniqueUser();

  await page.goto('/signup');
  await page.getByTestId('auth-name').fill(user.name);
  await page.getByTestId('auth-email').fill(user.email);
  await page.getByTestId('auth-password').fill(user.password);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('user-avatar')).toBeVisible();

  // The session cookie must never be readable from JavaScript.
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === 'ss_token');
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Strict');

  await page.getByTestId('add-to-cart').first().click();
  await expect(page.getByTestId('toast')).toBeVisible();
  await expect(page.getByTestId('cart-count')).toHaveText('1');

  await page.getByTestId('cart-link').click();
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await page.getByTestId('checkout').click();

  // A declined card must fail cleanly...
  await page.getByTestId('card-number').fill('4000000000000002');
  await page.getByTestId('card-expiry').fill('1230');
  await page.getByTestId('card-cvc').fill('123');
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('checkout-error')).toBeVisible();

  // ...and the test card must succeed.
  await page.getByTestId('card-number').fill('4242424242424242');
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('order-success')).toBeVisible();
  const orderId = (await page.getByTestId('order-id').innerText()).trim();

  await page.goto('/orders');
  await expect(page.getByTestId('order-row').filter({ hasText: orderId })).toContainText('Paid');

  await page.goto('/cart');
  await expect(page.getByTestId('cart-empty')).toBeVisible();

  await page.getByTestId('logout').click();
  await expect(page.getByTestId('login-link')).toBeVisible();
});

test('wrong password is refused', async ({ page }) => {
  await page.goto('/login');
  await page.getByTestId('auth-email').fill('nobody@example.test');
  await page.getByTestId('auth-password').fill('definitely-wrong');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toBeVisible();
});
