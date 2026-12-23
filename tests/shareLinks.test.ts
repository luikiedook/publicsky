import { describe, expect, it } from 'vitest';
import { buildShareUrl, parseDeepLinkFromUrl } from '../src/lib/api';

describe('Share deep-link URLs', () => {
  const austin = {
    id: 'austin-tx',
    name: 'Austin',
    state: 'TX',
    lat: 30.4007,
    lon: -97.7118,
  };

  it('encodes and parses a specific future hour deep link', () => {
    const url = buildShareUrl(
      austin,
      { hour: '2026-12-24T07:00' },
      'https://publicsky.app/',
    );
    expect(url).toContain('hour=2026-12-24T07%3A00');
    const parsed = parseDeepLinkFromUrl(new URL(url).search);
    expect(parsed).toEqual({ hour: '2026-12-24T07:00' });
  });

  it('encodes and parses a specific day, weekly view, and radar/wind tab', () => {
    const dayUrl = buildShareUrl(austin, { day: '2026-12-26' }, 'https://publicsky.app/');
    expect(parseDeepLinkFromUrl(new URL(dayUrl).search)).toEqual({ day: '2026-12-26' });

    const weeklyUrl = buildShareUrl(austin, { view: 'weekly' }, 'https://publicsky.app/');
    expect(parseDeepLinkFromUrl(new URL(weeklyUrl).search)).toEqual({ view: 'weekly' });

    const windUrl = buildShareUrl(
      austin,
      { tab: 'radar', mode: 'wind' },
      'https://publicsky.app/',
    );
    expect(parseDeepLinkFromUrl(new URL(windUrl).search)).toEqual({
      tab: 'radar',
      mode: 'wind',
    });
  });

  it('ignores malformed or unknown deep-link query values safely', () => {
    expect(parseDeepLinkFromUrl('?lat=30.4&lon=-97.7&name=Austin')).toBeNull();
    expect(parseDeepLinkFromUrl('?hour=not-a-date&day=12-24&view=hacked&tab=unknown')).toBeNull();
  });
});
