import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
  Wind,
} from 'lucide-react';
import { getMoonPhase } from '../../shared/moon';
import type { WeatherIconKey } from '../../shared/types';
import { MoonPhaseGraphic } from './MoonPhaseGraphic';

interface WeatherIconProps {
  icon: WeatherIconKey;
  size?: number;
  className?: string;
  /** Optional normalized lunar phase [0, 1); defaults to the live current lunar phase. */
  moonPhase?: number;
  /** Optional observer latitude (flips lunar orientation for Southern Hemisphere territories). */
  latitude?: number;
}

export function WeatherIcon({
  icon,
  size = 24,
  className = '',
  moonPhase,
  latitude,
}: WeatherIconProps) {
  const common = { size, strokeWidth: 1.85, 'aria-hidden': true as const };

  switch (icon) {
    case 'clear-day':
      return <Sun {...common} className={`text-amber-400 ${className}`} />;
    case 'clear-night': {
      const phase = moonPhase ?? getMoonPhase().phase;
      return (
        <MoonPhaseGraphic
          phase={phase}
          size={size}
          southernHemisphere={latitude !== undefined && latitude < 0}
          showGlow={size >= 40}
          className={`shrink-0 ${className}`}
        />
      );
    }
    case 'partly-cloudy-day':
      return <CloudSun {...common} className={`text-amber-400 ${className}`} />;
    case 'partly-cloudy-night': {
      const phase = moonPhase ?? getMoonPhase().phase;
      const moonSize = Math.max(12, Math.round(size * 0.62));
      const cloudSize = Math.max(13, Math.round(size * 0.78));
      return (
        <span
          className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
          style={{ width: size, height: size }}
          aria-hidden="true"
        >
          <span className="absolute right-0 top-0">
            <MoonPhaseGraphic
              phase={phase}
              size={moonSize}
              southernHemisphere={latitude !== undefined && latitude < 0}
              showGlow={false}
            />
          </span>
          <Cloud
            size={cloudSize}
            strokeWidth={1.9}
            fill="currentColor"
            className="absolute bottom-0 left-0 text-slate-300 drop-shadow-[0_1px_2px_rgba(2,6,23,0.45)]"
          />
        </span>
      );
    }
    case 'cloudy':
      return <Cloud {...common} className={`text-slate-400 ${className}`} />;
    case 'fog':
      return <CloudFog {...common} className={`text-slate-400 ${className}`} />;
    case 'drizzle':
      return <CloudDrizzle {...common} className={`text-sky-400 ${className}`} />;
    case 'rain':
      return <CloudRain {...common} className={`text-sky-400 ${className}`} />;
    case 'heavy-rain':
      return <CloudRainWind {...common} className={`text-blue-400 ${className}`} />;
    case 'freezing-rain':
    case 'sleet':
      return <CloudHail {...common} className={`text-cyan-300 ${className}`} />;
    case 'snow':
      return <CloudSnow {...common} className={`text-cyan-200 ${className}`} />;
    case 'heavy-snow':
      return <Snowflake {...common} className={`text-cyan-200 ${className}`} />;
    case 'thunderstorm':
      return <CloudLightning {...common} className={`text-amber-300 ${className}`} />;
    case 'wind':
      return <Wind {...common} className={`text-teal-400 ${className}`} />;
    default:
      return <Cloud {...common} className={`text-slate-400 ${className}`} />;
  }
}
