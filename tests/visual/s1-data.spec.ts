import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const evidenceDir = path.join(process.cwd(), 'docs', 'evidence', 's1-domain-core');

test.beforeAll(() => {
  if (!fs.existsSync(evidenceDir)) {
    fs.mkdirSync(evidenceDir, { recursive: true });
  }
});

test.describe('S1 Dev Data Inspector Visual Evidence', () => {
  test('Capture /dev/data Desktop View', async ({ page }) => {
    await page.goto('/dev/data');
    await page.waitForLoadState('networkidle');

    const filePath = path.join(evidenceDir, 'dev-data-desktop.png');
    await page.screenshot({ path: filePath, fullPage: true });
  });

  test('Capture /dev/data Mobile View', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dev/data');
    await page.waitForLoadState('networkidle');

    const filePath = path.join(evidenceDir, 'dev-data-mobile.png');
    await page.screenshot({ path: filePath, fullPage: true });
  });
});
