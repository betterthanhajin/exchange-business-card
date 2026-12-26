import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit, devices } from "playwright";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const engine = useWebKit ? "webkit" : "chrome";
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const sample = JSON.parse(
  await readFile(new URL("../examples/wavecard-sample.json", import.meta.url), "utf8"),
);
const errors = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
const field = (p, name) => p.getByLabel(name, { exact: true });
const shot = async (p, name) => {
  if (process.env.SCREEN_DIR)
    await p.screenshot({
      path: process.env.SCREEN_DIR + "/folders-" + engine + "-" + name + ".png",
    });
};
async function openBook(seed) {
  const page = await browser.newPage({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: "networkidle" });
  if (seed) {
    await page.evaluate(
      (entries) => localStorage.setItem("wavecard.contacts", JSON.stringify(entries)),
      sample.cards,
    );
    await page.reload({ waitUntil: "networkidle" });
  }
  await button(page, "명함첩").click();
  assert.equal(await button(page, "폴더 관리").count(), 1, "missing folder manager");
  return page;
}
try {
  const p = await openBook(true);
  const list = p.locator(".grid .paper");
  const folderFilter = field(p, "폴더 필터");
  const favoriteFilter = button(p, "즐겨찾기만 보기");
  const star = button(p, "김수연 즐겨찾기");
  const move = field(p, "김수연 폴더");
  const modal = p.getByRole("dialog");
  const saved = () => p.evaluate(() => localStorage.getItem("wavecard.contacts"));
  const initial = await saved();
  const requests = [];
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await p.context().setOffline(true);
  await p.evaluate(() => {
    const native = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "wavecard.contacts") {
        Storage.prototype.setItem = native;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return native.call(this, key, value);
    };
  });
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"), "false");
  assert.equal(await saved(), initial);
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"), "true");
  assert.equal(await p.getByText(/저장하지 못했어요/).count(), 0, "old error remains after retry");
  await move.selectOption({ label: "새 폴더 만들기" });
  await field(modal, "폴더 이름").fill("직장");
  await button(modal, "만들기").click();
  await modal.waitFor({ state: "hidden" });
  assert.equal(await move.locator("option:checked").textContent(), "직장");
  await button(p, "폴더 관리").click();
  await field(modal, "폴더 이름").fill(" 직장 ");
  await button(modal, "만들기").click();
  await modal.getByRole("alert").waitFor();
  await field(modal, "폴더 이름").fill("친구");
  await button(modal, "만들기").click();
  await button(modal, "직장 이름 변경").click();
  await field(modal, "폴더 이름").fill("업무");
  await button(modal, "이름 저장").click();
  await button(modal, "업무 삭제").click();
  await button(modal, "취소").click();
  await shot(p, "manage");
  await button(modal, "닫기").click();
  await field(p, "이하늘 폴더").selectOption({ label: "친구" });
  for (const width of [320, 375, 390]) {
    await p.setViewportSize({ width, height: 844 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await shot(p, "book");
  await favoriteFilter.click();
  assert.equal(await list.count(), 1);
  await folderFilter.selectOption({ label: "친구" });
  assert.equal(await list.count(), 0);
  await folderFilter.selectOption({ label: "업무" });
  await field(p, "명함 검색").fill("sky");
  assert.equal(await list.count(), 0);
  await field(p, "명함 검색").fill("su@");
  assert.equal(await list.count(), 1);
  await shot(p, "filtered");
  await button(p, "백업·복원").click();
  const download = async (name) => {
    const [file] = await Promise.all([p.waitForEvent("download"), button(modal, name).click()]);
    return readFile(await file.path());
  };
  const json = await download("백업 파일 저장");
  const file = JSON.parse(json.toString());
  assert.deepEqual(file.cards, sample.cards);
  assert.deepEqual(file.organization.favorites, [0]);
  const vcf = (await download("주소록용 저장")).toString();
  assert.equal(vcf.match(/BEGIN:VCARD/g).length, 2);
  assert.doesNotMatch(vcf, /업무|친구|favorite/);
  await button(modal, "닫기").click();
  assert.deepEqual(requests, []);
  await p.context().setOffline(false);
  await p.reload({ waitUntil: "networkidle" });
  await button(p, "명함첩").click();
  assert.equal(await move.locator("option:checked").textContent(), "업무");
  assert.equal(await star.getAttribute("aria-pressed"), "true");

  const other = await openBook(false);
  await button(other, "백업·복원").click();
  await field(other, "백업 파일 선택").setInputFiles({
    name: "book.json",
    mimeType: "application/json",
    buffer: json,
  });
  await button(other, "2장 복원하기").click();
  assert.equal(await button(other, "김수연 즐겨찾기").getAttribute("aria-pressed"), "true");
  assert.equal(await field(other, "이하늘 폴더").locator("option:checked").textContent(), "친구");
  await button(p, "폴더 관리").click();
  await button(modal, "업무 삭제").click();
  await button(modal, "폴더만 삭제").click();
  await button(modal, "닫기").click();
  assert.equal(await list.count(), 2);
  assert.equal(await move.locator("option:checked").textContent(), "미분류");
  assert.equal(await star.getAttribute("aria-pressed"), "true");
  await folderFilter.selectOption({ label: "미분류" });
  assert.equal(await list.count(), 1);
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"), "false");
  await p.getByText("김수연", { exact: true }).click();
  await button(modal, "명함 삭제").click();
  await button(modal, "삭제하기").click();
  await folderFilter.selectOption({ label: "전체 폴더" });
  assert.equal(await list.count(), 1);
  assert.equal(await field(p, "이하늘 폴더").locator("option:checked").textContent(), "친구");
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    engine,
    "offline, favorite, CRUD folders, filters, quota, backup, VCF privacy, deletion and restore",
  );
} finally {
  await browser.close();
}
