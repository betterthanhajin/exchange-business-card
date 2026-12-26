import sharp from "sharp";
import { createUploadGuard } from "@/lib/storage/uploadGuard";
import { storageEnabled } from "@/lib/storage/config";
import { uploadImageFile } from "@/lib/storage/r2Client";

export const maxDuration = 30;
const MAX_FILE = 4 * 1024 * 1024;
const MAX_BODY = MAX_FILE + 64 * 1024;
const guard = createUploadGuard();

function error(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

async function readFile(request: Request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) {
      await reader.cancel();
      return 413 as const;
    }
    chunks.push(value);
  }
  const form = await new Response(new Blob(chunks), { headers: request.headers }).formData();
  return Array.from(form.keys()).length === 1 ? form.get("file") : null;
}

export async function POST(request: Request) {
  if (!storageEnabled()) return error(503, "Photo storage is disabled");
  if (Number(request.headers.get("content-length")) > MAX_BODY)
    return error(413, "Upload too large");
  if (!/^multipart\/form-data\s*;/i.test(request.headers.get("content-type") || ""))
    return error(415, "Expected multipart form data");
  const denied = await guard(request);
  if (denied) return denied;
  const file = await readFile(request).catch(() => null);
  if (file === 413) return error(413, "Upload too large");
  if (!(file instanceof Blob) || !file.size) return error(400, "Invalid file");
  if (file.size > MAX_FILE) return error(413, "Upload too large");
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    return error(415, "Unsupported format");

  let image: Buffer;
  try {
    const input = sharp(await file.arrayBuffer(), { limitInputPixels: 25_000_000 });
    const info = await input.metadata();
    if (file.type !== "image/" + info.format || (info.pages ?? 1) !== 1)
      return error(415, "Expected a single still image");
    image = await input
      .rotate()
      .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  } catch {
    return error(415, "Invalid image");
  }

  try {
    const url = await uploadImageFile(image);
    return Response.json({ success: true, url });
  } catch {
    return error(502, "Photo storage unavailable");
  }
}
