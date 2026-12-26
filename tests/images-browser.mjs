import { chromium, webkit } from "playwright";
import sharp from "sharp";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL, args: ["--mute-audio"] });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const viewport = { width: 390, height: 844 };
const logo = await sharp({ create: { width: 192, height: 76, channels: 4, background: "#365acf" } })
  .png()
  .toBuffer();
const pixels = Buffer.alloc(192 * 320 * 3);
for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 159 + Math.floor(i / 45) * 197) % 256;
const portrait = await sharp(pixels, { raw: { width: 192, height: 320, channels: 3 } })
  .jpeg()
  .toBuffer();

async function checkMedia(scope) {
  for (const alt of ["로고", "프로필 사진"]) {
    const image = scope.getByAltText(alt, { exact: true });
    await image.waitFor();
    const size = await image.evaluate(async (image) => {
      await image.decode();
      if (!image.src.startsWith("data:image/webp;base64,"))
        throw new Error("unexpected image source");
      return [image.naturalWidth, image.naturalHeight, image.getBoundingClientRect().width];
    });
    assert.equal(size[0], size[1]);
    assert.ok(size[0] > 0 && size[0] <= 96 && size[2] > 0);
  }
}
try {
  const sender = await browser.newPage({ viewport });
  const receiver = await browser.newPage({ viewport });
  const errors = [];
  const sent = [];
  for (const page of [sender, receiver]) {
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      // File selection uses a local Blob URL. Only HTTP requests leave the browser.
      const url = new URL(r.url());
      if (url.protocol === "blob:" || url.protocol === "data:") return;
      const localAsset =
        url.pathname.startsWith("/_next/static/") ||
        url.pathname === "/icon.svg" ||
        (url.pathname === "/manifest.webmanifest" && !url.search) ||
        url.pathname.startsWith("/cdn-cgi/scripts/");
      if (
        r.method() !== "GET" ||
        url.origin !== new URL(base).origin ||
        (!localAsset && (url.pathname !== "/" || url.search))
      )
        sent.push(r.method() + " " + r.url().slice(0, 50));
    });
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value) => {
            window.cardLink = value;
          },
        },
      }),
    );
    await page.goto(base, { waitUntil: "networkidle" });
  }
  await button(sender, "모노그램").click();
  await button(sender, "명함 편집").click();
  const modal = sender.getByRole("dialog");
  await modal.getByLabel("이름", { exact: true }).fill("이하나");
  await modal.getByLabel("이메일", { exact: true }).fill("test@example.com");
  const upload = (target, buffer, mimeType) =>
    modal
      .getByLabel(target, { exact: true })
      .setInputFiles({ name: "image." + mimeType.split("/")[1], mimeType, buffer });
  await upload("로고 선택", Buffer.from("broken"), "image/png");
  await modal.getByText(/이미지를 읽을 수 없어요/).waitFor();
  await upload("로고 선택", logo, "image/png");
  await button(modal, "로고 삭제").waitFor();
  await upload("프로필 사진 선택", portrait, "image/jpeg");
  await button(modal, "프로필 사진 삭제").waitFor();
  await checkMedia(modal.locator(".paper:not(.thumbnail)"));
  await button(modal, "저장하기").click();
  await sender.reload({ waitUntil: "networkidle" });
  const front = sender.locator(".front");
  await checkMedia(front);
  assert.equal(await front.locator(".initial").count(), 0);
  for (const name of ["미니멀", "기하학", "그라데이션", "다크", "웨이브", "모노그램"]) {
    await button(sender, name).click();
    await checkMedia(front);
  }
  await button(sender, "링크 복사").click();
  const link = await sender.evaluate(() => window.cardLink);
  assert.ok(link.startsWith(base + "/#W2.") && new URL(link).hash.length <= 1601);
  await receiver.goto(link);
  const contact = receiver.getByRole("dialog");
  await checkMedia(contact);
  await button(receiver, "닫기").click();
  await button(sender, "QR 코드 확대").click();
  const [file] = await Promise.all([
    sender.waitForEvent("download"),
    button(sender, "QR 이미지 저장").click(),
  ]);
  await button(sender, "닫기").click();
  await button(receiver, "받기").click();
  await receiver.getByLabel("QR 이미지 선택").setInputFiles({
    name: "card.png",
    mimeType: "image/png",
    buffer: await readFile(await file.path()),
  });
  await checkMedia(contact);
  await button(receiver, "명함첩에 저장").click();
  await receiver.reload({ waitUntil: "networkidle" });
  await button(receiver, "명함첩").click();
  await checkMedia(receiver.locator(".grid"));
  await button(sender, "명함 편집").click();
  await button(modal, "프로필 사진 삭제").click();
  await button(modal, "닫기").click();
  await checkMedia(front);
  await button(sender, "명함 편집").click();
  await button(modal, "프로필 사진 삭제").click();
  await button(modal, "로고 삭제").click();
  await button(modal, "저장하기").click();
  assert.equal(await front.locator(".initial").textContent(), "이");
  assert.equal(await front.locator("img").count(), 0);
  await button(sender, "링크 복사").click();
  assert.ok((await sender.evaluate(() => window.cardLink)).startsWith(base + "/#W1."));
  assert.deepEqual(sent, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS",
    useWebKit ? "WebKit" : "Chromium",
    "local images, all designs, link, QR, book, cancel, remove, no uploads",
    new URL(link).hash.length - 1,
  );
} finally {
  await browser.close();
}
