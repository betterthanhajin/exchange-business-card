import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { chromium, webkit, devices } from "playwright";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const label = useWebKit ? "webkit" : "chrome";
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const capture = async (name, buffer) => {
  if (process.env.SCREEN_DIR)
    await writeFile(process.env.SCREEN_DIR + "/" + label + "-" + name + ".png", buffer);
};

try {
  const page = await browser.newPage({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: "networkidle" });
  const open = button(page, "명함 이미지 저장");
  const modal = page.getByRole("dialog", { name: "명함 이미지 저장" });
  const save = modal.getByRole("link", { name: "PNG 저장" });
  assert.equal(await open.count(), 1, "missing card image export");
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await capture("screen", await page.screenshot());
  // WebKit can paint a rotated QR on top even when hit testing finds the front.
  const face = await page.locator(".flipper").screenshot({ animations: "disabled" });
  const corner = await sharp(face)
    .extract({ left: 32, top: 65, width: 1, height: 1 })
    .raw()
    .toBuffer();
  assert.ok(corner[0] > 220, "front is obscured by the blue QR back");

  async function download() {
    await open.click();
    const preview = modal.getByRole("img", { name: "내 명함 이미지" });
    await preview.waitFor();
    const [file] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.equal(file.suggestedFilename(), "wavecard.png");
    const png = await readFile(await file.path());
    const { format, width, height } = await sharp(png).metadata();
    assert.deepEqual([format, width, height], ["png", 1680, 990]);
    assert.equal(await preview.evaluate((image) => image.naturalWidth), width);
    await button(modal, "닫기").click();
    return png;
  }

  const requests = [];
  page.on("request", (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.method() + " " + req.url().split("?")[0]);
  });
  await page.context().setOffline(true);
  const names = ["웨이브", "미니멀", "모노그램", "기하학", "그라데이션", "다크"];
  for (const name of names) {
    await button(page, name).click();
    const png = await download();
    const design = await page.locator(".front .paper").getAttribute("data-design");
    await capture(design, png);
    const { channels } = await sharp(png).removeAlpha().stats();
    assert.ok(
      channels.some((channel) => channel.stdev > 25),
      name + " looks blank",
    );
  }
  assert.deepEqual(requests, []);
  await page.context().setOffline(false);
  await button(page, "기하학").click();
  await button(page, "코랄").click();
  await button(page, "명함 편집").click();
  await page.getByLabel("이름", { exact: true }).fill("테스트 하나");
  await page.getByLabel("회사", { exact: true }).fill("로고와 사진");
  await page.getByLabel("이메일", { exact: true }).fill("a-long-address+export-test@example.org");
  for (const [slot, background] of [
    ["로고", "#ff0020"],
    ["프로필 사진", "#00d010"],
  ]) {
    const buffer = await sharp({ create: { width: 96, height: 96, channels: 3, background } })
      .png()
      .toBuffer();
    await page
      .getByLabel(slot + " 선택", { exact: true })
      .setInputFiles({ name: "media.png", mimeType: "image/png", buffer });
    await button(page, slot + " 삭제").waitFor();
  }
  await button(page, "저장하기").click();
  await page.locator(".front .portrait").waitFor();
  requests.length = 0;
  await page.context().setOffline(true);
  await button(page, "뒤집기").click();
  const png = await download();
  await capture("media", png);
  const pixel = (left, top) =>
    sharp(png).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  const logo = await pixel(185, 174);
  const portrait = await pixel(1335, 495);
  assert.ok(logo[0] > 240 && logo[1] < 20, "missing red logo");
  assert.ok(portrait[1] > 180 && portrait[0] < 20, "missing green portrait");
  assert.deepEqual([...(await pixel(1070, 35))], [240, 94, 56], "wrong theme");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        const [file] = data.files;
        window.shareInput = [Object.keys(data), data.files.length, file.name, file.type, file.size];
        if (window.cancel) throw new DOMException("dismissed", "AbortError");
      },
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: ({ files }) => files[0] instanceof File,
    });
    window.cancel = true;
  });
  await open.click();
  const share = button(modal, "이미지 공유");
  await share.click();
  assert.equal(await modal.getByRole("alert").count(), 0);
  await page.evaluate(() => {
    window.cancel = false;
  });
  await share.click();
  const size = await modal
    .getByRole("img", { name: "내 명함 이미지" })
    .evaluate(async (image) => (await (await fetch(image.src)).blob()).size);
  assert.deepEqual(await page.evaluate(() => window.shareInput), [
    ["files"],
    1,
    "wavecard.png",
    "image/png",
    size,
  ]);
  await capture("share", await page.screenshot());
  await button(modal, "닫기").click();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", {
      value: () => {
        throw new Error("unavailable");
      },
    });
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = (done) => {
      HTMLCanvasElement.prototype.toBlob = encode;
      done(null);
    };
  });
  await open.click();
  await button(modal, "다시 시도").click();
  await save.waitFor();
  assert.equal(await share.count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    label,
    "six offline PNGs, logo, portrait, theme, file share, cancel and retry",
  );
} finally {
  await browser.close();
}
