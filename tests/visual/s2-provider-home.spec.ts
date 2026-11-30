import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const evidenceDir = path.join(process.cwd(), 'docs', 'evidence', 's2-provider-home');

test.beforeAll(() => {
  if (!fs.existsSync(evidenceDir)) {
    fs.mkdirSync(evidenceDir, { recursive: true });
  }
});

test.describe('S2 Provider Home Visual Evidence Capture (§6.2 & §10.4)', () => {
  test('Capture English LTR view', async ({ page }, testInfo) => {
    await page.goto('/clinic');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000); // Allow data and animations to settle

    const isMobile = testInfo.project.name.includes('mobile');
    const filename = isMobile ? 'mobile-en.png' : 'desktop-en.png';
    const filePath = path.join(evidenceDir, filename);

    await page.screenshot({ path: filePath, fullPage: true });
  });

  test('Capture Arabic RTL view', async ({ page }, testInfo) => {
    await page.goto('/clinic');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);

    // Open Doctor menu and click Language to switch to Arabic (RTL)
    const doctorMenuBtn = page.getByRole('button', { name: /dr\. tarek/i });
    if (await doctorMenuBtn.isVisible()) {
      await doctorMenuBtn.click();
      await page.waitForTimeout(300);

      const langBtn = page.getByRole('menuitem', { name: /language|اللغة/i });
      if (await langBtn.isVisible()) {
        await langBtn.click();
        await page.waitForTimeout(500);
      }
    }

    const isMobile = testInfo.project.name.includes('mobile');
    const filename = isMobile ? 'mobile-ar.png' : 'desktop-ar.png';
    const filePath = path.join(evidenceDir, filename);

    await page.screenshot({ path: filePath, fullPage: true });
  });

  test('Capture Filtered Search view', async ({ page }, testInfo) => {
    if (testInfo.project.name.includes('mobile')) return; // Desktop only

    await page.goto('/clinic');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);

    const searchInput = page.getByPlaceholder(/search patients/i);
    await searchInput.fill('Mostafa');
    await page.waitForTimeout(800);

    const filePath = path.join(evidenceDir, 'desktop-search-filter.png');
    await page.screenshot({ path: filePath, fullPage: true });
  });
});
