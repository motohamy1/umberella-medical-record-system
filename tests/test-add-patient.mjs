import { chromium } from '@playwright/test';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const logs = [];
  page.on('console', msg => logs.push({ type: msg.type(), text: msg.text() }));
  page.on('pageerror', err => logs.push({ type: 'error', text: err.toString() }));
  
  await page.goto('http://localhost:3000/clinic');
  await page.getByRole('button', { name: 'Add' }).first().click();
  await page.waitForTimeout(300);
  
  const saveBtn = page.getByRole('button', { name: 'Save Patient' });
  
  await page.fill('input[name="name"]', 'Test Patient');
  await page.fill('input[name="age"]', '45');
  await page.fill('input[name="dateOfBirth"]', '1980-05-15');
  await page.fill('input[name="phone"]', '+20 100 123 4567');
  await page.fill('input[name="primaryConcern"]', 'Hypertension follow-up');
  
  await saveBtn.click();
  await page.waitForTimeout(1000);
  
  const dialogVisible = await page.getByRole('dialog').isVisible();
  console.log('Dialog visible after fill and save?', dialogVisible);
  console.log('Patient cards on page:', await page.locator('h3').allTextContents());
  console.log('Console logs:', logs);
  await browser.close();
}

main().catch(console.error);
