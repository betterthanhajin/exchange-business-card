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
  await button(sender, "명함 편집").click();
  await button(sender, "새로 작성").click();
  await sender.getByLabel("이름", { exact: true }).fill("테스트 김");
  await sender.getByLabel("이메일", { exact: true }).fill("kim@example.org");
  await button(sender, "저장하기").click();
  await sender.reload({ waitUntil: "networkidle" });
  await sender.getByText("테스트 김", { exact: true }).first().waitFor();

  await button(sender, "링크 복사").click();
  const link = await sender.evaluate(() => window.link);
  assert.ok(link.startsWith(base + "/#W1."));
  await receiver.goto(link);
  await receiver.getByRole("dialog").getByText("테스트 김", { exact: true }).waitFor();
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
  await button(receiver, "명함첩에 저장").click();
  await button(receiver, "명함첩").click();
  await receiver.getByText("테스트 김", { exact: true }).first().click();
  await button(receiver, "명함 삭제").click();
  await button(receiver, "삭제하기").click();
  await receiver.reload({ waitUntil: "networkidle" });
  await receiver.getByText("한서윤", { exact: true }).first().waitFor();

  await button(receiver, "받기").click();
  await button(receiver, "초음파").click();
  await button(receiver, "초음파 받기").waitFor();
  assert.deepEqual(await receiver.evaluate(() => window.requests), []);
  await button(receiver, "초음파 받기").click();
  await receiver.getByText(/마이크 권한/).waitFor();
  await button(receiver, "QR 코드").click();
  await button(receiver, "카메라 켜기").click();
  await receiver.getByText(/카메라를 열 수 없/).waitFor();
  assert.equal(await receiver.evaluate(() => window.requests.length), 2);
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
