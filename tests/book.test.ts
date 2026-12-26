import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import { encodeCard, example } from "../lib/card";
import { BOOK, encodeBackup, parseBackup, mergeBook, restoreBook } from "../lib/book";

const work = { ...example, email: "work@example.org", design: "dark" as const };
const other = { ...example, name: "조,수연" };

function storage(cards = [example]) {
  const data = new Map([
    ["wavecard.contacts", JSON.stringify(cards.map(encodeCard))],
    ["wavecard.own.v2", "unrelated"],
  ]);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test("versioned backups preserve both W1 and W2 content in book order", async () => {
  const logo = (
    await sharp({ create: { width: 32, height: 32, channels: 3, background: "red" } })
      .webp()
      .toBuffer()
  ).toString("base64url");
  const cards = [example, { ...work, logo, portrait: logo, photo: "https://example.org/p.webp" }];
  const text = encodeBackup(cards);
  assert.deepEqual(JSON.parse(text), {
    format: "wavecard.contacts",
    version: 1,
    cards: cards.map(encodeCard),
  });
  assert.deepEqual(parseBackup(text), cards);
  assert.deepEqual(restoreBook(storage([]), parseBackup(text)).cards, cards);
});

test("merge skips repeats within the file and in storage, but keeps different cards with the same name", () => {
  const incoming = [work, example, work, other];
  const result = mergeBook([example], incoming);
  assert.deepEqual(result, { cards: [work, other, example], added: 2, skipped: 2 });
  assert.deepEqual(mergeBook(result.cards, incoming), {
    cards: result.cards,
    added: 0,
    skipped: 4,
  });
  assert.equal(mergeBook([example], [{ ...example, theme: 2 }]).added, 1);
});

test("rejects wrong formats, empty, future, oversized and partially damaged backups", () => {
  const data = JSON.parse(encodeBackup([example]));
  for (const text of [
    "",
    "{",
    "null",
    "BEGIN:VCARD",
    "[]",
    JSON.stringify({ ...data, version: 2 }),
    JSON.stringify({ ...data, format: "other" }),
    ...[
      [],
      [0],
      [data.cards[0], "W1.bm90"],
      [null],
      [example],
      ["W1." + "a".repeat(1601)],
      Array(5001).fill(data.cards[0]),
    ].map((cards) => JSON.stringify({ ...data, cards })),
  ]) {
    assert.throws(() => parseBackup(text));
  }
});

test("restore re-reads the book, commits once, and never writes for duplicate-only files", () => {
  const store = storage([other, example]);
  let writes = 0;
  const tracked = {
    ...store,
    setItem: (key: string, value: string) => {
      writes++;
      store.setItem(key, value);
    },
  };
  const result = restoreBook(tracked, [work, example, work]);
  assert.deepEqual(result, { cards: [work, other, example], added: 1, skipped: 2 });
  assert.equal(store.getItem(BOOK), JSON.stringify(result.cards.map(encodeCard)));
  assert.equal(store.getItem("wavecard.own.v2"), "unrelated");
  assert.equal(restoreBook(tracked, [work, example]).added, 0);
  assert.equal(writes, 1);
});

test("storage quota errors and unreadable local entries never overwrite the book", () => {
  const store = storage();
  const initial = store.getItem(BOOK);
  assert.throws(() =>
    restoreBook(
      {
        ...store,
        setItem: () => {
          throw Error("quota");
        },
      },
      [work],
    ),
  );
  assert.equal(store.getItem(BOOK), initial);
  for (const broken of ["{", "{}", JSON.stringify([encodeCard(example), "bad"])]) {
    store.setItem(BOOK, broken);
    assert.throws(() => restoreBook(store, [work]));
    assert.equal(store.getItem(BOOK), broken);
  }
});

test("the published sample stays compatible with the Wavecard v1 backup reader", () => {
  const sample = readFileSync(new URL("../examples/wavecard-sample.json", import.meta.url), "utf8");
  assert.deepEqual(
    parseBackup(sample).map((card) => [card.name, card.email, card.design]),
    [
      ["김수연", "su@example.org", "geometric"],
      ["이하늘", "sky@example.org", "dark"],
    ],
  );
});
