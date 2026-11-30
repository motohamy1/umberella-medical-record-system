import { chromium } from '@playwright/test';

async function test() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', msg => console.log('PAGE LOG:', msg.type(), msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err));
  page.on('requestfailed', req => console.log('REQUEST FAILED:', req.url(), req.failure()?.errorText));

  console.log('Navigating to http://localhost:3000/clinic...');
  await page.goto('http://localhost:3000/clinic', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  console.log('Taking screenshot 1...');
  await page.screenshot({ path: 'clinic-step1.png' });

  console.log('Finding Add button...');
  const addBtn = page.getByRole('button', { name: 'Add' });
  const isVisible = await addBtn.isVisible();
  console.log('Add button visible:', isVisible);

  console.log('Clicking Add button...');
  await addBtn.click();
  await page.waitForTimeout(1000);

  console.log('Taking screenshot 2 after click...');
  await page.screenshot({ path: 'clinic-step2.png' });

  const dialog = page.getByRole('dialog');
  const dialogVisible = await dialog.isVisible();
  console.log('Dialog visible:', dialogVisible);

  await browser.close();
}

test().catch(console.error);
