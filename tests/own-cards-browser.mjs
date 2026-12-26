import assert from "node:assert/strict";
import { chromium, webkit, devices } from "playwright";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const label = useWebKit ? "webkit" : "chrome";
const legacy =
  "W1." +
  Buffer.from(
    JSON.stringify([0, "한서윤", "디자이너", "Studio Wave", "", "home@example.org", "", ""]),
  ).toString("base64url");
const book = JSON.stringify([legacy]);

try {
  const context = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.link = value;
        },
      },
    });
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const picker = page.getByRole("combobox", { name: "보낼 명함" });
  const front = page.locator(".front");
  const capture = async (name) => {
    if (process.env.SCREEN_DIR)
      await page.screenshot({ path: process.env.SCREEN_DIR + "/" + label + "-" + name + ".png" });
  };
  const copy = async () => {
    await button("링크 복사").click();
    return page.evaluate(() => window.link);
  };
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(
    ([own, book]) => {
      localStorage.setItem("wavecard.own", own);
      localStorage.setItem("wavecard.contacts", book);
    },
    [legacy, book],
  );
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await copy(), base + "/#" + legacy);
  assert.equal(await button("명함 추가").count(), 1, "missing add action for original card");
  await button("명함 편집").click();
  await field("명함 구분").fill("개인용");
  await button("저장하기").click();
  assert.equal(await copy(), base + "/#" + legacy);
  const home = await picker.inputValue();
  await button("명함 추가").click();
  assert.equal(await field("이메일").inputValue(), "");
  await field("명함 구분").fill("업무용");
  await field("이름").fill("한서윤");
  await field("회사").fill("Studio Makers");
  await field("직무").fill("Product Designer");
  await field("이메일").fill("work@example.org");
  await page.getByRole("dialog").getByRole("button", { name: "다크" }).click();
  await capture("editor");
  await button("저장하기").click();
  const work = await picker.inputValue();
  assert.notEqual(home, work);
  assert.equal(await picker.locator("option").count(), 2);
  const link = await copy();
  const fields = JSON.parse(Buffer.from(link.split("#W1.")[1], "base64url").toString());
  assert.deepEqual(fields, [
    50,
    "한서윤",
    "Product Designer",
    "Studio Makers",
    "",
    "work@example.org",
    "",
    "",
  ]);
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await picker.inputValue(), work);
  assert.equal(await front.locator(".paper").getAttribute("data-design"), "dark");
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture("work");
  await button("뒤집기").click();
  await picker.selectOption(home);
  assert.equal(await button("뒤집기").getAttribute("aria-pressed"), "false");
  assert.equal(await copy(), base + "/#" + legacy);
  await button("코랄").click();
  await button("명함 추가").click();
  await field("이름").fill("취소");
  await button("닫기").click();
  assert.equal(await picker.locator("option").count(), 2);
  await picker.selectOption(work);
  assert.equal(await copy(), link);
  const other = await context.newPage();
  await other.goto(base, { waitUntil: "networkidle" });
  await button("명함 편집").click();
  await field("회사").fill("Studio B");
  await other.getByRole("combobox").selectOption(home);
  await button("저장하기").click();
  await front.getByText("Studio B").waitFor();
  // Switching one tab must not silently replace a QR on display in another.
  assert.equal(await other.getByRole("combobox").inputValue(), home);
  await other.getByRole("combobox").selectOption(work);
  await button("명함 편집").click();
  await field("직무").fill("기획");
  await other.getByRole("button", { name: "명함 편집" }).click();
  await other.getByLabel("직무", { exact: true }).fill("개발");
  await other.getByRole("button", { name: "저장하기" }).click();
  await button("저장하기").click();
  await page
    .getByRole("dialog")
    .getByText(/다른 탭에서/)
    .waitFor();
  assert.equal(await field("직무").inputValue(), "기획");
  await button("닫기").click();
  await front.getByText("개발").waitFor();
  await other.close();
  await picker.selectOption(home);
  await front.getByText("home@example.org").waitFor();
  assert.equal(await button("코랄").getAttribute("aria-pressed"), "true");
  await page.evaluate(async () => navigator.serviceWorker.ready);
  await button("사용 방법").click();
  await page.getByText(/오프라인에서도 내 명함/).waitFor();
  await field("내 명함 링크").fill(link);
  await button("내 명함으로 저장").click();
  assert.equal(await picker.locator("option").count(), 3);
  await button("사용 방법").click();
  await field("내 명함 링크").fill(link);
  await button("내 명함으로 저장").click();
  assert.equal(await picker.locator("option").count(), 3);
  await button("명함 편집").click();
  await button("내 명함 삭제").click();
  await button("이 명함만 삭제").click();
  assert.equal(await picker.locator("option").count(), 2);
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await picker.selectOption(work);
  await front.getByText("work@example.org").waitFor();
  await button("명함 이미지 저장").click();
  const image = page.getByRole("img", { name: "내 명함 이미지" });
  await image.waitFor();
  const exported = await image.evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return [img.naturalWidth, img.naturalHeight, ...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(exported, [1680, 990, 14, 17, 25, 255], "expected the dark work card");
  await capture("export");
  await button("닫기").click();
  for (const width of [320, 375, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await button("명함 편집").click();
  await button("내 명함 삭제").click();
  await button("이 명함만 삭제").click();
  assert.equal(await picker.inputValue(), home);
  await front.getByText("home@example.org").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("wavecard.contacts")), book);
  await button("명함첩").click();
  assert.equal(await page.locator(".grid .paper").count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    label,
    "legacy, private labels, two cards, switch, separate edits, offline, PNG, deletion, book",
  );
} finally {
  await browser.close();
}
