import { test as base, expect } from '@playwright/test';

/** Every page test starts with the first-visit splash already dismissed. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => sessionStorage.setItem('ss-splash-seen', '1'));
    await use(page);
  },
});

export { expect };

export function uniqueUser() {
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  return { name: 'E2E Shopper', email: `e2e-${id}@example.test`, password: `E2e-pass-${id}` };
}
