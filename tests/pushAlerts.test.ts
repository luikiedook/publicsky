import { describe, expect, it } from 'vitest';
import type { WeatherAlert } from '../shared/types';
import {
  evaluateRainForPush,
  filterNewSevereAlerts,
  hashEndpointId,
  isInQuietHours,
} from '../worker/services/pushAlerts';

describe('Push Alerts evaluation logic', () => {
  it('handles overnight and daytime quiet hours accurately', () => {
    // 10 PM -> 7 AM overnight quiet window
    expect(isInQuietHours(22, 22, 7)).toBe(true);
    expect(isInQuietHours(23, 22, 7)).toBe(true);
    expect(isInQuietHours(0, 22, 7)).toBe(true);
    expect(isInQuietHours(6, 22, 7)).toBe(true);
    expect(isInQuietHours(7, 22, 7)).toBe(false);
    expect(isInQuietHours(14, 22, 7)).toBe(false);
    expect(isInQuietHours(21, 22, 7)).toBe(false);

    // Disabled quiet hours
    expect(isInQuietHours(23, null, null)).toBe(false);
  });

  it('detects upcoming rain starting in 15 min with Dark Sky-style headline', () => {
    const evalRes = evaluateRainForPush(
      {
        time: ['2026-12-23T12:00', '2026-12-23T12:15', '2026-12-23T12:30', '2026-12-23T12:45'],
        precipitation: [0, 0.02, 0.03, 0.01], // 0.02 in/15m = ~2.03 mm/hr (light rain)
        weather_code: [3, 61, 61, 61],
        temperature_2m: [54, 53, 53, 52],
      },
      54,
    );
    expect(evalRes.hasPrecip).toBe(true);
    expect(evalRes.shouldNotify).toBe(true);
    expect(evalRes.startsInMin).toBe(15);
    expect(evalRes.headline).toContain('starting in about 15 min');
    expect(evalRes.precipType).toBe('rain');
  });

  it('stays quiet for dry skies and trace-only drizzle', () => {
    const dry = evaluateRainForPush(
      {
        time: ['2026-12-23T12:00', '2026-12-23T12:15', '2026-12-23T12:30'],
        precipitation: [0, 0, 0],
      },
      65,
    );
    expect(dry.hasPrecip).toBe(false);
    expect(dry.shouldNotify).toBe(false);

    // 0.002 in/15m = ~0.20 mm/hr (trace drizzle -> don't spam push notifications)
    const trace = evaluateRainForPush(
      {
        time: ['2026-12-23T12:00', '2026-12-23T12:15', '2026-12-23T12:30'],
        precipitation: [0, 0.002, 0],
        weather_code: [3, 51, 3],
        temperature_2m: [60, 60, 60],
      },
      60,
    );
    expect(trace.hasPrecip).toBe(true);
    expect(trace.shouldNotify).toBe(false);
  });

  it('detects snow accurately when temperatures are freezing', () => {
    const snow = evaluateRainForPush(
      {
        time: ['2026-12-23T12:00', '2026-12-23T12:15', '2026-12-23T12:30'],
        precipitation: [0, 0, 0.04],
        snowfall: [0, 0, 0.4],
        weather_code: [3, 3, 73],
        temperature_2m: [28, 28, 27],
      },
      28,
    );
    expect(snow.shouldNotify).toBe(true);
    expect(snow.precipType).toBe('snow');
    expect(snow.headline.toLowerCase()).toContain('snow');
    expect(snow.startsInMin).toBe(30);
  });

  it('filters and deduplicates significant NWS alerts', () => {
    const alerts: WeatherAlert[] = [
      {
        id: 'urn:oid:1',
        event: 'Severe Thunderstorm Warning',
        severity: 'Severe',
        urgency: 'Immediate',
        headline: 'Severe Thunderstorm Warning until 4:00 PM',
        description: '',
        instruction: null,
        effective: null,
        expires: null,
        senderName: 'NWS',
      },
      {
        id: 'urn:oid:2',
        event: 'Special Weather Statement',
        severity: 'Minor',
        urgency: 'Expected',
        headline: 'Breezy afternoon',
        description: '',
        instruction: null,
        effective: null,
        expires: null,
        senderName: 'NWS',
      },
    ];

    const first = filterNewSevereAlerts(alerts, []);
    expect(first.toNotify).toHaveLength(1);
    expect(first.toNotify[0].id).toBe('urn:oid:1');
    expect(first.nextNotifiedIds).toContain('urn:oid:1');

    // Second pass should not re-alert the same warning
    const second = filterNewSevereAlerts(alerts, first.nextNotifiedIds);
    expect(second.toNotify).toHaveLength(0);
  });

  it('produces deterministic 32-hex-char endpoint hashes', async () => {
    const h1 = await hashEndpointId('https://fcm.googleapis.com/fcm/send/test-1');
    const h2 = await hashEndpointId('https://fcm.googleapis.com/fcm/send/test-1');
    const h3 = await hashEndpointId('https://fcm.googleapis.com/fcm/send/test-2');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toMatch(/^[0-9a-f]{32}$/);
  });
});
