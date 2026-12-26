import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
  args: ["--mute-audio"],
});
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function session(width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    window.requests = [];
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.requests.push(constraints);
      throw new DOMException("blocked", "NotAllowedError");
    };
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.link = value;
        },
      },
    });
  });
  await page.goto(base, { waitUntil: "networkidle" });
  return page;
}

try {
  const sender = await session(1280);
  const receiver = await session(390);
  const front = sender.locator(".front .paper");
  const editor = sender.getByRole("dialog");
  assert.equal(
    await sender.getByRole("group", { name: "명함 디자인" }).getByRole("button").count(),
    6,
  );
  await button(sender, "모노그램").click();
  await button(sender, "코랄").click();
  assert.equal(await front.getAttribute("data-design"), "monogram");
  assert.equal(await front.locator(".initial").textContent(), "한");
  await button(sender, "명함 편집").click();
  await button(editor, "다크").click();
  await button(editor, "닫기").click();
  assert.equal(await front.getAttribute("data-design"), "monogram");
  await button(sender, "명함 편집").click();
  await button(editor, "기하학").click();
  if (await sender.locator("details.upload").count()) {
    const uploads = [];
    await sender.route("**/api/image-upload", async (route) => {
      const headers = await route.request().allHeaders();
      uploads.push([headers.origin, headers["x-wavecard-upload"]]);
      return route.fulfill({ json: { url: "https://example.com/photo.webp" } });
    });
    await sender.getByText("명함 사진 첨부", { exact: true }).click();
    await sender.getByLabel("명함 사진 선택").setInputFiles({
      name: "test.png",
      mimeType: "image/png",
      buffer: Buffer.from("offline"),
    });
    await sender.waitForTimeout(150);
    assert.equal(uploads.length, 0, "Selecting a photo must not publish it");
    await button(sender, "공개 업로드").click();
    await button(sender, "첨부 해제").waitFor();
    assert.deepEqual(uploads, [[new URL(base).origin, "1"]]);
  }
  await button(sender, "새로 작성").click();
  assert.equal(await button(editor, "기하학").getAttribute("aria-pressed"), "true");
  assert.equal(await button(editor, "코랄").getAttribute("aria-pressed"), "true");
  await sender.getByLabel("이름", { exact: true }).fill("테스트 김");
  await sender.getByLabel("이메일", { exact: true }).fill("kim%2Bdemo@example.org");
  await button(sender, "저장하기").click();
  await sender.reload({ waitUntil: "networkidle" });
  await sender.getByText("테스트 김", { exact: true }).first().waitFor();
  assert.equal(await front.getAttribute("data-design"), "geometric");
  await button(sender, "다크").click();
  await sender.reload({ waitUntil: "networkidle" });
  assert.equal(await front.getAttribute("data-design"), "dark");
  assert.equal(await button(sender, "코랄").getAttribute("aria-pressed"), "true");

  await button(sender, "링크 복사").click();
  const link = await sender.evaluate(() => window.link);
  assert.ok(link.startsWith(base + "/#W1."));
  await receiver.goto(link);
  await receiver.getByRole("dialog").getByText("테스트 김", { exact: true }).waitFor();
  assert.equal(await receiver.locator("dialog .paper").getAttribute("data-design"), "dark");
  assert.equal(
    await receiver.getByRole("link", { name: "kim%2Bdemo@example.org" }).getAttribute("href"),
    "mailto:kim%252Bdemo@example.org",
  );
  const [file] = await Promise.all([
    receiver.waitForEvent("download"),
    receiver.getByRole("link", { name: "연락처 저장" }).click(),
  ]);
  assert.ok((await readFile(await file.path(), "utf8")).includes("FN:테스트 김"));
  await button(receiver, "닫기").click();

  await button(sender, "QR 코드 확대").click();
  const [image] = await Promise.all([
    sender.waitForEvent("download"),
    button(sender, "QR 이미지 저장").click(),
  ]);
  await button(receiver, "받기").click();
  await receiver.getByLabel("QR 이미지 선택").setInputFiles(await image.path());
  await receiver.getByRole("dialog").getByText("테스트 김", { exact: true }).waitFor();
  assert.equal(await receiver.locator("dialog .paper").getAttribute("data-design"), "dark");
  await button(receiver, "명함첩에 저장").click();
  await button(receiver, "명함첩").click();
  assert.equal(await receiver.locator(".grid .paper").getAttribute("data-design"), "dark");
  await receiver.getByText("테스트 김", { exact: true }).first().click();
  await button(receiver, "명함 삭제").click();
  await button(receiver, "삭제하기").click();
  await receiver.reload({ waitUntil: "networkidle" });
  await receiver.getByText("한서윤", { exact: true }).first().waitFor();

  await button(receiver, "받기").click();
  await button(receiver, "초음파").click();
  await button(receiver, "초음파 받기").waitFor();
  assert.deepEqual(await receiver.evaluate(() => window.requests), []);
  assert.equal(await button(receiver, "소리 모드로 전환").count(), 0);
  await button(receiver, "초음파 받기").click();
  await receiver.getByText(/마이크 권한/).waitFor();
  await button(receiver, "QR 코드").click();
  await button(receiver, "카메라 켜기").click();
  await receiver.getByText(/카메라를 열 수 없/).waitFor();
  assert.equal(await receiver.evaluate(() => window.requests.length), 2);
  // A canceled permission dialog can resolve after a second camera has started.
  await receiver.evaluate(() => {
    window.grants = [];
    window.stopped = [];
    navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) =>
        window.grants.push((id) =>
          resolve({
            id,
            getTracks: () => [{ stop: () => window.stopped.push(id) }],
          }),
        ),
      );
    Object.defineProperty(document.querySelector("video"), "srcObject", {
      writable: true,
      value: null,
    });
    HTMLMediaElement.prototype.play = async () => {};
  });
  await button(receiver, "카메라 켜기").click();
  await receiver.waitForFunction(() => window.grants.length === 1);
  await button(receiver, "카메라 끄기").click();
  await button(receiver, "카메라 켜기").click();
  await receiver.waitForFunction(() => window.grants.length === 2);
  await receiver.evaluate(() => window.grants[1]("second"));
  await receiver.evaluate(() => window.grants[0]("first"));
  assert.equal(
    await receiver.evaluate(() => document.querySelector("video").srcObject?.id),
    "second",
  );
  assert.deepEqual(await receiver.evaluate(() => window.stopped), ["first"]);
  await button(receiver, "보내기").click();
  for (const width of [320, 375, 430, 768, 920, 1440]) {
    await receiver.setViewportSize({ width, height: 822 });
    assert.equal(await receiver.evaluate(() => document.documentElement.scrollWidth), width);
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS: editing, separate sender and recipient, link, vCard, QR image, book save/delete, microphone and camera permissions, responsive layout",
  );
} finally {
  await browser.close();
}
