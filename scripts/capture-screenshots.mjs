// Captures README screenshots with the locally installed Chrome.
//
// Runs against a dev server, drives the real UI so the shots show real state,
// and writes PNGs into docs/screenshots. Uses puppeteer-core: no bundled
// browser download, the system Chrome is reused.

import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.APP_URL ?? 'http://localhost:5173/';
const OUT = 'docs/screenshots';

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2 },
};

async function waitForApp(page) {
  await page.waitForFunction(
    () => document.querySelector('.sidenav') !== null,
    { timeout: 20000 },
  );
  await new Promise((r) => setTimeout(r, 400));
}

async function clickByText(page, text) {
  const handle = await page.evaluateHandle((label) => {
    const nodes = [...document.querySelectorAll('button')];
    return nodes.find((n) => n.textContent?.includes(label)) ?? null;
  }, text);
  const element = handle.asElement();
  if (!element) throw new Error(`Button not found: ${text}`);
  await element.click();
  await new Promise((r) => setTimeout(r, 500));
}

async function main() {
  await mkdir(OUT, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=ru-RU'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport(VIEWPORTS.desktop);
    await page.goto(BASE, { waitUntil: 'networkidle0' });
    await waitForApp(page);

    // Build up some state so the screens are not empty: restock, sell, simulate.
    await clickByText(page, 'Докупить дефицит');
    await page.evaluate(() => {
      const input = [...document.querySelectorAll('input[type="number"]')]
        .find((i) => i.value === '7');
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, '20');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await clickByText(page, 'Запустить симуляцию');
    await new Promise((r) => setTimeout(r, 1200));

    // Let the toasts expire so they do not cover the UI.
    await new Promise((r) => setTimeout(r, 4500));

    const shots = [
      ['dashboard', 'Обзор', '01-dashboard.png'],
      ['inventory', 'Инвентарь', '02-inventory.png'],
      ['operations', 'Операции', '03-operations.png'],
      ['finance', 'Финансы', '04-finance.png'],
      ['automation', 'Автоматизация', '05-automation.png'],
      ['adaptation', 'Адаптация спроса', '06-adaptation.png'],
      ['progression', 'Развитие', '07-progression.png'],
      ['reconcile', 'Сверка', '08-reconcile.png'],
    ];

    for (const [, label, file] of shots) {
      await clickByText(page, label);
      await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
      console.log(`saved ${file}`);
    }

    // Narrow screen: the dashboard with the shop scene.
    await clickByText(page, 'Обзор');
    await page.setViewport(VIEWPORTS.mobile);
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${OUT}/09-mobile-dashboard.png`, fullPage: true });
    console.log('saved 09-mobile-dashboard.png');

    await page.setViewport(VIEWPORTS.desktop);
    await new Promise((r) => setTimeout(r, 400));
    await clickByText(page, 'Инвентарь');
    await page.screenshot({ path: `${OUT}/10-inventory-table.png`, clip: {
      x: 210, y: 300, width: 1220, height: 560,
    } });
    console.log('saved 10-inventory-table.png');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});