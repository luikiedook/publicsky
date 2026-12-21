export interface RadarFrame {
  id: string;
  label: string;
  kind: 'past' | 'now' | 'future' | 'live-mrms';
  offsetMinutes: number;
  tileUrl: string;
}

export function openFreeMapStyleUrl(dark: boolean): string {
  return dark
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/positron';
}

export function buildMrmsWmsTileUrl(region: 'alaska' | 'hawaii' | 'carib'): string {
  const layer = `${region}_bref_qcd`;
  return `https://opengeo.ncep.noaa.gov/geoserver/${region}/${layer}/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=${layer}&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}`;
}

export function buildLiveRadarTileUrl(
  mode: 'conus' | 'mrms',
  mrmsRegion: 'alaska' | 'hawaii' | 'carib' | null,
): string {
  if (mode === 'conus') {
    return 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q/{z}/{x}/{y}.png';
  }
  return buildMrmsWmsTileUrl(mrmsRegion ?? 'hawaii');
}

/**
 * Build the complete frame list for CONUS (50 min past NEXRAD + Now + 3h HRRR precip-type future)
 * or a single live NOAA MRMS frame for Alaska / Hawaii / Puerto Rico.
 */
export function buildRadarFrames(
  mode: 'conus' | 'mrms',
  mrmsRegion: 'alaska' | 'hawaii' | 'carib' | null,
  timezone: string,
): RadarFrame[] {
  const now = new Date();
  // Round current time down to nearest 5 minutes for neat display timestamps
  const baseMs = Math.floor(now.getTime() / (5 * 60_000)) * (5 * 60_000);

  const fmtTime = (ms: number) => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: timezone,
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
  };

  if (mode !== 'conus') {
    const region = mrmsRegion ?? 'hawaii';
    return [
      {
        id: `mrms-${region}`,
        label: `Live (${fmtTime(baseMs)})`,
        kind: 'live-mrms',
        offsetMinutes: 0,
        tileUrl: buildMrmsWmsTileUrl(region),
      },
    ];
  }

  const frames: RadarFrame[] = [];

  // Past NEXRAD loop: -50m to -5m in 5-min steps (10 frames)
  for (let m = 50; m >= 5; m -= 5) {
    const padded = String(m).padStart(2, '0');
    frames.push({
      id: `nexrad-m${padded}m`,
      label: fmtTime(baseMs - m * 60_000),
      kind: 'past',
      offsetMinutes: -m,
      tileUrl: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-m${padded}m/{z}/{x}/{y}.png`,
    });
  }

  // Live current NEXRAD mosaic
  frames.push({
    id: 'nexrad-now',
    label: fmtTime(baseMs),
    kind: 'now',
    offsetMinutes: 0,
    tileUrl: 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q/{z}/{x}/{y}.png',
  });

  // Future HRRR simulated reflectivity with precip type (Rain / Snow / Mix): +15m to +180m
  for (let f = 15; f <= 180; f += 15) {
    const padded = String(f).padStart(4, '0');
    frames.push({
      id: `hrrr-f${padded}`,
      label: fmtTime(baseMs + f * 60_000),
      kind: 'future',
      offsetMinutes: f,
      tileUrl: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/hrrr::REFP-F${padded}-0/{z}/{x}/{y}.png`,
    });
  }

  return frames;
}
