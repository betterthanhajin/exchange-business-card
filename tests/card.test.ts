import { test } from "node:test";
import assert from "node:assert/strict";
import {
  colors,
  designs,
  decodeCard,
  encodeCard,
  parseCard,
  readLink,
  vCard,
  type Card,
} from "../lib/card";
import { createAssembler, framePayload } from "../lib/audio-framing";

const card: Card = {
  name: "이,수진",
  role: "Product Designer",
  company: "도시;디자인",
  phone: "+82 10-0000-0000",
  email: "su@example.com",
  web: "https://example.com",
  theme: 2,
  design: "wave",
  photo: "",
};

test("UTF-8 contacts round trip through a link or ASCII sound payload", () => {
  const payload = encodeCard(card);
  assert.match(payload, /^W1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeCard(payload), card);
  assert.deepEqual(readLink("https://wave.example/#" + payload), card);
  assert.equal(readLink("javascript:alert(1)#" + payload), null);
  assert.equal(readLink("https://example.com"), null);
  assert.equal(parseCard({ ...card, web: "example.com" })?.web, "https://example.com");
});

test("invalid or untrusted data is rejected, including in shared payloads", () => {
  for (const payload of ["", "W1.%%", "W2.e30", "W1." + "a".repeat(1600), "W1.bnVsbA"]) {
    assert.equal(decodeCard(payload), null);
  }
  for (const change of [
    { name: " " },
    { name: "a".repeat(40) },
    { theme: 50 },
    { design: "unknown" },
    { design: 1 },
    { role: 5 },
    { phone: "0#*" },
    { email: "a@b.com\nURL:x" },
    { web: "javascript:alert(1)" },
    { web: "https://user:pass@host.net" },
    { photo: "http://host.net/card.jpg" },
    { phone: "", email: "", web: "" },
  ])
    assert.equal(parseCard({ ...card, ...change }), null);
});

test("vCard escapes reserved characters, folds at 75 octets and keeps Korean text intact", () => {
  const text = vCard({ ...card, company: "서울의 디자인 회사 ".repeat(4) + ";Lab" });
  assert.ok(text.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n"));
  assert.ok(text.endsWith("END:VCARD\r\n"));
  assert.ok(text.includes("FN:이\\,수진\r\n"));
  assert.ok(text.includes("TEL;TYPE=CELL:+82 10-0000-0000"));
  for (const line of text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(text.replaceAll("\r\n ", "").includes("서울의 디자인 회사 ".repeat(4) + "\\;Lab"));
});

test("photo cards require an HTTPS photo and never embed the image bytes", () => {
  const photo = {
    ...card,
    phone: "",
    email: "",
    web: "",
    photo: "https://cdn.example.com/exchange-business-card/id",
  };
  assert.deepEqual(decodeCard(encodeCard(photo)), photo);
  assert.equal(parseCard({ ...photo, photo: "data:text/plain,x" }), null);
});

test("preserve the only contact in a photo-only vCard", () => {
  const photo = "https://example.com/card.webp";
  assert.ok(
    vCard({ ...card, phone: "", web: "", email: "", photo }).includes("URL:" + photo + "\r\n"),
  );
});

test("a Wavecard saved before templates keeps its exact link and contact details", () => {
  // The same W1 string is stored locally and sent over both QR and audio.
  const old =
    "W1.WzAsIu2VnOyEnOycpCIsIlByb2R1Y3QgRGVzaWduZXIiLCJTdHVkaW8gV2F2ZSIsIjAxMC0wMDAwLTAwMDAiLCJzZW95dW5AZXhhbXBsZS5jb20iLCJodHRwczovL2V4YW1wbGUuY29tIiwiIl0";
  const restored = readLink("https://wave.example/#" + old);
  assert.ok(restored);
  assert.equal(restored.name, "한서윤");
  assert.equal(restored.company, "Studio Wave");
  assert.equal(restored.theme, 0);
  assert.equal(restored.design, "wave");
  assert.equal(encodeCard(restored), old);
});

test("every design and ink survive sharing and audio reassembly without changing the vCard", () => {
  assert.deepEqual(designs, ["wave", "minimal", "monogram", "geometric", "gradient", "dark"]);
  const seen = new Set<string>();
  for (const design of designs) {
    for (const theme of colors.keys()) {
      const next = { ...card, design, theme };
      const payload = encodeCard(next);
      assert.equal(seen.has(payload), false);
      seen.add(payload);
      assert.deepEqual(parseCard(next), next);
      assert.deepEqual(readLink("https://wave.example/#" + payload), next);
      const assemble = createAssembler();
      const frames = framePayload(payload, 123, 34);
      const decoded = frames.reverse().map(assemble).find(Boolean);
      assert.deepEqual(decodeCard(decoded || ""), next);
      assert.equal(vCard(next), vCard(card));
      assert.ok(payload.length <= encodeCard(card).length + 2);
    }
  }
});

test("unrecognized design, ink and non-numeric codes cannot be loaded", () => {
  const values = JSON.parse(Buffer.from(encodeCard(card).slice(3), "base64url").toString());
  for (const code of [-1, "0", 0.1, 9, 999, null, {}, []]) {
    values[0] = code;
    const invalid = "W1." + Buffer.from(JSON.stringify(values)).toString("base64url");
    assert.equal(decodeCard(invalid), null);
  }
});
