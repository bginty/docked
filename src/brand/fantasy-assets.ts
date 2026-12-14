import { dynastyDeckPreview, productNameplate } from "./customer-brand";

const base = "/brand/docked";
export const fantasyAssets = {
  horizontal: productNameplate ?? `${base}/logos/docked-logo-horizontal.webp`,
  compact:
    productNameplate ?? `${base}/logos/docked-wordmark-compact-400w.webp`,
  compactLarge:
    productNameplate ?? `${base}/logos/docked-wordmark-compact-800w.webp`,
  splash: dynastyDeckPreview
    ? `${base}/icons/docked-icon-512.png`
    : `${base}/splash/docked-splash-logo-768w.png`,
  hero: `${base}/heroes/docked-hero-stadium-desktop-1600w.webp`,
  heroTablet: `${base}/heroes/docked-hero-stadium-tablet-1024w.webp`,
  heroMobile: `${base}/heroes/docked-hero-stadium-mobile-750x750.webp`,
  social: dynastyDeckPreview
    ? `${base}/icons/docked-icon-512.png`
    : `${base}/social/docked-open-graph-1200x630.jpg`,
  icon192: `${base}/icons/docked-icon-192.png`,
  icon512: `${base}/icons/docked-icon-512.png`,
  maskable: `${base}/icons/docked-icon-maskable-512.png`,
  apple: `${base}/icons/apple-touch-icon-180.png`,
  favicon: `${base}/icons/favicon-browser.ico`,
} as const;
