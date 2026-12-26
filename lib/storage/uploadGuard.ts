import { isIP } from "node:net";
import { checkBotId } from "botid/server";

const WINDOW_MS = 60_000;
const LIMIT = 5;
const MAX_CLIENTS = 4096;
type Verdict = Pick<
  Awaited<ReturnType<typeof checkBotId>>,
  "isHuman" | "isBot" | "isVerifiedBot" | "bypassed"
>;

function deny(status: number, error: string, headers?: HeadersInit) {
  return Response.json({ error }, { status, headers });
}

function isSameOrigin(request: Request, vercel: boolean) {
  const { headers } = request;
  const url = new URL(request.url);
  // Next can use an internal URL behind the proxy. Match the public Host, including the port.
  const host = headers.get("host") || url.host;
  const origin = (vercel ? "https:" : url.protocol) + "//" + host;
  const site = headers.get("sec-fetch-site");
  return (
    headers.get("origin") === origin &&
    (site === null || site === "same-origin") &&
    headers.get("x-wavecard-upload") === "1"
  );
}

// One bounded sliding window per warm instance. Never trust client-supplied X-Forwarded-For.
export function createUploadGuard(
  verify: () => Promise<Verdict> = () =>
    checkBotId({
      advancedOptions: { checkLevel: "basic" },
      developmentOptions: { isDevelopment: false },
    }),
  clock = Date.now,
) {
  const attempts = new Map<string, number[]>();
  function retryIn(ip: string) {
    const now = clock();
    const cutoff = now - WINDOW_MS;
    // Entries are ordered by the last admitted attempt.
    for (const [key, times] of attempts) {
      if (times[times.length - 1] > cutoff) break;
      attempts.delete(key);
    }
    const recent = (attempts.get(ip) || []).filter((time) => time > cutoff);
    if (recent.length >= LIMIT) return Math.ceil((recent[0] - cutoff) / 1000);
    if (!recent.length && attempts.size >= MAX_CLIENTS) return WINDOW_MS / 1000;
    attempts.delete(ip);
    attempts.set(ip, [...recent, now]);
    return 0;
  }

  return async (request: Request) => {
    const vercel = process.env.VERCEL === "1";
    if (!isSameOrigin(request, vercel)) return deny(403, "Invalid upload source");
    const ip = vercel ? request.headers.get("x-vercel-forwarded-for") : "127.0.0.1";
    if (!ip || !isIP(ip)) return deny(403, "Missing client address");
    const wait = retryIn(ip);
    if (wait) return deny(429, "Too many uploads", { "Retry-After": String(wait) });

    if (vercel) {
      try {
        const result = await verify();
        if (
          result.isHuman !== true ||
          result.isBot !== false ||
          result.isVerifiedBot ||
          result.bypassed
        ) {
          return deny(403, "Upload verification failed");
        }
      } catch {
        return deny(503, "Upload verification unavailable");
      }
    }
    return null;
  };
}
