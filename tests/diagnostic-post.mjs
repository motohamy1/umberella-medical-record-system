import { chromium } from '@playwright/test';

async function test() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', msg => console.log('PAGE LOG:', msg.type(), msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err));
  page.on('request', req => {
    if (req.method() === 'POST') {
      console.log('POST REQUEST:', req.url(), req.headers()['next-action']);
    }
  });
  page.on('response', async res => {
    if (res.request().method() === 'POST') {
      console.log('POST RESPONSE:', res.status(), res.url());
      try {
        const text = await res.text();
        console.log('RESPONSE BODY:', text.slice(0, 200));
      } catch (e) {
        console.log('Could not read body:', e.message);
      }
    }
  });
  page.on('requestfailed', req => console.log('REQUEST FAILED:', req.url(), req.failure()?.errorText));

  console.log('Navigating to http://localhost:3000/clinic...');
  await page.goto('http://localhost:3000/clinic');
  await page.waitForTimeout(3000);

  await browser.close();
}

test().catch(console.error);
