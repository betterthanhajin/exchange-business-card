import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, devices, webkit } from "playwright";
import sharp from "sharp";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const engine = useWebKit ? "webkit" : "chrome";
const book = "wavecard.contacts";
const own = "wavecard.own";
const errors = [];
const requests = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = async (page, name) => {
  if (process.env.SCREEN_DIR)
    await page.screenshot({
      path: process.env.SCREEN_DIR + "/book-" + engine + "-" + name + ".png",
    });
};
const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), book);
const payload = (name, email) =>
  Buffer.from(JSON.stringify([12, name, "개발자", "Studio Wave", "", email, "", ""])).toString(
    "base64url",
  );

async function openBook(contacts, personal) {
  const page = await browser.newPage({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  page.setDefaultTimeout(20000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(
    ({ book, own, contacts, personal }) => {
      if (contacts.length) localStorage.setItem(book, JSON.stringify(contacts));
      localStorage.setItem(own, personal);
    },
    { book, own, contacts, personal },
  );
  await page.reload({ waitUntil: "networkidle" });
  await button(page, "명함첩").click();
  assert.equal(await button(page, "백업·복원").count(), 1, "missing book backup action");
  return page;
}

try {
  const personal = "W1." + payload("나", "private@example.org");
  const first = "W1." + payload("김수연", "su@example.org");
  const logo = (
    await sharp({ create: { width: 32, height: 32, channels: 3, background: "green" } })
      .webp()
      .toBuffer()
  ).toString("base64url");
  const second = "W2." + payload("이,하늘", "sky@example.org") + "." + logo + "." + logo;
  const donor = await openBook([first, second], personal);
  const recipient = await openBook([], personal);
  const select = (buffer, name = "wavecard.json") =>
    recipient
      .getByLabel("백업 파일 선택", { exact: true })
      .setInputFiles({ name, mimeType: "application/json", buffer });
  const expectText = (text) => recipient.getByText(text, { exact: true }).waitFor();
  for (const page of [donor, recipient]) {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.context().setOffline(true);
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) requests.push(req.url());
    });
  }
  await donor.getByLabel("명함 검색").fill("김수연");
  await button(donor, "백업·복원").click();
  await shot(donor, "export");
  const download = async (name, extension) => {
    const [file] = await Promise.all([donor.waitForEvent("download"), button(donor, name).click()]);
    assert.ok(file.suggestedFilename().endsWith(extension));
    return readFile(await file.path());
  };
  const backup = await download("백업 파일 저장", ".json");
  assert.deepEqual(JSON.parse(backup.toString()), {
    format: "wavecard.contacts",
    version: 1,
    cards: [first, second],
  });
  const vcf = (await download("주소록용 저장", ".vcf")).toString();
  assert.equal(vcf.match(/BEGIN:VCARD/g).length, 2);
  assert.ok(
    vcf.includes("FN:이\\,하늘") &&
      vcf.includes("sky@example.org") &&
      !vcf.includes("private@example.org"),
  );
  assert.deepEqual(await stored(donor), [first, second]);

  await button(recipient, "백업·복원").click();
  await shot(recipient, "empty");
  assert.equal(await button(recipient, "백업 파일 저장").count(), 0);
  const [chooser] = await Promise.all([
    recipient.waitForEvent("filechooser"),
    button(recipient, "백업 파일 선택").click(),
  ]);
  await chooser.setFiles({
    name: "wavecard-book.json",
    mimeType: "application/json",
    buffer: backup,
  });
  await expectText("새 명함 2장 · 중복 0장");
  assert.equal(await stored(recipient), null);
  await button(recipient, "닫기").click();
  assert.equal(await stored(recipient), null);
  await button(recipient, "백업·복원").click();
  await select(Buffer.from("not-json"));
  await recipient
    .getByRole("dialog")
    .getByRole("alert")
    .filter({ hasText: /파일을 읽을 수 없어요/ })
    .waitFor();
  assert.equal(await stored(recipient), null);
  await select(Buffer.alloc(8 * 1024 * 1024 + 1));
  await recipient.getByText(/8MB 이하/).waitFor();
  assert.equal(await stored(recipient), null);
  await select(backup);
  await expectText("새 명함 2장 · 중복 0장");
  await shot(recipient, "preview");
  await recipient.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "wavecard.contacts") {
        Storage.prototype.setItem = original;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return original.call(this, key, value);
    };
  });
  await button(recipient, "2장 복원하기").click();
  await recipient
    .getByRole("dialog")
    .getByRole("alert")
    .filter({ hasText: /기존 명함은 그대로/ })
    .waitFor();
  assert.equal(await stored(recipient), null);
  await button(recipient, "2장 복원하기").click();
  assert.deepEqual(await stored(recipient), [first, second]);
  await button(recipient, "백업·복원").click();
  await select(backup);
  await expectText("새 명함 0장 · 중복 2장");
  assert.equal(await recipient.getByRole("button", { name: /장 복원하기/ }).count(), 0);
  await button(recipient, "닫기").click();
  await recipient.getByLabel("명함 검색").fill("이,하늘");
  await button(recipient, "백업·복원").click();
  const third = "W1." + payload("김수연", "changed@example.org");
  const mixed = JSON.parse(backup.toString());
  mixed.cards.push(third, third);
  await select(Buffer.from(JSON.stringify(mixed)));
  await expectText("새 명함 1장 · 중복 3장");
  await button(recipient, "1장 복원하기").click();
  assert.deepEqual(await stored(recipient), [third, first, second]);
  assert.equal(await recipient.getByLabel("명함 검색").inputValue(), "");
  assert.equal(await recipient.evaluate((key) => localStorage.getItem(key), own), personal);
  assert.deepEqual(requests, []);
  await recipient.context().setOffline(false);
  await recipient.reload({ waitUntil: "networkidle" });
  await button(recipient, "명함첩").click();
  assert.deepEqual(await stored(recipient), [third, first, second]);
  await recipient.getByText("이,하늘", { exact: true }).waitFor();
  await shot(recipient, "restored");
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    engine,
    "offline backup, VCF, restore, cancel, validation, quota retry, deduplication, persistence and privacy",
  );
} finally {
  await browser.close();
}
