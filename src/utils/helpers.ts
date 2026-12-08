/** Small shared helpers. */

export function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function randFloat(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

/** One-line device summary for HUD / debug overlays. */
export function formatDeviceLabel(info: {
  deviceClass: string;
  os: string;
  browser: string;
  orientation: string;
  performanceTier: string;
}): string {
  return `${info.deviceClass} · ${info.os} · ${info.browser} · ${info.orientation} · ${info.performanceTier}`;
}
