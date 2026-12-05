const LOCAL_DEV_ORIGINS = new Set([
  "http://localhost:3000",
  "http://localhost:5173"
]);

/**
 * CORS origin policy for CreatorOS. Preview origins must be explicitly listed
 * in CREATOROS_ALLOWED_ORIGINS; accepting every *.vercel.app origin is unsafe.
 * Configured non-local browser origins must use HTTPS.
 */
export function isAllowedCreatorOSOrigin(origin, configuredOrigins = []) {
  if (origin === "") return true; // non-browser clients do not send Origin
  if (typeof origin !== "string") return false;
  if (LOCAL_DEV_ORIGINS.has(origin)) return true;

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" ||
      parsed.origin !== origin || parsed.username || parsed.password ||
      parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return false;
  }

  return Array.isArray(configuredOrigins) && configuredOrigins.some((value) => value === origin);
}
