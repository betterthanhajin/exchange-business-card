import { ASCII_CARD, MAX_PAYLOAD_SIZE, base64url, isThumbnail, type MediaSlot } from "./card-media";

export const limits = {
  name: 24,
  role: 38,
  company: 38,
  phone: 26,
  email: 90,
  web: 160,
  photo: 240,
};
// These indexes are part of the shared format. Append new entries, never reorder.
export const designs = ["wave", "minimal", "monogram", "geometric", "gradient", "dark"] as const;
export type Design = (typeof designs)[number];
export type Card = Record<keyof typeof limits, string> & {
  theme: number;
  design: Design;
} & Partial<Record<MediaSlot, string>>;

export const colors = ["#2954ef", "#20242c", "#f05e38", "#168777", "#9461df"];
export const blank: Card = {
  name: "",
  company: "",
  role: "",
  phone: "",
  email: "",
  web: "",
  theme: 0,
  design: "wave",
  photo: "",
};
export const example: Card = {
  ...blank,
  name: "한서윤",
  role: "Product Designer",
  company: "Studio Wave",
  phone: "010-0000-0000",
  email: "seoyun@example.com",
  web: "https://example.com",
};

function safeUrl(value: string, photo = false) {
  if (!value) return "";
  const link = !photo && !value.includes(":") ? "https://" + value : value;
  try {
    const url = new URL(link);
    if (
      !/^https?:\/\//i.test(link) ||
      !url.hostname.includes(".") ||
      (photo && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      /[\s\\]/.test(link) ||
      link.length > (photo ? limits.photo : limits.web)
    )
      return null;
    return link;
  } catch {
    return null;
  }
}

const fields = Object.keys(limits) as (keyof typeof limits)[];
export function parseCard(input: unknown, localDraft = false): Card | null {
  if (typeof input !== "object" || !input) return null;
  const data = input as Record<string, unknown>;
  const card = { ...blank };
  for (const key of fields) {
    const value = data[key];
    if (
      typeof value !== "string" ||
      value.length > limits[key] ||
      /[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u.test(value)
    )
      return null;
    card[key] = value.trim();
  }
  for (const slot of ["logo", "portrait"] as const) {
    const image = data[slot];
    if (image === undefined) continue;
    if (!isThumbnail(image)) return null;
    card[slot] = image;
  }
  const { theme, design: requested = "wave" } = data;
  const design = designs.find((id) => id === requested);
  if (!design) return null;
  if (typeof theme !== "number" || !Number.isInteger(theme) || !colors[theme]) return null;
  const web = safeUrl(card.web);
  if (web === null || safeUrl(card.photo, true) === null || !card.name) return null;
  if (
    card.phone &&
    (!/^\+?[\d ()-]+$/.test(card.phone) || card.phone.replace(/\D/g, "").length < 5)
  )
    return null;
  if (card.email && !/^[^\s@?&#,;:]+@[^\s@?&#,;:]+\.[^\s@?&#,;:]+$/.test(card.email)) return null;
  if (!localDraft && !(card.phone || card.email || web || card.photo)) return null;
  return { ...card, theme, design, web };
}

// W1 originally used the first number for ink alone. Reserve its units digit for
// ink so every old link still represents the wave design, with identical bytes.
const INKS_PER_DESIGN = 10;
export function encodeCard(card: Card) {
  const style = designs.indexOf(card.design) * INKS_PER_DESIGN + card.theme;
  const bytes = new TextEncoder().encode(JSON.stringify([style, ...fields.map((k) => card[k])]));
  const text = base64url(bytes);
  if (!card.logo && !card.portrait) return "W1." + text;
  return ["W2", text, card.logo || "-", card.portrait || "-"].join(".");
}

export function decodeCard(payload: string): Card | null {
  if (payload.length > MAX_PAYLOAD_SIZE || !ASCII_CARD.test(payload)) return null;
  try {
    const [version, text, logo, portrait] = payload.split(".");
    if (version === "W2" && logo === "-" && portrait === "-") return null;
    const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const values: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(values) || values.length !== fields.length + 1) return null;
    const style = values[0];
    if (!Number.isSafeInteger(style) || style < 0) return null;
    const design = designs[Math.floor(style / INKS_PER_DESIGN)];
    if (!design) return null;
    return parseCard({
      theme: style % INKS_PER_DESIGN,
      logo: logo === "-" ? undefined : logo,
      portrait: portrait === "-" ? undefined : portrait,
      design,
      ...Object.fromEntries(fields.map((key, i) => [key, values[i + 1]])),
    });
  } catch {
    return null;
  }
}

export function readLink(value: string) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? decodeCard(url.hash.slice(1)) : null;
  } catch {
    return null;
  }
}

function fold(line: string) {
  const encoder = new TextEncoder();
  let length = 0;
  let result = "";
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (length + size > 75) {
      result += "\r\n ";
      length = 1;
    }
    result += char;
    length += size;
  }
  return result;
}

export function vCard(card: Card) {
  const escape = (s: string) => s.replace(/[\\,;]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");
  return (
    [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:" + escape(card.name),
      "N:" + escape(card.name) + ";;;;",
      card.company && "ORG:" + escape(card.company),
      card.role && "TITLE:" + escape(card.role),
      card.phone && "TEL;TYPE=CELL:" + card.phone,
      card.email && "EMAIL;TYPE=INTERNET:" + card.email,
      card.web && "URL:" + card.web,
      card.photo && "URL:" + card.photo,
      "END:VCARD",
    ]
      .filter(Boolean)
      .map(fold)
      .join("\r\n") + "\r\n"
  );
}
