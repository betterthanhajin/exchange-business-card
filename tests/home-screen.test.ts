import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import manifest from "../app/manifest";
import { encodeCard, example } from "../lib/card";
import { readOwnCardLink } from "../lib/home-screen";

test("home screen launches at a stable address without a shared card or tracking data", () => {
  const app = manifest();
  assert.equal(app.display, "standalone");
  assert.equal(app.name, "Wavecard");
  assert.equal(app.short_name, app.name);
  assert.equal(app.id, "/");
  assert.equal(app.start_url, "/");
  assert.equal(app.scope, "/");
  assert.equal(app.lang, "ko");
});

test("Apple and manifest icons are opaque, square PNGs at their advertised sizes", async () => {
  const icons = manifest().icons || [];
  assert.ok(icons.some((icon) => icon.sizes === "192x192"));
  assert.ok(icons.some((icon) => icon.sizes === "512x512"));
  for (const { src, sizes } of [...icons, { src: "/apple-touch-icon.png", sizes: "180x180" }]) {
    const { width, height, format, hasAlpha } = await sharp("public" + src).metadata();
    assert.equal(format, "png");
    assert.equal(width, height);
    assert.equal(hasAlpha, false);
    assert.equal(width + "x" + height, sizes);
  }
});

test("import requires a complete own-site link and never adopts data from the launch URL", () => {
  const site = "https://wavecard.example";
  const link = site + "/#" + encodeCard(example);
  assert.deepEqual(readOwnCardLink(" " + link + " ", site), example);
  for (const value of [
    link.replace(site, site + ".other.test"),
    link.replace(site, "https://example@" + new URL(site).hostname),
    link.replace("/#", "/another/#"),
    link.replace("/#", "/?q=1#"),
    "javascript:void(0)",
    site + "/#W1.invalid",
    encodeCard(example),
    "",
  ])
    assert.equal(readOwnCardLink(value, site), null);
});

test("a card with a design, logo and portrait survives home screen transfer", async () => {
  const thumb = await sharp({ create: { width: 32, height: 32, channels: 3, background: "navy" } })
    .webp()
    .toBuffer();
  const image = thumb.toString("base64url");
  const card = { ...example, design: "dark" as const, logo: image, portrait: image };
  const origin = "https://wavecard.example";
  assert.deepEqual(readOwnCardLink(origin + "/#" + encodeCard(card), origin), card);
});
