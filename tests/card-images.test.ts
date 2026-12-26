import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { decodeCard, encodeCard, example, parseCard, readLink, vCard } from "../lib/card";
import { createAssembler, framePayload } from "../lib/audio-framing";

async function thumbnail(size: number, lossless: boolean) {
  const data = await sharp({
    create: { width: size, height: size, channels: 3, background: "#275def" },
  })
    .webp({ lossless })
    .toBuffer();
  return data.toString("base64url");
}

test("logo, portrait and optional photo link travel together without changing plain cards", async () => {
  const logo = await thumbnail(48, true);
  const portrait = await thumbnail(56, false);
  for (const images of [{ logo }, { portrait }, { logo, portrait }]) {
    const plain = { ...example, photo: "https://example.com/print.webp" };
    const card = { ...plain, ...images };
    const encoded = encodeCard(card);
    assert.ok(encoded.startsWith("W2."));
    assert.deepEqual(parseCard(card), card);
    assert.deepEqual(readLink("https://example.com/#" + encoded), card);
    const read = createAssembler();
    const received = framePayload(encoded, 100, 34).reverse().map(read).find(Boolean);
    assert.deepEqual(decodeCard(received!), card);
    assert.equal(vCard(card), vCard(plain));
  }
  assert.ok(encodeCard(example).startsWith("W1."));
});

test("shared art accepts only bounded, embedded still images, never requests for remote media", async () => {
  const valid = await thumbnail(32, false);
  const broken = Buffer.from(valid, "base64url");
  broken.writeUInt32LE(10000, 4);
  for (const logo of [
    "https://example.com/private.jpg",
    "data:image/svg+xml;base64,PHN2Zy8+",
    Buffer.from("<svg/>").toString("base64url"),
    await thumbnail(512, true),
    await thumbnail(512, false),
    broken.toString("base64url"),
    valid.slice(0, -3),
    1,
    {},
    null,
  ]) {
    assert.equal(parseCard({ ...example, logo }), null);
    assert.equal(parseCard({ ...example, portrait: logo }), null);
  }
  const plain = encodeCard(example).slice(3);
  for (const suffix of ["-.-", "x.-", valid + ".-.extra", valid + "."]) {
    assert.equal(decodeCard("W2." + plain + "." + suffix), null);
  }
  assert.equal(decodeCard("W1." + plain + "." + valid + ".-"), null);
  assert.equal(parseCard({ ...example, logo: valid, phone: "", web: "", email: "" }), null);
});
