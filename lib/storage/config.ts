export function storageEnabled() {
  return Boolean(
    (process.env.NODE_ENV !== "production" || process.env.VERCEL === "1") &&
    process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME &&
    process.env.STATIC_URL?.startsWith("https://"),
  );
}
