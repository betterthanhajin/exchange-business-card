import assert from "node:assert/strict";
import { chromium, devices, webkit } from "playwright";
import sharp from "sharp";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const engine = useWebKit ? "webkit" : "chrome";
const thumbnail = async (background) =>
  (
    await sharp({ create: { width: 32, height: 32, channels: 3, background } })
      .webp()
      .toBuffer()
  ).toString("base64url");

try {
  const page = await browser.newPage({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.copied = value;
        },
      },
    }),
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const picker = field("보낼 명함");
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("wavecard.own.v2")));
  const shot = async (name) => {
    if (process.env.SCREEN_DIR)
      await page.screenshot({
        path: process.env.SCREEN_DIR + "/duplicate-" + engine + "-" + name + ".png",
      });
  };

  await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(await button("명함 복제").count(), 0);
  const source = {
    id: "original",
    label: "개인용",
    card: {
      name: "한서윤",
      company: "Studio Wave",
      role: "디자이너",
      phone: "010-0000-0000",
      email: "personal@example.org",
      web: "https://example.org",
      theme: 2,
      design: "geometric",
      photo: "https://images.example.org/test.webp",
      logo: await thumbnail("#305ac5"),
      portrait: await thumbnail("#13754b"),
    },
  };
  await page.evaluate((source) => {
    localStorage.setItem(
      "wavecard.own.v2",
      JSON.stringify({ activeId: source.id, items: [source] }),
    );
  }, source);
  await page.reload({ waitUntil: "networkidle" });
  await picker.waitFor();
  assert.equal(await button("명함 복제").count(), 1, "missing duplicate action");
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await shot("before");
  const requests = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await page.context().setOffline(true);
  await button("명함 복제").click();
  await page.getByRole("dialog", { name: "명함 복제" }).waitFor();
  assert.equal(await field("명함 구분").inputValue(), "개인용 복사본");
  assert.equal(await field("이메일").inputValue(), source.card.email);
  assert.equal(await button("내 명함 삭제").count(), 0);
  assert.equal(await page.getByText("올린 사진 관리", { exact: true }).count(), 0);
  await field("이름").fill("취소할 이름");
  await button("첨부 해제").click();
  await button("닫기").click();
  assert.deepEqual(await state(), { activeId: source.id, items: [source] });

  await button("명함 복제").click();
  await shot("form");
  await button("새 명함으로 저장").click();
  const firstCopy = await state();
  assert.equal(firstCopy.items.length, 2);
  assert.notEqual(firstCopy.activeId, source.id);
  assert.deepEqual(firstCopy.items[0], source);
  assert.deepEqual(firstCopy.items[1].card, source.card);
  assert.equal(firstCopy.items[1].label, "개인용 복사본");
  await picker.selectOption(source.id);
  await button("명함 복제").click();
  assert.equal(await field("명함 구분").inputValue(), "개인용 복사본 2");
  await field("명함 구분").fill("업무용");
  await field("이메일").fill("work@example.org");
  await button("첨부 해제").click();
  await button("새 명함으로 저장").click();
  const after = await state();
  assert.equal(after.items.length, 3);
  assert.equal(new Set(after.items.map((item) => item.id)).size, 3);
  assert.deepEqual(after.items.slice(0, 2), firstCopy.items);
  assert.deepEqual(after.items[2].card, { ...source.card, email: "work@example.org", photo: "" });
  assert.equal(await picker.inputValue(), after.items[2].id);
  await button("링크 복사").click();
  const link = new URL(await page.evaluate(() => window.copied));
  const [version, data, logo, portrait] = link.hash.slice(1).split(".");
  assert.deepEqual([version, logo, portrait], ["W2", source.card.logo, source.card.portrait]);
  assert.deepEqual(JSON.parse(Buffer.from(data, "base64url").toString()), [
    32,
    source.card.name,
    source.card.role,
    source.card.company,
    source.card.phone,
    "work@example.org",
    source.card.web,
    "",
  ]);
  assert.deepEqual(requests, []);
  await page.context().setOffline(false);
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await picker.inputValue(), after.activeId);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("saved");
  await button("명함 편집").click();
  await button("내 명함 삭제").click();
  await button("이 명함만 삭제").click();
  assert.deepEqual((await state()).items, firstCopy.items);
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    engine,
    "cancel, offline duplicate, new IDs, media, inherited photo, private labels, independent save and delete",
  );
} finally {
  await browser.close();
}
