import { expect, test } from '@playwright/test';

const WIDTHS = [1440, 768, 375];
const SCHEMES = ['light', 'dark'] as const;

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    test(`DM-3 label: shown in demo mode at ${width} px, ${scheme}`, async ({ page }) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await expect(page.getByText('Demo mode', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Nothing may push the page sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(problems).toEqual([]);
      await page.screenshot({ path: `docs/screenshots/setup/home-${width}-${scheme}.png` });
    });
  }
}

test('US-25.1: light and dark follow the device', async ({ page }) => {
  const background = async (scheme: 'light' | 'dark') => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    return page.getByRole('main').evaluate((main) => {
      for (let node: Element | null = main; node; node = node.parentElement) {
        const color = getComputedStyle(node).backgroundColor;
        if (color !== 'rgba(0, 0, 0, 0)') return color;
      }
      return 'none';
    });
  };
  expect(await background('light')).not.toBe(await background('dark'));
});

test('DM-3 label: absent in claude mode', async ({ page }) => {
  await page.goto('http://localhost:3101/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Demo mode')).toHaveCount(0);
});

test('US-25.1: the keyboard reaches the content and the home link', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip/i })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Folio' })).toBeFocused();
});
