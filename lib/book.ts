import { decodeCard, encodeCard, type Card } from "./card";

export const BOOK = "wavecard.contacts";
export const MAX_BACKUP_CARDS = 5000;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export function encodeBackup(cards: Card[]) {
  return JSON.stringify({ format: BOOK, version: 1, cards: cards.map(encodeCard) });
}

function decodeEntries(entries: unknown): Card[] {
  if (!Array.isArray(entries)) throw new Error("Invalid contact list");
  return entries.map((entry) => {
    const card = typeof entry === "string" && decodeCard(entry);
    if (!card) throw new Error("Invalid contact");
    return card;
  });
}

export function parseBackup(text: string): Card[] {
  const file = JSON.parse(text);
  if (
    file?.format !== BOOK ||
    file.version !== 1 ||
    !Array.isArray(file.cards) ||
    !file.cards.length ||
    file.cards.length > MAX_BACKUP_CARDS
  )
    throw new Error("Invalid Wavecard backup");
  return decodeEntries(file.cards);
}

export function mergeBook(current: Card[], incoming: Card[]) {
  const seen = new Set(current.map(encodeCard));
  const additions = incoming.filter((card) => {
    const key = encodeCard(card);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    cards: [...additions, ...current],
    added: additions.length,
    skipped: incoming.length - additions.length,
  };
}

export function restoreBook(store: Pick<Storage, "getItem" | "setItem">, incoming: Card[]) {
  // Re-read at confirmation so a tab that saved a card during the preview is not overwritten.
  const current = decodeEntries(JSON.parse(store.getItem(BOOK) ?? "[]"));
  const result = mergeBook(current, incoming);
  if (result.added) store.setItem(BOOK, JSON.stringify(result.cards.map(encodeCard)));
  return result;
}
