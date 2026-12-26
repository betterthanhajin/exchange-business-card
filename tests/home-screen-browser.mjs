import assert from "node:assert/strict";
import { chromium, webkit, devices } from "playwright";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const context = () => browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
const errors = [];
async function capture(page, name) {
  if (process.env.SCREEN_DIR) {
    const suffix = useWebKit ? "webkit" : "chrome";
    await page.screenshot({
      path: process.env.SCREEN_DIR + "/home-" + name + "-" + suffix + ".png",
    });
  }
}
try {
  const safari = await context();
  const page = await safari.newPage();
  page.setDefaultTimeout(10000);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (link) => {
          window.copied = link;
        },
      },
    }),
  );
  await page.goto(base, { waitUntil: "networkidle" });
  const meta = (name) => page.locator('meta[name="' + name + '"]').getAttribute("content");
  assert.equal(await meta("apple-mobile-web-app-capable"), "yes");
  assert.equal(await meta("apple-mobile-web-app-title"), "Wavecard");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const data = await (await page.request.get(base + manifest)).json();
  assert.equal(data.display, "standalone");
  assert.equal(data.start_url, "/");
  const favicon = await page.locator('link[rel="icon"]').getAttribute("href");
  assert.ok(favicon.startsWith("/icon.svg"));
  assert.equal((await page.request.get(base + favicon)).status(), 200);
  const icon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  for (const path of [icon, ...data.icons.map(({ src }) => src)]) {
    const response = await page.request.get(base + path);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["content-type"], "image/png");
  }
  await button(page, "아이폰 홈 화면에 추가하는 방법").click();
  await page.getByText(/웹 앱으로 열기/).waitFor();
  await capture(page, "instructions");
  await button(page, "닫기").click();
  assert.equal(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    0,
  );
  await button(page, "명함 편집").click();
  await page.getByLabel("이름", { exact: true }).fill("이하나");
  await page.getByLabel("이메일", { exact: true }).fill("card@example.org");
  await button(page, "저장하기").click();
  await button(page, "링크 복사").click();
  const link = await page.evaluate(() => window.copied);
  assert.ok(link.startsWith(base + "/#W1."));

  // iOS stores the home-screen app separately. Exercise the native flag and the display media query.
  const app = await context();
  await app.addInitScript((ios) => {
    if (ios) Object.defineProperty(navigator, "standalone", { value: true });
    else {
      const media = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q === "(display-mode: standalone)" ? media("all") : media(q));
    }
  }, useWebKit);
  const installed = await app.newPage();
  installed.setDefaultTimeout(12000);
  installed.on("pageerror", (e) => errors.push(e.message));
  await installed.goto(base, { waitUntil: "networkidle" });
  await button(installed, "내 명함 가져오기").click();
  assert.equal(await button(installed, "아이폰 홈 화면에 추가하는 방법").count(), 0);
  await installed.getByText(/오프라인에서도 내 명함/).waitFor();
  const input = installed.getByLabel("내 명함 링크");
  await input.fill("https://other.example/#W1.example");
  await installed
    .getByRole("alert")
    .filter({ hasText: /명함 링크/ })
    .waitFor();
  await input.fill(link);
  await installed.getByRole("dialog").getByText("이하나", { exact: true }).waitFor();
  assert.equal(await installed.evaluate(() => localStorage.getItem("wavecard.own")), null);
  await capture(installed, "import");
  await button(installed, "내 명함으로 저장").click();
  await installed.locator(".front").getByText("이하나").waitFor();
  assert.equal(await button(installed, "내 명함 가져오기").count(), 0);
  const urls = await installed.evaluate(async () => {
    const cache = await caches.open("wavecard-shell-v1");
    return (await cache.keys()).map((request) => request.url);
  });
  assert.ok(urls.length > 2);
  assert.ok(urls.every((url) => url === base + "/" || url.startsWith(base + "/_next/static/")));
  assert.deepEqual(errors, []);
  await app.setOffline(true);
  await installed.close();
  const offline = await app.newPage();
  offline.setDefaultTimeout(12000);
  await offline.goto(base, { waitUntil: "domcontentloaded" });
  await offline.locator(".front").getByText("이하나").waitFor();
  await button(offline, "QR 코드 확대").click();
  await offline.locator("dialog canvas").waitFor();
  await capture(offline, "offline");
  await button(offline, "닫기").click();
  await button(offline, "명함 이미지 저장").click();
  const image = offline.getByRole("img", { name: "내 명함 이미지" });
  await image.waitFor();
  await image.evaluate((img) => img.decode());
  assert.equal(await image.evaluate((img) => img.naturalWidth), 1680);
  await button(offline, "닫기").click();
  await app.setOffline(false);
  await offline.goto(link);
  await offline.getByRole("dialog", { name: "받은 명함" }).waitFor();
  assert.equal(await offline.evaluate(() => location.hash), "");
  console.log(
    "PASS",
    useWebKit ? "WebKit" : "Chromium",
    "install, link transfer, offline relaunch, QR, receive",
  );
} finally {
  await browser.close();
}
