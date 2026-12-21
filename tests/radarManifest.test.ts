import { describe, expect, it } from 'vitest';
import {
  buildLibreWxrManifest,
  buildNoaaMrmsManifest,
  normalizeMrmsRegion,
  parseMrmsCapabilitiesTimes,
} from '../worker/services/radarManifest';
import {
  buildLibreWxrRadarTileUrl,
  buildLibreWxrSatelliteTileUrl,
  filterSatelliteCloudPixels,
  openFreeMapStyleUrl,
  resolveRadarTimeline,
} from '../src/features/radar/radarTiles';

describe('radar manifest & timeline helpers', () => {
  it('builds a clean past + now + future manifest from LibreWXR payload', () => {
    const past = Array.from({ length: 12 }, (_, i) => ({
      time: 1797850200 + i * 600,
      path: `/v2/radar/${1797850200 + i * 600}`,
    }));
    const nowcast = Array.from({ length: 6 }, (_, i) => ({
      time: 1797857400 + i * 600,
      path: `/v2/radar/${1797857400 + i * 600}`,
    }));
    const sat = Array.from({ length: 12 }, (_, i) => ({
      time: 1797848000 + i * 600,
      path: `/v2/satellite/${1797848000 + i * 600}`,
    }));

    const manifest = buildLibreWxrManifest({
      host: 'https://api.librewxr.net/',
      generated: 1797856850,
      radar: { past, nowcast },
      satellite: { infrared: sat },
    });

    expect(manifest).not.toBeNull();
    expect(manifest!.provider).toBe('librewxr');
    expect(manifest!.host).toBe('https://api.librewxr.net');
    // 9 past (last is 'now') + 6 future = 15 frames
    expect(manifest!.frames).toHaveLength(15);
    expect(manifest!.frames[8].kind).toBe('now');
    expect(manifest!.frames[9].kind).toBe('future');
    expect(manifest!.satelliteFrames).toHaveLength(9);

    const timeline = resolveRadarTimeline(manifest!, 'darksky', 'America/Chicago');
    expect(timeline.nowIndex).toBe(8);
    expect(timeline.hasFuture).toBe(true);
    expect(timeline.frames[8].offsetMinutes).toBe(0);
    expect(timeline.frames[0].offsetMinutes).toBe(-80);
    expect(timeline.frames[14].offsetMinutes).toBe(60);
    expect(timeline.frames[8].tileUrl).toContain('/512/{z}/{x}/{y}/8/1_1.png');
    expect(timeline.frames[8].satelliteId).toBeTruthy();
    expect(timeline.satellites[0].tileUrl).toContain('ps-clouds://dark/');
    expect(timeline.satellites[0].tileUrl).toContain('/512/{z}/{x}/{y}/0/0_0.png');
  });

  it('parses NOAA OpenGeo MRMS GetCapabilities timestamps and samples evenly', () => {
    const sampleXml = `
      <WMS_Capabilities>
        <Layer>
          <Dimension name="time" default="2026-12-21T12:30:00Z" units="ISO8601">
            2026-12-21T11:00:00Z,2026-12-21T11:10:00Z,2026-12-21T11:20:00Z,2026-12-21T11:30:00Z,2026-12-21T11:40:00Z,2026-12-21T11:50:00Z,2026-12-21T12:00:00Z,2026-12-21T12:10:00Z,2026-12-21T12:20:00Z,2026-12-21T12:30:00Z,2026-12-21T12:32:00Z,2026-12-21T12:34:00Z
          </Dimension>
        </Layer>
      </WMS_Capabilities>
    `;
    const times = parseMrmsCapabilitiesTimes(sampleXml);
    expect(times).toHaveLength(12);

    const fallback = buildNoaaMrmsManifest('conus', times);
    expect(fallback.provider).toBe('noaa-mrms');
    expect(fallback.frames.length).toBeLessThanOrEqual(10);
    expect(fallback.frames.at(-1)?.kind).toBe('now');
    expect(fallback.frames.at(-1)?.tileUrl).toContain('conus_bref_qcd');
    expect(fallback.frames.at(-1)?.tileUrl).toContain('WIDTH=512&HEIGHT=512');
    expect(fallback.frames.at(-1)?.tileUrl).toContain('TIME=2026-12-21T12%3A34%3A00Z');
  });

  it('falls back to a single live NOAA MRMS frame when timestamps are empty', () => {
    const liveOnly = buildNoaaMrmsManifest('hawaii', []);
    expect(liveOnly.frames).toHaveLength(1);
    expect(liveOnly.frames[0].kind).toBe('now');
    expect(liveOnly.frames[0].tileUrl).toContain('hawaii_bref_qcd');
  });

  it('uses Dark for dark mode, Positron for light mode, and removes clear-sky cloud haze', () => {
    expect(openFreeMapStyleUrl(true)).toBe('https://tiles.openfreemap.org/styles/dark');
    expect(openFreeMapStyleUrl(false)).toBe('https://tiles.openfreemap.org/styles/positron');
    expect(buildLibreWxrRadarTileUrl('https://api.librewxr.net', '/v2/radar/123', 'classic')).toBe(
      'https://api.librewxr.net/v2/radar/123/512/{z}/{x}/{y}/4/1_1.png',
    );
    expect(buildLibreWxrSatelliteTileUrl('https://api.librewxr.net', '/v2/satellite/123', true)).toBe(
      'ps-clouds://dark/https://api.librewxr.net/v2/satellite/123/512/{z}/{x}/{y}/0/0_0.png',
    );
    expect(buildLibreWxrSatelliteTileUrl('https://api.librewxr.net', '/v2/satellite/123', false)).toBe(
      'ps-clouds://light/https://api.librewxr.net/v2/satellite/123/512/{z}/{x}/{y}/0/0_0.png',
    );

    // Pixel 0: low-opacity clear-sky warm ground haze -> should become fully transparent
    // Pixel 1: dense bright cloud top -> should become crisp opaque white in dark mode
    const rgba = new Uint8ClampedArray([
      80, 80, 80, 50,
      195, 195, 195, 185,
    ]);
    filterSatelliteCloudPixels(rgba, true);
    expect(rgba[3]).toBe(0);
    expect(rgba[4]).toBe(238);
    expect(rgba[7]).toBeGreaterThan(180);

    expect(normalizeMrmsRegion('alaska')).toBe('alaska');
    expect(normalizeMrmsRegion('unknown')).toBe('conus');
  });
});
