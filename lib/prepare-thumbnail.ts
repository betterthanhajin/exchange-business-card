import { base64url, isThumbnail, MAX_THUMBNAIL_BYTES, type MediaSlot } from "./card-media";

// The two thumbnails must leave room for the contact in a single QR/audio payload.
function draw(image: HTMLImageElement, slot: MediaSlot, edge: number, transparent: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = edge;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  context.imageSmoothingQuality = "high";
  if (!transparent) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, edge, edge);
  }
  const { naturalWidth: width, naturalHeight: height } = image;
  const side = slot === "logo" ? Math.max(width, height) : Math.min(width, height);
  const scale = edge / side;
  context.drawImage(
    image,
    (edge - width * scale) / 2,
    (edge - height * scale) / 2,
    width * scale,
    height * scale,
  );
  return context.getImageData(0, 0, edge, edge);
}

export async function prepareThumbnail(file: File, slot: MediaSlot) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 50_000_000
    )
      throw new Error("Image too large");
    const { default: encode } = await import("@jsquash/webp/encode");
    const limit = slot === "logo" ? 416 : MAX_THUMBNAIL_BYTES;
    // Prefer crisp, transparent logos. For textured images trade resolution for detail.
    for (const [edge, quality] of [
      [64, 84],
      [56, 68],
      [48, 54],
      [40, 44],
      [32, 35],
      [24, 28],
      [16, 20],
    ]) {
      if (slot === "logo" && edge >= 32) {
        const exact = await encode(draw(image, slot, edge, true), { lossless: 1, method: 4 });
        if (exact.byteLength <= limit) {
          const value = base64url(new Uint8Array(exact));
          if (isThumbnail(value)) return value;
        }
      }
      const compressed = await encode(draw(image, slot, edge, false), { quality });
      if (compressed.byteLength <= limit) {
        const value = base64url(new Uint8Array(compressed));
        if (isThumbnail(value)) return value;
      }
    }
    throw new Error("Image cannot fit card");
  } finally {
    URL.revokeObjectURL(url);
  }
}
