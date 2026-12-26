import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeCard, example, blank } from "../lib/card";
import {
  OWN_CARDS,
  readOwnCards,
  writeOwnCards,
  currentCard,
  saveOwnCard,
  copyLabel,
  duplicateOwnCard,
  deleteOwnCard,
  chooseOwnCard,
  detachPhoto,
  isDraft,
  importOwnCard,
} from "../lib/own-cards";

function memory() {
  const data = new Map([["wavecard.contacts", '["received"]']]);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}
const work = { ...example, email: "work@example.org", design: "dark" as const };
const draft = { ...blank, name: "임시" };

test("legacy W1 and draft survive first switch, with no changes to the received book", () => {
  const store = memory();
  store.setItem("wavecard.own", encodeCard(example));
  store.setItem("wavecard.draft", JSON.stringify(draft));
  const first = readOwnCards(store);
  assert.equal(store.getItem(OWN_CARDS), null);
  assert.equal(encodeCard(currentCard(first)!.card), encodeCard(example));
  assert.equal(isDraft(first.items[1].card), true);
  const switched = chooseOwnCard(first, first.items[1].id);
  writeOwnCards(store, switched);
  const restored = readOwnCards(store);
  assert.equal(currentCard(restored)?.card.name, draft.name);
  assert.equal(restored.items.length, 2);
  assert.equal(store.getItem("wavecard.own"), null);
  assert.equal(store.getItem("wavecard.contacts"), '["received"]');
});

test("two cards with the same name retain their own labels, designs and contact details", () => {
  const store = memory();
  const first = saveOwnCard(readOwnCards(store), null, example, "개인용");
  const second = saveOwnCard(first, null, work, " 업무용 ");
  assert.equal(currentCard(second)?.label, "업무용");
  const changed = saveOwnCard(second, currentCard(second), { ...work, theme: 3 }, "회사");
  writeOwnCards(store, changed);
  const loaded = readOwnCards(store);
  assert.equal(currentCard(loaded)?.card.theme, 3);
  assert.equal(loaded.items.length, 2);
  assert.equal(encodeCard(loaded.items[0].card), encodeCard(example));
  assert.equal(store.getItem("wavecard.own"), encodeCard({ ...work, theme: 3 }));
  const personal = chooseOwnCard(loaded, first.activeId);
  assert.equal(currentCard(personal)?.label, "개인용");
  assert.equal(chooseOwnCard(personal, "missing"), personal);
  const only = deleteOwnCard(personal, currentCard(personal)!);
  assert.equal(currentCard(only)?.label, "회사");
  const empty = deleteOwnCard(only, currentCard(only)!);
  writeOwnCards(store, empty);
  assert.equal(currentCard(readOwnCards(store)), null);
  assert.equal(store.getItem("wavecard.own"), null);
});

test("stale edits cannot overwrite a different or deleted card, imports never overwrite", () => {
  const first = saveOwnCard(readOwnCards(memory()), null, work, "업무");
  const before = currentCard(first)!;
  const added = importOwnCard(first, example);
  assert.equal(added.items.length, 2);
  const again = importOwnCard(added, work);
  assert.equal(again.items.length, 2);
  assert.equal(currentCard(again)?.label, "업무");
  const edited = saveOwnCard(added, before, { ...work, theme: 1 }, "업무");
  assert.equal(edited.items[1].card.email, example.email);
  assert.throws(() => saveOwnCard(edited, before, work, "다른 탭"));
  assert.throws(() => deleteOwnCard(edited, before));
  assert.throws(() => saveOwnCard(deleteOwnCard(first, before), before, work, "다른 탭"));
});

test("removing a server photo updates every affected card and only drafts those without contact", () => {
  const photo = "https://images.example.org/card.webp";
  const first = saveOwnCard(readOwnCards(memory()), null, { ...work, photo }, "직장");
  const second = saveOwnCard(first, null, { ...draft, photo }, "개인");
  const third = saveOwnCard(second, null, example, "기타");
  const next = detachPhoto(third, photo);
  assert.equal(next.items[0].card.photo, "");
  assert.equal(isDraft(next.items[0].card), false);
  assert.equal(isDraft(next.items[1].card), true);
  assert.equal(currentCard(next)?.id, third.activeId);
  assert.equal(next.items[2], third.items[2]);
  assert.equal(detachPhoto(next, photo), next);
});

test("broken collections and storage failures cannot replace the original card", () => {
  const store = memory();
  store.setItem("wavecard.own", encodeCard(example));
  const next = saveOwnCard(readOwnCards(store), null, work, "회사");
  assert.throws(() =>
    writeOwnCards(
      {
        ...store,
        setItem() {
          throw new Error("quota");
        },
      },
      next,
    ),
  );
  assert.equal(store.getItem("wavecard.own"), encodeCard(example));
  store.setItem(OWN_CARDS, "{");
  assert.throws(() => readOwnCards(store));
  store.setItem(OWN_CARDS, JSON.stringify({ ...next, items: [next.items[0], next.items[0]] }));
  assert.throws(() => readOwnCards(store));
});

test("copies get a distinct private label and never replace an identical card", () => {
  const list = saveOwnCard(readOwnCards(memory()), null, work, "");
  const source = currentCard(list)!;
  const label = copyLabel(list, source);
  assert.equal(label, work.company + " 복사본");
  const copied = duplicateOwnCard(list, source, work, label);
  assert.equal(copied.items.length, 2);
  assert.notEqual(copied.activeId, source.id);
  assert.deepEqual(copied.items[0], source);
  assert.equal(copyLabel(copied, currentCard(copied)!), label + " 2");
  assert.throws(() => duplicateOwnCard(deleteOwnCard(list, source), source, work, label));
  const changed = saveOwnCard(list, source, example, "변경");
  assert.throws(() => duplicateOwnCard(changed, source, work, label));
});

test("copy labels fall back to the name and fit the limit without splitting a character", () => {
  const list = saveOwnCard(readOwnCards(memory()), null, draft, "");
  assert.equal(copyLabel(list, currentCard(list)!), draft.name + " 복사본");
  const prefix = "가".repeat(19);
  const long = saveOwnCard(list, null, work, prefix + "𠮷가");
  const source = currentCard(long)!;
  const label = copyLabel(long, source);
  assert.equal(label, prefix + " 복사본");
  const copied = duplicateOwnCard(long, source, work, label);
  assert.equal(copyLabel(copied, source), "가".repeat(18) + " 복사본 2");
});
