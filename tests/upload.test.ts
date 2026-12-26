import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { POST } from "../app/api/image-upload/route";

function request(file?: File) {
  const data = new FormData();
  if (file) data.append("file", file);
  return new Request("http://localhost/api/image-upload", { method: "POST", body: data });
}

test("an unconfigured storage route is disabled without reading the body", async () => {
  delete process.env.STATIC_URL;
  const req = request();
  assert.equal((await POST(req)).status, 503);
  assert.equal(req.bodyUsed, false);
});

test("reject oversized, malformed or mislabeled uploads before storage", async () => {
  Object.assign(process.env, {
    CLOUDFLARE_ACCOUNT_ID: "test",
    R2_ACCESS_KEY_ID: "test",
    R2_SECRET_ACCESS_KEY: "test",
    R2_BUCKET_NAME: "test",
    STATIC_URL: "https://example.com",
  });
  const { r2Client } = await import("../lib/storage/r2Client");
  const commands: unknown[] = [];
  r2Client.send = (async (cmd: unknown) => {
    commands.push(cmd);
    return {};
  }) as typeof r2Client.send;
  const oversized = request();
  oversized.headers.set("content-length", "5000000");
  assert.equal((await POST(oversized)).status, 413);
  assert.equal((await POST(request())).status, 400);
  const invalid = new File(["not an image"], "x.png", { type: "image/png" });
  assert.equal((await POST(request(invalid))).status, 415);
  const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: "blue" } })
    .png()
    .toBuffer();
  assert.equal(
    (await POST(request(new File([bytes], "x.jpg", { type: "image/jpeg" })))).status,
    415,
  );
  assert.equal(commands.length, 0);
  const good = await POST(request(new File([bytes], "x.png", { type: "image/png" })));
  assert.equal(good.status, 200);
  assert.match((await good.json()).url, /^https:\/\/example.com\/exchange-business-card\//);
  assert.equal(commands.length, 1);
});
