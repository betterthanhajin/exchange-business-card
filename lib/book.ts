import { decodeCard, encodeCard, type Card } from "./card";

export const BOOK = "wavecard.contacts";
export const MAX_BACKUP_CARDS = 5000;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
export const FOLDER_LIMIT = 16;

export type BookCard = Card & { favorite?: boolean; folder?: string };
export type BookState = { cards: BookCard[]; folders: string[]; damaged?: boolean };
type Store = Pick<Storage, "getItem" | "setItem">;

function validName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= FOLDER_LIMIT &&
    name === name.trim() &&
    !["전체 폴더", "미분류"].includes(name) &&
    !/[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u.test(name)
  );
}

export function changeFolder(book: BookState, from: string | null, to: string | null): BookState {
  const name = to?.trim().normalize("NFC");
  if (from !== null && !book.folders.includes(from)) throw Error("없는 폴더예요.");
  if (to !== null && !validName(name))
    throw Error("전체 폴더와 미분류를 제외한 이름을 1~16자로 입력하세요.");
  if (
    name &&
    book.folders.some((item) => item !== from && item.toLowerCase() === name.toLowerCase())
  )
    throw Error("이미 같은 이름의 폴더가 있어요.");
  if (from === null && name) return { ...book, folders: [...book.folders, name] };
  const folders = book.folders.flatMap((item) => (item !== from ? [item] : name ? [name] : []));
  const cards = book.cards.map((card) => {
    if (card.folder !== from) return card;
    const next = { ...card };
    if (name) next.folder = name;
    else delete next.folder;
    return next;
  });
  return { cards, folders };
}

export function filterCards(
  cards: BookCard[],
  query: string,
  folder: string | null,
  favorites: boolean,
) {
  const search = query.trim().toLowerCase();
  return cards.filter(
    (c) =>
      (!favorites || c.favorite) &&
      (folder === null || (c.folder ?? "") === folder) &&
      [c.name, c.role, c.company, c.email, c.phone].join(" ").toLowerCase().includes(search),
  );
}

// Use positions only inside a single snapshot, never as stable contact identifiers.
// Shared W1/W2 payloads and address book files contain no organization data.
function organization(cards: BookCard[], names: string[] = []) {
  const groups = new Map<string, number[]>(names.map((name) => [name, []]));
  const favorites: number[] = [];
  cards.forEach(({ folder, favorite }, index) => {
    if (favorite) favorites.push(index);
    if (folder) {
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder)!.push(index);
    }
  });
  return groups.size || favorites.length ? { favorites, folders: Array.from(groups) } : undefined;
}

function decodeEntries(entries: unknown, metadata: unknown): BookState {
  if (!Array.isArray(entries)) throw Error("Invalid contact list");
  const cards: BookCard[] = entries.map((entry) => {
    const card = typeof entry === "string" && decodeCard(entry);
    if (!card) throw Error("Invalid contact");
    return card;
  });
  const folders: string[] = [];
  if (metadata === undefined) return { cards, folders };
  const meta = metadata as { favorites: unknown; folders: unknown };
  if (!Array.isArray(meta?.favorites) || !Array.isArray(meta.folders))
    throw Error("Invalid organization");
  function at(index: unknown) {
    if (typeof index !== "number" || !Number.isInteger(index) || !cards[index])
      throw Error("Invalid contact index");
    return cards[index];
  }
  for (const index of meta.favorites) at(index).favorite = true;
  const seen = new Set<string>();
  for (const group of meta.folders) {
    if (
      !Array.isArray(group) ||
      group.length !== 2 ||
      !validName(group[0]) ||
      !Array.isArray(group[1])
    )
      throw Error("Invalid folder");
    const [name, indices] = group;
    if (seen.has(name.toLowerCase())) throw Error("Duplicate folder");
    seen.add(name.toLowerCase());
    folders.push(name);
    for (const index of indices) {
      const card = at(index);
      if (card.folder) throw Error("Multiple folders");
      card.folder = name;
    }
  }
  return { cards, folders };
}

export function encodeBackup(cards: BookCard[]) {
  return JSON.stringify({
    format: BOOK,
    version: 1,
    cards: cards.map(encodeCard),
    organization: organization(cards),
  });
}

export function parseBackup(text: string): BookCard[] {
  const file = JSON.parse(text);
  if (
    file?.format !== BOOK ||
    file.version !== 1 ||
    !Array.isArray(file.cards) ||
    !file.cards.length ||
    file.cards.length > MAX_BACKUP_CARDS
  )
    throw Error("Invalid Wavecard backup");
  return decodeEntries(file.cards, file.organization).cards;
}

// The original reader ignores non-string entries. A single optional trailer lets
// us commit cards and their organization with one atomic localStorage write.
function serialize(book: BookState) {
  const payloads = book.cards.map(encodeCard);
  const meta = organization(book.cards, book.folders);
  return JSON.stringify(meta ? [...payloads, { organization: meta }] : payloads);
}

export function readBook(store: Pick<Storage, "getItem">, recover = false): BookState {
  const data = JSON.parse(store.getItem(BOOK) ?? "[]");
  if (!Array.isArray(data)) throw Error("Invalid book");
  const last = data[data.length - 1];
  const metadata = last?.organization === undefined ? undefined : data.pop().organization;
  try {
    return decodeEntries(data, metadata);
  } catch (error) {
    if (!recover) throw error;
    // Never apply positional metadata to a partially readable list. Mutations always use strict mode.
    const cards = data.flatMap((entry) =>
      typeof entry === "string" ? (decodeCard(entry) ?? []) : [],
    );
    return { cards, folders: [], damaged: true };
  }
}

export function updateBook(store: Store, previous: BookState, next: BookState) {
  if (serialize(readBook(store)) !== serialize(previous))
    throw Error("Book changed in another tab");
  store.setItem(BOOK, serialize(next));
}

export function mergeBook(current: BookCard[], incoming: BookCard[]) {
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

export function restoreBook(store: Store, incoming: BookCard[]) {
  const current = readBook(store);
  const names = new Map(current.folders.map((name) => [name.toLowerCase(), name]));
  const result = mergeBook(
    current.cards,
    incoming.map((card) => {
      if (!card.folder) return card;
      const key = card.folder.toLowerCase();
      const name = names.get(key);
      if (name) return { ...card, folder: name };
      names.set(key, card.folder);
      return card;
    }),
  );
  if (result.added) store.setItem(BOOK, serialize({ ...current, cards: result.cards }));
  return result;
}
