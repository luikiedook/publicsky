import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Snowflake,
  Sun,
  Wind,
} from 'lucide-react';
import type { WeatherIconKey } from '../../shared/types';

interface WeatherIconProps {
  icon: WeatherIconKey;
  size?: number;
  className?: string;
}

export function WeatherIcon({ icon, size = 24, className = '' }: WeatherIconProps) {
  const common = { size, strokeWidth: 1.85, 'aria-hidden': true as const };

  switch (icon) {
    case 'clear-day':
      return <Sun {...common} className={`text-amber-400 ${className}`} />;
    case 'clear-night':
      return <Moon {...common} className={`text-indigo-300 ${className}`} />;
    case 'partly-cloudy-day':
      return <CloudSun {...common} className={`text-amber-400 ${className}`} />;
    case 'partly-cloudy-night':
      return <CloudMoon {...common} className={`text-slate-300 ${className}`} />;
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
