import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeCard, example, vCard } from "../lib/card";
import {
  BOOK,
  encodeBackup,
  parseBackup,
  restoreBook,
  readBook,
  updateBook,
  changeFolder,
  filterCards,
  type BookState,
  type BookCard,
} from "../lib/book";

const work = { ...example, email: "work@example.org" };
const marked: BookCard = { ...work, favorite: true, folder: "프로젝트" };
const state: BookState = { cards: [marked, example], folders: ["프로젝트", "친구"] };
function storeOf(cards = [example, work]) {
  const data = new Map([[BOOK, JSON.stringify(cards.map(encodeCard))]]);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test("old books round-trip, same-name cards keep independent marks and private data stays out of shared formats", () => {
  const store = storeOf([work, example]);
  const initial = readBook(store);
  assert.deepEqual(initial, { cards: [work, example], folders: [] });
  updateBook(store, initial, state);
  assert.deepEqual(readBook(store), state);
  assert.equal(encodeCard(marked), encodeCard(work));
  assert.equal(vCard(marked), vCard(work));
  assert.deepEqual(
    JSON.parse(store.getItem(BOOK)!).filter((v: unknown) => typeof v === "string"),
    [encodeCard(work), encodeCard(example)],
  );
});

test("create, rename and remove folders without changing favorites, contacts or ordering", () => {
  const added = changeFolder(state, null, "  고객 ");
  assert.deepEqual(added.folders, ["프로젝트", "친구", "고객"]);
  const renamed = changeFolder(added, "프로젝트", "업무");
  assert.deepEqual(renamed.cards, [{ ...marked, folder: "업무" }, example]);
  const removed = changeFolder(renamed, "업무", null);
  assert.deepEqual(removed, {
    folders: ["친구", "고객"],
    cards: [{ ...work, favorite: true }, example],
  });
  assert.deepEqual(state.cards, [marked, example]);
  for (const name of [" ", " 친구 ", "가".repeat(17), "미분류", "전체 폴더", "bad\nfolder"])
    assert.throws(() => changeFolder(state, null, name));
});

test("favorites combine with folder and text filters", () => {
  assert.deepEqual(filterCards(state.cards, "work", "프로젝트", true), [marked]);
  assert.deepEqual(filterCards(state.cards, "", "", false), [example]);
  assert.deepEqual(filterCards(state.cards, "", null, true), [marked]);
  assert.deepEqual(filterCards(state.cards, "", "친구", true), []);
  assert.deepEqual(filterCards(state.cards, " SEoYUN", null, false), [example]);
});

test("organized backup restores new contacts and preserves existing local choices for duplicates", () => {
  const raw = encodeBackup(state.cards);
  assert.deepEqual(parseBackup(raw), state.cards);
  const store = storeOf([]);
  restoreBook(store, parseBackup(raw));
  assert.deepEqual(readBook(store), { cards: state.cards, folders: ["프로젝트"] });
  const current = readBook(store);
  updateBook(store, current, changeFolder(current, "프로젝트", "직장"));
  assert.equal(restoreBook(store, parseBackup(raw)).added, 0);
  assert.equal(readBook(store).cards[0].folder, "직장");
  assert.deepEqual(parseBackup(encodeBackup([example])), [example]);
});

test("deleting a marked contact never transfers its star or folder to another card", () => {
  const store = storeOf([]);
  updateBook(store, readBook(store), state);
  updateBook(store, state, { ...state, cards: [example] });
  assert.deepEqual(readBook(store), { ...state, cards: [example] });
  restoreBook(store, [work]);
  assert.deepEqual(readBook(store), { ...state, cards: [work, example] });
});

test("invalid metadata, stale tabs and quota errors cannot overwrite a valid book", () => {
  const backup = JSON.parse(encodeBackup(state.cards));
  for (const organization of [
    null,
    {},
    { favorites: [4], folders: [] },
    {
      favorites: [],
      folders: [
        ["팀", [0]],
        ["회사", [0]],
      ],
    },
    { favorites: [], folders: [["", [1]]] },
    { favorites: [], folders: [["팀", [0.1]]] },
  ])
    assert.throws(() => parseBackup(JSON.stringify({ ...backup, organization })));
  const store = storeOf();
  const old = readBook(store);
  updateBook(store, old, state);
  assert.throws(() => updateBook(store, old, { ...old, cards: [] }));
  assert.throws(() =>
    updateBook(
      {
        ...store,
        setItem: () => {
          throw Error("quota");
        },
      },
      state,
      old,
    ),
  );
  assert.deepEqual(readBook(store), state);
});

test("restoring another book reuses an existing folder even if the spelling differs in case", () => {
  const store = storeOf();
  const before = readBook(store);
  updateBook(store, before, changeFolder(before, null, "Meetup"));
  restoreBook(store, [{ ...example, name: "한지우", folder: "meetup", favorite: true }]);
  const merged = readBook(store);
  assert.deepEqual(merged.folders, ["Meetup"]);
  assert.equal(merged.cards[0].folder, "Meetup");
  assert.equal(merged.cards[0].favorite, true);
});

test("a damaged record does not hide valid contacts or permit a partial overwrite", () => {
  const store = storeOf();
  const broken = JSON.stringify([encodeCard(work), "invalid"]);
  store.setItem(BOOK, broken);
  const view = readBook(store, true);
  assert.deepEqual(view.cards, [work]);
  assert.throws(() => updateBook(store, view, state));
  assert.equal(store.getItem(BOOK), broken);
});

test("the folder example includes one favorite and one unfiled card", () => {
  const cards = parseBackup(
    readFileSync(new URL("../examples/wavecard-folders.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    filterCards(cards, "", "업무", true).map((c) => c.name),
    ["윤서진"],
  );
  assert.deepEqual(
    filterCards(cards, "", "모임", false).map((c) => c.name),
    ["박지민"],
  );
  assert.deepEqual(
    filterCards(cards, "", "", false).map((c) => c.name),
    ["이서우"],
  );
});
