// Keep thumbnails in the fragment and inside Quiet's bounded payload.
// Dots delimit fields. A single "-" denotes a missing image in W2.
export const MAX_PAYLOAD_SIZE = 1600;
export const ASCII_CARD = /^(?:W1\.[\w-]+|W2\.[\w-]+\.[\w-]+\.[\w-]+)$/;
export type MediaSlot = "logo" | "portrait";
export const MAX_THUMBNAIL_BYTES = 512;

export function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function thumbnailURL(value: string) {
  return (
    "data:image/webp;base64," +
    value
      .replaceAll("-", "+")
      .replaceAll("_", "/")
      .padEnd(Math.ceil(value.length / 4) * 4, "=")
  );
}

// Accept the encoder's single-frame VP8 or VP8L output only. No external URL,
// animation, metadata, or large bitmap from an incoming card is rendered.
export function isThumbnail(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil((MAX_THUMBNAIL_BYTES * 4) / 3) ||
    !/^[\w-]+$/.test(value)
  )
    return false;
  try {
    const raw = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    if (raw.length < 26 || raw.slice(0, 4) !== "RIFF" || raw.slice(8, 12) !== "WEBP") return false;
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const size = view.getUint32(16, true);
    if (view.getUint32(4, true) + 8 !== bytes.length || 20 + size + (size % 2) !== bytes.length)
      return false;
    let width, height;
    if (raw.slice(12, 16) === "VP8L" && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      if (bits >>> 29) return false;
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
    } else if (
      raw.slice(12, 16) === "VP8 " &&
      (bytes[20] & 1) === 0 &&
      raw.slice(23, 26) === "\x9d\x01\x2a"
    ) {
      width = view.getUint16(26, true);
      height = view.getUint16(28, true);
    } else return false;
    return width === height && width > 0 && width <= 96 && base64url(bytes) === value;
  } catch {
    return false;
  }
}
