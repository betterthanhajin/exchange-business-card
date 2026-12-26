import { decodeCard, encodeCard, parseCard, type Card } from "./card";
import { MAX_PAYLOAD_SIZE } from "./card-media";

export const OWN_CARDS = "wavecard.own.v2";
const LEGACY_CARD = "wavecard.own";
const LEGACY_DRAFT = "wavecard.draft";
export const LABEL_LIMIT = 24;

// IDs and labels belong to the local collection, never to a shared Card.
export type OwnCard = { id: string; label: string; card: Card };
export type OwnCards = { items: OwnCard[]; activeId: string };
export const emptyOwnCards: OwnCards = { items: [], activeId: "" };

export function currentCard(list: OwnCards) {
  return list.items.find((entry) => entry.id === list.activeId) ?? null;
}

export function isDraft(card: Card) {
  return !(card.email || card.phone || card.web || card.photo);
}

export function readOwnCards(store: Pick<Storage, "getItem">): OwnCards {
  const raw = store.getItem(OWN_CARDS);
  if (raw === null) {
    const items: OwnCard[] = [];
    const card = decodeCard(store.getItem(LEGACY_CARD) ?? "");
    if (card) items.push({ id: "original", label: "", card });
    const draft = parseCard(JSON.parse(store.getItem(LEGACY_DRAFT) ?? "null"), true);
    if (draft) items.push({ id: "draft", label: "", card: draft });
    return { items, activeId: items[0]?.id ?? "" };
  }

  const value = JSON.parse(raw);
  if (!Array.isArray(value?.items)) throw new Error("Invalid card collection");
  const ids = new Set<string>();
  const items: OwnCard[] = value.items.map((entry: OwnCard) => {
    const card = parseCard(entry?.card, true);
    if (
      !card ||
      encodeCard(card).length > MAX_PAYLOAD_SIZE ||
      typeof entry.id !== "string" ||
      !entry.id ||
      ids.has(entry.id) ||
      typeof entry.label !== "string" ||
      entry.label.length > LABEL_LIMIT
    )
      throw new Error("Invalid saved card");
    ids.add(entry.id);
    return { id: entry.id, label: entry.label, card };
  });
  if (items.length ? !ids.has(value.activeId) : value.activeId !== "")
    throw new Error("Invalid selection");
  return { items, activeId: value.activeId };
}

export function writeOwnCards(store: Pick<Storage, "setItem" | "removeItem">, list: OwnCards) {
  // Commit the selection and all cards together before updating older cached clients.
  store.setItem(OWN_CARDS, JSON.stringify(list));
  const card = currentCard(list)?.card;
  try {
    if (card && !isDraft(card)) store.setItem(LEGACY_CARD, encodeCard(card));
    else store.removeItem(LEGACY_CARD);
    if (card && isDraft(card)) store.setItem(LEGACY_DRAFT, JSON.stringify(card));
    else store.removeItem(LEGACY_DRAFT);
  } catch {
    // A failed compatibility write does not invalidate the committed collection.
  }
}

export function chooseOwnCard(list: OwnCards, id: string): OwnCards {
  if (id === list.activeId || !list.items.some((item) => item.id === id)) return list;
  return { ...list, activeId: id };
}

function checkVersion(list: OwnCards, previous: OwnCard) {
  const item = list.items.find((entry) => entry.id === previous.id);
  if (!item || item.label !== previous.label || encodeCard(item.card) !== encodeCard(previous.card))
    throw new Error("Card changed in another tab");
}

export function saveOwnCard(
  list: OwnCards,
  previous: OwnCard | null,
  card: Card,
  label: string,
): OwnCards {
  if (previous) checkVersion(list, previous);
  const entry = { id: previous?.id ?? crypto.randomUUID(), label: label.trim(), card };
  const items = previous
    ? list.items.map((item) => (item.id === entry.id ? entry : item))
    : [...list.items, entry];
  return { items, activeId: entry.id };
}

export function copyLabel(list: OwnCards, source: OwnCard) {
  const base =
    source.label.replace(/ 복사본(?: [0-9]+)?$/, "") || source.card.company || source.card.name;
  const used = new Set(list.items.map((item) => item.label));
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? " 복사본" : " 복사본 " + number;
    let prefix = "";
    for (const char of base) {
      if (prefix.length + char.length + suffix.length > LABEL_LIMIT) break;
      prefix += char;
    }
    const label = prefix.trimEnd() + suffix;
    if (!used.has(label)) return label;
  }
}

export function duplicateOwnCard(list: OwnCards, source: OwnCard, card: Card, label: string) {
  checkVersion(list, source);
  return saveOwnCard(list, null, card, label);
}

export function importOwnCard(list: OwnCards, card: Card) {
  const payload = encodeCard(card);
  const match = list.items.find((item) => encodeCard(item.card) === payload);
  return match ? chooseOwnCard(list, match.id) : saveOwnCard(list, null, card, "");
}

export function deleteOwnCard(list: OwnCards, previous: OwnCard): OwnCards {
  checkVersion(list, previous);
  const items = list.items.filter((item) => item.id !== previous.id);
  const next = items.find((item) => !isDraft(item.card)) ?? items[0];
  return { items, activeId: previous.id === list.activeId ? (next?.id ?? "") : list.activeId };
}

export function detachPhoto(list: OwnCards, url: string): OwnCards {
  if (!url || !list.items.some(({ card }) => card.photo === url)) return list;
  const items = list.items.map((item) =>
    item.card.photo === url ? { ...item, card: { ...item.card, photo: "" } } : item,
  );
  return { ...list, items };
}
