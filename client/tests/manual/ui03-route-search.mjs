// Manual walkthrough of the Explore route search (UI-03, UC-02 → UC-03).
//
// Usage (from the client folder, with `npm run dev` already running at the repo root):
//   node tests/manual/ui03-route-search.mjs            # visible browser, fake place search
//   node tests/manual/ui03-route-search.mjs --live     # real Nominatim (results vary)
//   node tests/manual/ui03-route-search.mjs --headless # no window, faster
//   node tests/manual/ui03-route-search.mjs --no-reserve  # stop before creating a reservation
//
// One-time setup:  npm i -D playwright   then   npx playwright install chromium
// Screenshots go to tests/manual/screenshots/. Exit code 1 if any check fails.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const args = new Set(process.argv.slice(2));
const LIVE = args.has('--live');
const HEADLESS = args.has('--headless');
const RESERVE = !args.has('--no-reserve');
const BASE = process.env.APP_URL ?? 'http://localhost:5173';
const API = process.env.API_URL ?? 'http://localhost:4000';
const SHOTS = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
mkdirSync(SHOTS, { recursive: true });

// --- fake Nominatim (used unless --live) ------------------------------------------------------
const place = (id, name, road, suburb, district, lat, lon) => ({
  place_id: id, name, display_name: name, lat: String(lat), lon: String(lon), address: { road, suburb, city_district: district },
});
const LIBRARIES = [
  place(1, 'Thư viện Trung tâm ĐHQG-HCM', 'Khu phố 6', 'Linh Trung', 'Thủ Đức', 10.8781, 106.8016),
  place(2, 'Thư viện Trường ĐH Bách Khoa', 'Lý Thường Kiệt', 'Phường 14', 'Quận 10', 10.773, 106.6595),
  place(3, 'Thư viện Tổng hợp TP.HCM', 'Lý Tự Trọng', 'Bến Thành', 'Quận 1', 10.776, 106.6955),
  place(4, 'Trung tâm Học liệu – BK cơ sở 2', 'Đông Hòa', 'Dĩ An', 'Bình Dương', 10.8806, 106.8054),
  place(5, 'Thư viện Quận 10', '3 Tháng 2', 'Phường 12', 'Quận 10', 10.768, 106.666),
  place(6, 'Thư viện Khoa học Xã hội', 'Lý Chính Thắng', 'Võ Thị Sáu', 'Quận 3', 10.783, 106.687),
  place(7, 'Thư viện Đại học Sư phạm', 'An Dương Vương', 'Phường 4', 'Quận 5', 10.761, 106.682),
  place(8, 'Thư viện Đại học Kinh tế', 'Nguyễn Đình Chiểu', 'Phường 6', 'Quận 3', 10.783, 106.695),
];
// Typing gives no suggestion; only the Search button's looser query "thu vien trung" finds places.
const fakeNominatim = (q, limit) => (limit === '8' && q === 'thu vien trung' ? LIBRARIES : []);

// --- tiny check/report helpers -----------------------------------------------------------------
let failed = 0;
let step = 0;
function check(ok, label, detail = '') {
  if (!ok) failed += 1;
  console.log(`  ${ok ? '\x1b[32m✓' : '\x1b[31m✗'}\x1b[0m ${label}${!ok && detail ? `  → ${detail}` : ''}`);
}
async function section(page, title) {
  step += 1;
  console.log(`\n${step}. ${title}`);
}
async function shot(page, name) {
  await page.screenshot({ path: join(SHOTS, `${String(step).padStart(2, '0')}-${name}.png`) });
}
const text = (loc) => loc.innerText().catch(() => '');

async function main() {
  for (const [name, url] of [['client', BASE], ['server', `${API}/api/v1/hubs`]]) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (!ok) {
      console.error(`Cannot reach the ${name} at ${url}. Run "npm run dev" in the repo root first.`);
      process.exit(2);
    }
  }

  const browser = await chromium.launch({ headless: HEADLESS, slowMo: HEADLESS ? 0 : 250 });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  if (!LIVE) {
    await page.route('https://nominatim.openstreetmap.org/**', (route) => {
      const u = new URL(route.request().url());
      const body = fakeNominatim(u.searchParams.get('q'), u.searchParams.get('limit'));
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
  }
  console.log(`Explore route search — ${LIVE ? 'live Nominatim' : 'fake place search'} — ${BASE}`);

  // 1. Login ------------------------------------------------------------------------------------
  await section(page, 'Log in as the demo student');
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.removeItem('emh.recentDestinations');
  });
  await page.getByLabel('UNIVERSITY EMAIL').fill('student@hcmut.edu.vn');
  await page.getByLabel('PASSWORD').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/student/search', { timeout: 10000 }).catch(() => {});
  check(page.url().endsWith('/student/search'), 'lands on Explore', page.url());
  const start = page.getByRole('combobox', { name: 'Start point' });
  const dest = page.getByRole('combobox', { name: 'Destination' });
  await start.waitFor({ timeout: 5000 }).catch(() => {});
  await page.getByText('Set a start point and a destination').waitFor({ timeout: 5000 }).catch(() => {});
  check(await start.isVisible(), 'start point field is shown');
  check(await dest.isVisible(), 'destination field is shown');
  check(await page.getByText('Set a start point and a destination').isVisible(), 'empty sheet asks for both points');
  await shot(page, 'empty');

  // 2. Start point → pickup hubs ------------------------------------------------------------------
  await section(page, 'Start point: pick a hub from the suggestions');
  await start.fill('Campus Core');
  const startOption = page.getByRole('option').filter({ hasText: 'Campus Core Hub' }).first();
  await startOption.waitFor({ timeout: 5000 }).catch(() => {});
  check(await startOption.isVisible(), 'hub name is suggested while typing');
  await startOption.click();
  await page.waitForTimeout(800);
  check((await text(page.locator('h2').first())).includes('Hubs near Campus Core Hub'), 'sheet title is "Hubs near Campus Core Hub"');
  const pickupTab = page.getByRole('button', { name: /Pick up/ });
  check((await pickupTab.getAttribute('class'))?.includes('bg-hub-primary'), 'Pick up tab is active');
  const firstCard = page.locator('article').first();
  check((await text(firstCard)).includes('Campus Core Hub'), 'nearest pickup hub is listed first');
  await shot(page, 'pickup');

  // 3. No results ---------------------------------------------------------------------------
  // Runs before a destination is chosen: clearing the field later would also clear the destination.
  await section(page, 'Nonsense text + Enter shows "No places found"');
  await dest.fill('xyz abc 123');
  await dest.press('Enter');
  const none = page.getByText('No places found for “xyz abc 123”');
  await none.waitFor({ timeout: 10000 }).catch(() => {});
  check(await none.isVisible(), '"No places found" message is shown');
  await shot(page, 'no-results');
  await page.keyboard.press('Escape');

  // 4. Destination: no suggestion → Search button ---------------------------------------------
  await section(page, 'Destination: typing finds nothing, the Search button lists similar places');
  await dest.fill('thư viện trung tâm abc');
  await page.waitForTimeout(1200);
  if (!LIVE) check(await page.getByText('No suggestions. Tap Search').isVisible(), 'hint tells the student to tap Search');
  await shot(page, 'no-suggestion');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const resultsHeader = page.getByText(/Results for “|No places found for “/);
  await resultsHeader.first().waitFor({ timeout: 10000 }).catch(() => {});
  check(await resultsHeader.first().isVisible(), 'results panel opens');
  if (!LIVE) {
    check(await page.getByText('No exact match — showing the closest places').isVisible(), '"No exact match" note is shown');
    check((await page.getByRole('option').count()) === 8, '8 closest places are listed', `${await page.getByRole('option').count()} rows`);
    const box = await page.getByRole('listbox').boundingBox();
    check(Math.round(box?.width ?? 0) === 343, 'panel is 343px wide like Figma', `${box?.width}px`);
    check(!(await page.getByRole('option').filter({ hasText: 'Hub ·' }).count()), 'no hub is matched just because of "thu" in "Thường"');
  }
  await shot(page, 'search-results');

  // 5. Pick a result → drop-off hubs ------------------------------------------------------------
  await section(page, 'Choose a place → drop-off hubs near it');
  const firstResult = page.getByRole('option').first();
  const chosenName = (await text(firstResult)).split('\n')[0];
  if (await firstResult.isVisible()) await firstResult.click();
  await page.waitForTimeout(1000);
  const dropTab = page.getByRole('button', { name: /Drop off/ }).first();
  check((await dropTab.getAttribute('class'))?.includes('bg-hub-primary'), 'Drop off tab is active');
  check((await dest.inputValue()) === chosenName, `destination field shows "${chosenName}"`, await dest.inputValue());
  check((await page.getByRole('button', { name: 'Drop off here ✓' }).count()) === 1, 'nearest hub is the default drop-off');
  await shot(page, 'dropoff');

  // 6. Choose another drop-off hub ------------------------------------------------------------
  await section(page, 'Choose a different drop-off hub');
  const other = page.locator('article').filter({ has: page.getByRole('button', { name: 'Drop off here', exact: true }) }).first();
  let dropoffName = (await text(page.locator('article').first().locator('h3'))) || '';
  if (await other.count()) {
    dropoffName = await text(other.locator('h3'));
    await other.getByRole('button', { name: 'Drop off here', exact: true }).click();
    await page.waitForTimeout(300);
    const picked = page.locator('article').filter({ has: page.getByRole('heading', { name: dropoffName, exact: true }) });
    check((await text(picked)).includes('Drop off here ✓'), `"${dropoffName}" is now the drop-off`);
    const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem('emh.dropoffHub') ?? 'null'));
    check(saved?.name === dropoffName, 'choice is saved for the reservation screen', JSON.stringify(saved));
  } else {
    check(true, 'only one hub near the destination — nothing else to pick');
  }
  await shot(page, 'dropoff-picked');

  // 7. Swap -----------------------------------------------------------------------------------
  await section(page, 'Swap start and destination, then swap back');
  const before = [await start.inputValue(), await dest.inputValue()];
  await page.getByRole('button', { name: 'Swap start point and destination' }).click();
  await page.waitForTimeout(800);
  check((await start.inputValue()) === before[1] && (await dest.inputValue()) === before[0], 'the two fields swap');
  await shot(page, 'swapped');
  await page.getByRole('button', { name: 'Swap start point and destination' }).click();
  await page.waitForTimeout(800);
  // Swapping clears the drop-off choice; pick it again for the reservation step.
  await dropTab.click();
  await page.waitForTimeout(800);
  const again = page.locator('article').filter({ hasText: dropoffName }).first();
  if (await again.getByRole('button', { name: 'Drop off here', exact: true }).count()) {
    await again.getByRole('button', { name: 'Drop off here', exact: true }).click();
  }

  // 8. Reserve with the chosen drop-off ---------------------------------------------------------
  await section(page, 'Reserve from a pickup hub — UI-04 uses the chosen drop-off hub');
  await pickupTab.click();
  await page.waitForTimeout(800);
  await page.locator('article').first().getByRole('button', { name: 'Reserve' }).click();
  await page.waitForURL('**/student/hub/**', { timeout: 5000 }).catch(() => {});
  check(page.url().includes('/student/hub/'), 'opens the pickup hub detail');
  const view = page.getByRole('button', { name: 'View' }).first();
  await view.waitFor({ timeout: 5000 }).catch(() => {});
  if (await view.isVisible()) {
    await view.click();
    await page.waitForURL('**/student/vehicle/**', { timeout: 5000 }).catch(() => {});
    await page.getByText('Destination hub').waitFor({ timeout: 5000 }).catch(() => {});
    const destSection = page.locator('section').filter({ hasText: 'Destination hub' });
    check((await text(destSection)).includes(dropoffName), `UI-04 destination hub is "${dropoffName}"`, await text(destSection));
    await shot(page, 'vehicle-detail');
    if (RESERVE) {
      const reserve = page.getByRole('button', { name: 'Reserve' });
      if (await reserve.isEnabled()) {
        await reserve.click();
        await page.getByRole('button', { name: 'Confirm reservation' }).click();
        await page.waitForURL('**/student/reservations/active', { timeout: 8000 }).catch(() => {});
        check(page.url().endsWith('/student/reservations/active'), 'reservation is created and the hold screen opens', page.url());
        await shot(page, 'hold');
      } else {
        check(false, 'vehicle can be reserved', 'Reserve button is disabled (vehicle not available — restart the server to reset data)');
      }
    }
  } else {
    check(false, 'pickup hub has a vehicle to view');
  }

  // Summary ------------------------------------------------------------------------------------
  check(pageErrors.length === 0, 'no JavaScript errors on the page', pageErrors.join(' | '));
  const horizontal = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!horizontal, 'no horizontal overflow');
  console.log(`\n${failed ? `\x1b[31m${failed} check(s) failed` : '\x1b[32mAll checks passed'}\x1b[0m — screenshots in ${SHOTS}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
