import { describe, expect, it } from 'vitest';
import {
  isAllowedApiOrigin,
  MIN_REFRESH_FLOOR_MS,
  shouldServeCachedForecast,
} from '../worker/lib/cachePolicy';

describe('worker/lib/cachePolicy', () => {
  it('enforces a minimum 3-minute cache floor even when ?nocache=1 is sent', () => {
    const now = 1_700_000_000_000;
    // Normal request always uses valid edge cache
    expect(shouldServeCachedForecast(now - 600_000, false, now)).toBe(true);
    // Forced refresh within 3 minutes still serves cached response
    expect(shouldServeCachedForecast(now - 60_000, true, now)).toBe(true);
    expect(shouldServeCachedForecast(now - (MIN_REFRESH_FLOOR_MS - 1), true, now)).toBe(true);
    // Forced refresh once >= 3 minutes old bypasses cache
    expect(shouldServeCachedForecast(now - MIN_REFRESH_FLOOR_MS, true, now)).toBe(false);
    expect(shouldServeCachedForecast(null, true, now)).toBe(false);
  });

  it('allows same-origin, non-browser, and local dev origins while blocking third-party scraping', () => {
    expect(isAllowedApiOrigin(null, 'https://publicsky.app')).toBe(true);
    expect(isAllowedApiOrigin('https://publicsky.app', 'https://publicsky.app')).toBe(true);
    expect(isAllowedApiOrigin('http://192.168.86.21:5173', 'http://localhost:5173')).toBe(true);
    expect(isAllowedApiOrigin('http://localhost:5173', 'http://localhost:5173')).toBe(true);

    expect(isAllowedApiOrigin('https://evil-scraper.example', 'https://publicsky.app')).toBe(false);
    expect(isAllowedApiOrigin('not-a-valid-url', 'https://publicsky.app')).toBe(false);
  });
});
