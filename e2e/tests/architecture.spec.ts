import { expect, test } from './fixtures';

test('architecture page shows topology, live health and tool links', async ({ page }) => {
  await page.goto('/architecture');
  await expect(page.getByRole('img', { name: /deployment topology/i })).toBeVisible();
  await expect(page.getByTestId('health-status')).toContainText('ok');
  const links = page.getByTestId('tool-link');
  await expect(links).toHaveCount(4);
  for (const path of ['/jenkins/', '/sonarqube/', '/grafana/', '/prometheus/']) {
    await expect(page.locator(`a[data-testid="tool-link"][href$="${path}"]`)).toHaveCount(1);
  }
});
