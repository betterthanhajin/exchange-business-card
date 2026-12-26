import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeCard, encodeCard, parseCard, readLink, vCard, type Card } from "../lib/card";

const card: Card = {
  name: "이,수진",
  role: "Product Designer",
  company: "도시;디자인",
  phone: "+82 10-0000-0000",
  email: "su@example.com",
  web: "https://example.com",
  theme: 2,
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
