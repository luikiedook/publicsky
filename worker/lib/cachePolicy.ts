/**
 * Minimum age (3 minutes) before a client-requested ?nocache=1 refresh
 * is allowed to bypass Cloudflare's edge cache and spend upstream API quota.
 */
export const MIN_REFRESH_FLOOR_MS = 3 * 60 * 1000;

export function shouldServeCachedForecast(
  cachedAtMs: number | null,
  forceRefresh: boolean,
  nowMs = Date.now(),
  minRefreshMs = MIN_REFRESH_FLOOR_MS,
): boolean {
  if (!forceRefresh) return true;
  if (cachedAtMs === null || !Number.isFinite(cachedAtMs)) return false;
  return nowMs - cachedAtMs < minRefreshMs;
}

/**
 * Guard against third-party websites hotlinking PublicSky's /api/* edge endpoints.
 * Same-origin browser requests and non-browser requests without an Origin header are allowed.
 */
export function isAllowedApiOrigin(originHeader: string | null, requestOrigin: string): boolean {
  if (!originHeader || originHeader === 'null') return true;
  if (originHeader === requestOrigin) return true;

  try {
    const parsed = new URL(originHeader);
    // Allow local dev hosts (localhost / 127.0.0.1 / private LAN) during local testing
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.startsWith('192.168.') ||
      parsed.hostname.startsWith('10.')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}
