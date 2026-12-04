const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HTTPS = value => {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
};

/**
 * Validate and normalize a rights/provenance record before an asset can be
 * accepted. This is policy-only: callers must persist it with the asset and
 * enforce authorization separately. Never infer rights from a URL alone.
 */
export function validateMediaRightsRecord(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Rights record is required');
  }

  const { sourceKind, sourceUrl, licenseId, evidenceUrl, evidenceRef,
    attribution, rightsConfirmed, generationId } = input;

  const normalized = { sourceKind };

  if (sourceUrl !== undefined) {
    if (!HTTPS(sourceUrl)) throw new TypeError('Source URL must be HTTPS without credentials');
    normalized.sourceUrl = new URL(sourceUrl).href;
  }

  switch (sourceKind) {
    case 'owner_upload':
      if (rightsConfirmed !== true) throw new TypeError('Owner rights confirmation is required');
      break;
    case 'cc0':
      if (licenseId !== 'CC0-1.0' || !normalized.sourceUrl || !HTTPS(evidenceUrl)) {
        throw new TypeError('CC0 license and evidence URL are required');
      }
      normalized.licenseId = licenseId;
      normalized.evidenceUrl = new URL(evidenceUrl).href;
      break;
    case 'cc_by':
      if (licenseId !== 'CC-BY-4.0' || !normalized.sourceUrl || !HTTPS(evidenceUrl)) {
        throw new TypeError('CC BY license and evidence URL are required');
      }
      if (typeof attribution !== 'string' || !attribution.trim() || attribution.length > 1000) {
        throw new TypeError('CC BY attribution is required');
      }
      normalized.licenseId = licenseId;
      normalized.evidenceUrl = new URL(evidenceUrl).href;
      normalized.attribution = attribution.trim();
      break;
    case 'licensed':
      if (typeof licenseId !== 'string' || !licenseId.trim() || licenseId.length > 200 ||
          !normalized.sourceUrl || typeof evidenceRef !== 'string' || !UUID.test(evidenceRef)) {
        throw new TypeError('License ID, source URL, and evidence reference are required');
      }
      normalized.licenseId = licenseId.trim();
      normalized.evidenceRef = evidenceRef.toLowerCase();
      break;
    case 'generated':
      if (typeof generationId !== 'string' || !UUID.test(generationId)) {
        throw new TypeError('Generation record ID is required');
      }
      normalized.generationId = generationId.toLowerCase();
      break;
    default:
      throw new TypeError('Unsupported media source kind');
  }

  return Object.freeze(normalized);
}
