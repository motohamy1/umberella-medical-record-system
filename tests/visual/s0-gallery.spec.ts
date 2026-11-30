import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const evidenceDir = path.join(process.cwd(), 'docs', 'evidence', 's0-foundation');

test.beforeAll(() => {
  if (!fs.existsSync(evidenceDir)) {
    fs.mkdirSync(evidenceDir, { recursive: true });
  }
});

test.describe('S0 Gallery Evidence Capture', () => {
  test('Capture English LTR view', async ({ page }, testInfo) => {
    await page.goto('/dev/gallery');
    await page.waitForLoadState('networkidle');

    const isMobile = testInfo.project.name.includes('mobile');
    const filename = isMobile ? 'mobile-en.png' : 'desktop-en.png';
    const filePath = path.join(evidenceDir, filename);

    await page.screenshot({ path: filePath, fullPage: false });
  });

  test('Capture Arabic RTL view', async ({ page }, testInfo) => {
    await page.goto('/dev/gallery');
    await page.waitForLoadState('networkidle');

    // Toggle to Arabic (RTL)
    const toggleButton = page.getByRole('button', { name: /العربية/i });
    if (await toggleButton.isVisible()) {
      await toggleButton.click();
      await page.waitForTimeout(300);
    }

    const isMobile = testInfo.project.name.includes('mobile');
    const filename = isMobile ? 'mobile-ar.png' : 'desktop-ar.png';
    const filePath = path.join(evidenceDir, filename);

    await page.screenshot({ path: filePath, fullPage: false });
  });
});
