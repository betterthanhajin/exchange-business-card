import { test } from "node:test";
import assert from "node:assert/strict";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { issueReceipt, readReceipts } from "../lib/storage/photoReceipt";
import { DELETE, GET, POST } from "../app/api/image-upload/route";
import { r2Client } from "../lib/storage/r2Client";

delete process.env.VERCEL;
const origin = "http://localhost";
const endpoint = origin + "/api/image-upload";
function request(method: string, cookie = "", id = "", body?: FormData) {
  return new Request(endpoint, {
    method,
    body,
    headers: { origin, cookie, "x-wavecard-upload": "1", "x-wavecard-photo": id },
  });
}

test("without storage settings, history and deletion are disabled", async () => {
  delete process.env.STATIC_URL;
  assert.equal((await DELETE(request("DELETE"))).status, 503);
  assert.equal((await GET(request("GET"))).status, 503);
});

test("only the browser with a matching private receipt can delete a specific upload", async () => {
  Object.assign(process.env, {
    CLOUDFLARE_ACCOUNT_ID: "mock",
    R2_ACCESS_KEY_ID: "mock",
    R2_SECRET_ACCESS_KEY: "mock",
    R2_BUCKET_NAME: "photos",
    STATIC_URL: "https://static.example/",
  });
  const writes: PutObjectCommand[] = [];
  const deletes: DeleteObjectCommand[] = [];
  let offline = true;
  r2Client.send = (async (command: unknown) => {
    if (command instanceof PutObjectCommand) writes.push(command);
    else if (command instanceof DeleteObjectCommand) {
      deletes.push(command);
      if (offline) throw new Error("storage offline");
    } else assert.fail("unexpected storage call");
    return {};
  }) as typeof r2Client.send;

  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  async function upload() {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "image/png" }), "card.png");
    const response = await POST(request("POST", "", "", form));
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie") || "";
    assert.match(header, /HttpOnly/i);
    assert.match(header, /SameSite=Strict/i);
    const cookie = header.split(";")[0];
    const data = await response.json();
    assert.match(data.photo.id, /^[\w-]{43}$/);
    assert.equal(data.photo.url, data.url);
    assert.equal(JSON.stringify(data).includes(cookie.split("=")[1]), false);
    return { cookie, photo: data.photo };
  }
  const first = await upload();
  const second = await upload();
  const { id, url } = first.photo;
  assert.notEqual(first.photo.id, second.photo.id);
  assert.equal(url, "https://static.example/" + writes[0].input.Key);
  assert.equal(writes[0].input.CacheControl, "private, no-store");
  const list = await GET(request("GET", first.cookie + "; " + second.cookie));
  assert.match(list.headers.get("cache-control") || "", /no-store/);
  assert.equal((await list.json()).photos.length, 2);
  assert.deepEqual((await (await GET(request("GET"))).json()).photos, []);
  const cross = request("DELETE", first.cookie, id);
  cross.headers.set("origin", "https://other.example");
  assert.equal((await DELETE(cross)).status, 403);
  assert.equal((await DELETE(request("DELETE", "", id))).status, 403);
  assert.equal((await DELETE(request("DELETE", second.cookie, id))).status, 403);
  assert.equal((await DELETE(request("DELETE", first.cookie, "../foreign.webp"))).status, 400);
  assert.equal(deletes.length, 0);
  const failure = await DELETE(request("DELETE", first.cookie, id));
  assert.equal(failure.status, 502);
  assert.equal(failure.headers.has("set-cookie"), false);
  offline = false;
  const removed = await DELETE(request("DELETE", first.cookie, id));
  assert.equal(removed.status, 200);
  assert.match(removed.headers.get("set-cookie") || "", /Max-Age=0/i);
  assert.equal(removed.headers.get("set-cookie")?.split("=")[0], first.cookie.split("=")[0]);
  assert.deepEqual(deletes[1].input, { Bucket: "photos", Key: writes[0].input.Key });
});

test("production receipts are secure, scoped and cannot be substituted by public IDs", () => {
  process.env.VERCEL = "1";
  process.env.STATIC_URL = "https://images.example";
  try {
    const item = issueReceipt();
    assert.match(item.setCookie, /^__Secure-wc-photo-/);
    assert.match(item.setCookie, /; Secure$/);
    assert.match(item.setCookie, /Path=\/api\/image-upload; HttpOnly; SameSite=Strict/);
    const forged = item.name + "=" + item.photo.createdAt + "." + item.photo.id;
    assert.equal(readReceipts(request("GET", forged)).length, 0);
  } finally {
    delete process.env.VERCEL;
  }
});
