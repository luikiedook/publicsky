export const DONATION_URL =
  (import.meta.env.VITE_DONATION_URL as string | undefined)?.trim() ||
  'https://buymeacoffee.com/Luikiedook';

export const DONATION_LABEL =
  (import.meta.env.VITE_DONATION_LABEL as string | undefined)?.trim() ||
  'Buy Me a Coffee';
