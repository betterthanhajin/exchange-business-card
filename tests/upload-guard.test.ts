import { test } from "node:test";
import assert from "node:assert/strict";
import { createUploadGuard } from "../lib/storage/uploadGuard";

process.env.VERCEL = "1";
const human = { isHuman: true, isBot: false, isVerifiedBot: false, bypassed: false };

function upload(ip = "192.0.2.1") {
  return new Request("https://app.example/api/image-upload", {
    method: "POST",
    headers: {
      origin: "https://app.example",
      host: "app.example",
      "sec-fetch-site": "same-origin",
      "x-wavecard-upload": "1",
      "x-vercel-forwarded-for": ip,
    },
    body: new FormData(),
  });
}

test("check the exact origin, browser context and platform IP before checking BotID", async () => {
  let calls = 0;
  const guard = createUploadGuard(async () => {
    calls++;
    return human;
  });
  for (const [key, value] of [
    ["origin", ""],
    ["origin", "https://app.example:444"],
    ["origin", "https://app.example.evil.test"],
    ["host", "elsewhere.example"],
    ["sec-fetch-site", "same-site"],
    ["sec-fetch-site", "cross-site"],
    ["x-wavecard-upload", ""],
    ["x-vercel-forwarded-for", "not an IP"],
    ["x-vercel-forwarded-for", "192.0.2.1, 192.0.2.2"],
  ]) {
    const req = upload();
    if (value) req.headers.set(key, value);
    else req.headers.delete(key);
    assert.equal((await guard(req))?.status, 403);
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(calls, 0);
  assert.equal(await guard(upload("2001:db8::2")), null);
  assert.equal(calls, 1);
});

test("reject bots, bypasses, invalid results and verifier outages before reading the body", async () => {
  for (const verdict of [
    { ...human, isBot: true },
    { ...human, isVerifiedBot: true },
    { ...human, isHuman: false },
    { ...human, bypassed: true },
  ]) {
    const req = upload();
    const guard = createUploadGuard(async () => verdict);
    assert.equal((await guard(req))?.status, 403);
    assert.equal(req.bodyUsed, false);
  }
  const req = upload();
  const unavailable = createUploadGuard(async () => {
    throw new Error("offline");
  });
  assert.equal((await unavailable(req))?.status, 503);
  assert.equal(req.bodyUsed, false);
});

test("limit before verification, even for concurrent requests, and recover after a minute", async () => {
  let calls = 0;
  let now = 0;
  const guard = createUploadGuard(
    async () => {
      calls++;
      return human;
    },
    () => now,
  );
  const results = await Promise.all(Array.from({ length: 5 }, () => guard(upload())));
  assert.deepEqual(results, [null, null, null, null, null]);
  now += 1500;
  const req = upload();
  req.headers.set("x-forwarded-for", "192.0.2.99");
  const limited = await guard(req);
  assert.equal(limited?.status, 429);
  assert.equal(limited?.headers.get("retry-after"), "59");
  assert.equal(req.bodyUsed, false);
  assert.equal(calls, 5);
  assert.equal(await guard(upload("192.0.2.2")), null);
  now = 60_000;
  assert.equal(await guard(upload()), null);
});
