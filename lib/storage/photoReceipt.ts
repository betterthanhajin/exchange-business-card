import { createHash, randomBytes } from "node:crypto";

// A public ID is the digest of an independent, browser-only deletion receipt.
// The bucket key is always reconstructed here, never supplied by the caller.
function receipt(value: string) {
  const id = createHash("sha256").update(value).digest("base64url");
  const key = "exchange-business-card/" + id + ".webp";
  const url = process.env.STATIC_URL!.replace(/\/+$/, "") + "/" + key;
  const secure = process.env.VERCEL === "1";
  const name = (secure ? "__Secure-" : "") + "wc-photo-" + id.slice(0, 16);
  const attributes =
    "Path=/api/image-upload; HttpOnly; SameSite=Strict" + (secure ? "; Secure" : "");
  return {
    name,
    key,
    photo: { id, url, createdAt: Number(value.slice(0, 13)) },
    setCookie: name + "=" + value + "; Max-Age=31536000; " + attributes,
    clearCookie: name + "=; Max-Age=0; " + attributes,
  };
}

export function issueReceipt() {
  return receipt(Date.now() + "." + randomBytes(32).toString("base64url"));
}

export function readReceipts(request: Request) {
  const photos = [];
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const pair = part.trim();
    const index = pair.indexOf("=");
    const value = pair.slice(index + 1);
    if (index < 1 || !/^\d{13}\.[\w-]{43}$/.test(value)) continue;
    const item = receipt(value);
    if (pair.slice(0, index) === item.name) photos.push(item);
  }
  return photos.sort((a, b) => b.photo.createdAt - a.photo.createdAt);
}
