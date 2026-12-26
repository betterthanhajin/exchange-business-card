import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import sharp from "sharp";
import { createServer } from "node:http";
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { GET, POST, DELETE } from "../app/api/image-upload/route";
import { r2Client } from "../lib/storage/r2Client";
import { decodeCard } from "../lib/card";

async function main() {
  const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
  assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  delete process.env.VERCEL;
  Object.assign(process.env, {
    CLOUDFLARE_ACCOUNT_ID: "mock",
    R2_ACCESS_KEY_ID: "mock",
    R2_SECRET_ACCESS_KEY: "mock",
    R2_BUCKET_NAME: "mock",
    STATIC_URL: "https://images.example",
  });
  const useWebKit = process.argv.includes("--webkit");
  const browser = useWebKit
    ? await webkit.launch()
    : await chromium.launch({ channel: process.env.CHROME_CHANNEL });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const files = new Set<string>();
  let fail = false;
  r2Client.send = (async (cmd: PutObjectCommand | DeleteObjectCommand) => {
    if (cmd instanceof PutObjectCommand) files.add(cmd.input.Key!);
    else if (fail) throw new Error("offline");
    else files.delete(cmd.input.Key!);
    return {};
  }) as typeof r2Client.send;
  // WebKit omits file bytes from intercepted multipart requests. Use the real
  // HTTP transport and replace only the storage client, never the browser cookies.
  const server = createServer(async (req, res) => {
    if (req.url !== "/api/image-upload") {
      const asset = await fetch(base + req.url);
      res.writeHead(asset.status, {
        "content-type": asset.headers.get("content-type") || "text/plain",
      });
      res.end(Buffer.from(await asset.arrayBuffer()));
      return;
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers))
      if (typeof value === "string") headers.set(key, value);
    const action = req.method === "GET" ? GET : req.method === "POST" ? POST : DELETE;
    const response = await action(
      new Request("http://" + req.headers.host + req.url, {
        method: req.method,
        headers,
        body: req.method === "POST" ? await buffer(req) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  try {
    page.setDefaultTimeout(8000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const manage = () => page.getByText("올린 사진 관리", { exact: true }).click();
    const saved = async () =>
      decodeCard(await page.evaluate(() => localStorage.getItem("wavecard.own") || ""));
    const attachedPhotos = () =>
      page.evaluate(() => {
        const list = JSON.parse(localStorage.getItem("wavecard.own.v2")!);
        return list.items.map((item: { card: { photo: string } }) => item.card.photo);
      });
    const bytes = await sharp({
      create: { width: 20, height: 10, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const upload = async () => {
      await page.getByText("명함 사진 첨부", { exact: true }).click();
      await page
        .getByLabel("명함 사진 선택")
        .setInputFiles({ name: "card.png", mimeType: "image/png", buffer: bytes });
      await button("공개 업로드").click();
      await button("첨부 해제").waitFor();
    };
    await page.goto(origin, { waitUntil: "networkidle" });
    await button("명함 편집").click();
    await page.getByLabel("이름", { exact: true }).fill("테스트");
    await page.getByLabel("이메일", { exact: true }).fill("test@example.com");
    await upload();
    await button("저장하기").click();
    const photo = (await saved())?.photo;
    assert.ok(photo);
    assert.equal(files.size, 1);
    const cookie = (await page.context().cookies(origin + "/api/image-upload")).find((c) =>
      c.name.startsWith("wc-photo-"),
    );
    assert.ok(cookie?.httpOnly);
    assert.ok(
      !JSON.stringify(await page.evaluate(() => ({ ...localStorage }))).includes(cookie.value),
    );
    await page.reload({ waitUntil: "networkidle" });
    await button("명함 복제").click();
    await page.getByText(/원본과 같은 명함 사진 링크/).waitFor();
    assert.equal(await page.getByText("올린 사진 관리", { exact: true }).count(), 0);
    await button("새 명함으로 저장").click();
    assert.deepEqual(await attachedPhotos(), [photo, photo]);
    assert.equal(files.size, 1);
    await button("명함 편집").click();
    await manage();
    if (process.env.PHOTO_SCREENSHOT) {
      await button("서버에서 삭제").scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.PHOTO_SCREENSHOT.replace(".png", "-list.png") });
    }
    await button("서버에서 삭제").click();
    await page.getByText(/이 사진을 쓰는 모든 명함/).waitFor();
    await button("취소").click();
    assert.equal(files.size, 1);
    await button("서버에서 삭제").click();
    if (process.env.PHOTO_SCREENSHOT) {
      await button("영구 삭제").scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.PHOTO_SCREENSHOT });
    }
    fail = true;
    await button("영구 삭제").click();
    await page.getByText(/삭제를 확인하지/).waitFor();
    assert.equal((await saved())?.photo, photo);
    fail = false;
    await button("영구 삭제").click();
    await page.getByText("서버에서 사진을 삭제했어요.").waitFor();
    assert.equal(files.size, 0);
    await page.getByText("이 브라우저에서 삭제할 수 있는 사진이 없어요.").waitFor();
    if (process.env.PHOTO_SCREENSHOT) {
      await page.screenshot({ path: process.env.PHOTO_SCREENSHOT.replace(".png", "-done.png") });
    }
    assert.deepEqual(await attachedPhotos(), ["", ""]);
    assert.equal((await saved())?.photo, "");
    assert.equal((await saved())?.email, "test@example.com");
    await button("닫기").click();
    await button("명함 편집").click();
    await upload();
    await button("첨부 해제").click();
    await button("닫기").click();
    assert.equal(files.size, 1);
    await button("명함 편집").click();
    await manage();
    await button("서버에서 삭제").click();
    await button("영구 삭제").click();
    await page.getByText("서버에서 사진을 삭제했어요.").waitFor();
    assert.equal(files.size, 0);
    await button("닫기").click();
    await button("명함 편집").click();
    await page.getByLabel("이메일", { exact: true }).fill("");
    await upload();
    await button("저장하기").click();
    await button("명함 편집").click();
    await manage();
    await button("서버에서 삭제").click();
    await page.getByText(/다른 연락처가 없어/).waitFor();
    await button("영구 삭제").click();
    await page.getByText("서버에서 사진을 삭제했어요.").waitFor();
    assert.equal(files.size, 0);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await saved(), null);
    await button("명함 편집").click();
    assert.equal(await page.getByLabel("이름", { exact: true }).inputValue(), "테스트");
    await page.getByLabel("이메일", { exact: true }).fill("new@example.com");
    await button("저장하기").click();
    assert.equal((await saved())?.email, "new@example.com");
    console.log(
      "PASS",
      useWebKit ? "WebKit" : "Chromium",
      "cookie, duplicate, shared link, cancel, retry, delete, detach, restore draft",
    );
  } finally {
    await browser.close();
    server.close();
  }
}
void main();
