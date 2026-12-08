/**
 * DeviceDetector — Smart device detection for Phaser 4 2D games.
 *
 * Detects:
 *  - Device class: mobile / tablet / desktop / tv
 *  - OS: iOS / Android / Windows / macOS / Linux
 *  - Input: touch screen, primary pointer (coarse/fine), gamepad
 *  - Screen: size, orientation, DPR, safe-area
 *  - Performance tier: low / medium / high (for adaptive quality)
 *  - Capabilities: WebGL, WebAudio, vibration, fullscreen, etc.
 *
 * Usage:
 *   import { DeviceDetector } from './DeviceDetector';
 *   const info = DeviceDetector.detect();
 *   if (info.isMobile) { ... }
 */

export type DeviceClass = 'mobile' | 'tablet' | 'desktop' | 'tv' | 'unknown';
export type OSType = 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'unknown';
export type PerformanceTier = 'low' | 'medium' | 'high';
export type Orientation = 'portrait' | 'landscape' | 'square';

export interface DeviceInfo {
  // Classification
  deviceClass: DeviceClass;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isTouchDevice: boolean;
  hasTouchScreen: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  os: OSType;
  osVersion: string;
  browser: string;
  isPWA: boolean;
  isStandalone: boolean;

  // Screen
  screenWidth: number;
  screenHeight: number;
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  orientation: Orientation;
  isPortrait: boolean;
  isLandscape: boolean;
  safeArea: { top: number; right: number; bottom: number; left: number };

  // Capabilities
  supportsWebGL: boolean;
  supportsWebGL2: boolean;
  supportsWebAudio: boolean;
  supportsVibration: boolean;
  supportsFullscreen: boolean;
  supportsGamepad: boolean;
  maxTouchPoints: number;
  hardwareConcurrency: number;
  deviceMemory?: number; // GB, Chrome only

  // Performance
  performanceTier: PerformanceTier;
  recommendedPixelRatio: number;
  recommendedParticleCount: number;
  isLowEnd: boolean;

  // Raw
  userAgent: string;
  platform: string;
  language: string;
}

type NavigatorWithUAData = Navigator & {
  userAgentData?: {
    mobile?: boolean;
    platform?: string;
    getHighEntropyValues?: (hints: string[]) => Promise<Record<string, unknown>>;
  };
  deviceMemory?: number;
};

export class DeviceDetector {
  private static cached: DeviceInfo | null = null;

  static detect(forceRefresh = false): DeviceInfo {
    if (this.cached && !forceRefresh) return this.cached;

    const nav = navigator as NavigatorWithUAData;
    const ua = nav.userAgent || '';
    const platform = nav.platform || '';
    const uaLower = ua.toLowerCase();

    // --- OS ---
    const isIOS = /iphone|ipad|ipod/.test(uaLower) || (platform === 'MacIntel' && nav.maxTouchPoints > 1);
    const isAndroid = /android/.test(uaLower);
    let os: OSType = 'unknown';
    if (isIOS) os = 'ios';
    else if (isAndroid) os = 'android';
    else if (/windows/.test(uaLower)) os = 'windows';
    else if (/mac os|macintosh/.test(uaLower)) os = 'macos';
    else if (/linux/.test(uaLower)) os = 'linux';

    // --- Device class ---
    const uaDataMobile = nav.userAgentData?.mobile ?? false;
    const isMobileUA =
      /iphone|ipod|windows phone|blackberry|bb10|iemobile|opera mini|android.*mobile/.test(uaLower) ||
      uaDataMobile;
    const isTabletUA = /ipad|tablet|kindle|silk|playbook/.test(uaLower);
    const isTVUA =
      /smart-?tv|smarttv|hbbtv|netcast|viera|web0s|webos.*tv|tizen.*tv|android tv|googletv|chromecast|crkey|roku|appletv|apple tv|bravia/.test(
        uaLower,
      );

    const touchPoints = nav.maxTouchPoints || 0;
    const hasTouchScreen = touchPoints > 0;
    const screenW = window.screen?.width || window.innerWidth;
    const screenH = window.screen?.height || window.innerHeight;
    const smallestSide = Math.min(screenW, screenH);

    // Primary input: a touch-first device reports a coarse pointer and no fine pointer
    const coarsePointer = this.mediaQuery('(pointer: coarse)');
    const finePointer = this.mediaQuery('(pointer: fine)');
    const hoverNone = this.mediaQuery('(hover: none)');

    let deviceClass: DeviceClass = 'desktop';
    if (isMobileUA) deviceClass = 'mobile';
    else if (isTabletUA) deviceClass = 'tablet';
    else if (isTVUA) deviceClass = 'tv';
    else if (isAndroid) deviceClass = 'tablet'; // Android without "Mobile" = tablet
    else if (hasTouchScreen && coarsePointer && !finePointer && smallestSide <= 1400) {
      deviceClass = 'tablet'; // e.g. iPadOS in desktop-class mode, ChromeOS tablets
    }

    const isMobile = deviceClass === 'mobile';
    const isTablet = deviceClass === 'tablet';
    const isDesktop = deviceClass === 'desktop';

    // --- Orientation ---
    const w = window.innerWidth;
    const h = window.innerHeight;
    const orientation: Orientation = w === h ? 'square' : w > h ? 'landscape' : 'portrait';

    // --- Safe area (iOS notch etc.) ---
    const safeArea = this.readSafeArea();

    // --- Capabilities ---
    const supportsWebGL = this.testWebGL(1);
    const supportsWebGL2 = this.testWebGL(2);
    const supportsWebAudio = typeof window.AudioContext !== 'undefined' || typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !== 'undefined';
    const supportsVibration = 'vibrate' in navigator;
    const supportsFullscreen = !!document.documentElement.requestFullscreen;
    const supportsGamepad = 'getGamepads' in navigator;

    // --- Browser ---
    const browser = this.detectBrowser(uaLower);

    // --- PWA / standalone ---
    const isStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
      this.mediaQuery('(display-mode: standalone)');
    const isPWA = isStandalone || this.mediaQuery('(display-mode: fullscreen)');

    // --- Performance tier ---
    const cores = nav.hardwareConcurrency || 4;
    const mem = nav.deviceMemory; // may be undefined
    const dpr = window.devicePixelRatio || 1;

    let tier: PerformanceTier = 'high';
    let isLowEnd = false;

    if (cores <= 2 || (mem !== undefined && mem <= 2)) {
      tier = 'low';
      isLowEnd = true;
    } else if (cores <= 4 || (mem !== undefined && mem <= 4) || isMobile) {
      tier = 'medium';
    } else {
      tier = 'high';
    }

    const recommendedPixelRatio = tier === 'low' ? Math.min(dpr, 1.5) : tier === 'medium' ? Math.min(dpr, 2) : Math.min(dpr, 3);
    const recommendedParticleCount = tier === 'low' ? 40 : tier === 'medium' ? 120 : 300;

    const info: DeviceInfo = {
      deviceClass,
      isMobile,
      isTablet,
      isDesktop,
      isTouchDevice: hasTouchScreen && (coarsePointer || (hoverNone && !finePointer) || isMobile || isTablet),
      hasTouchScreen,
      isIOS,
      isAndroid,
      os,
      osVersion: this.extractOSVersion(ua, os),
      browser,
      isPWA,
      isStandalone,
      screenWidth: screenW,
      screenHeight: screenH,
      innerWidth: w,
      innerHeight: h,
      devicePixelRatio: dpr,
      orientation,
      isPortrait: orientation === 'portrait',
      isLandscape: orientation === 'landscape',
      safeArea,
      supportsWebGL,
      supportsWebGL2,
      supportsWebAudio,
      supportsVibration,
      supportsFullscreen,
      supportsGamepad,
      maxTouchPoints: touchPoints,
      hardwareConcurrency: cores,
      deviceMemory: mem,
      performanceTier: tier,
      recommendedPixelRatio,
      recommendedParticleCount,
      isLowEnd,
      userAgent: ua,
      platform,
      language: nav.language || 'en',
    };

    this.cached = info;
    return info;
  }

  /** Re-detect on resize / orientation change. Call from ScaleManager. */
  static refresh(): DeviceInfo {
    return this.detect(true);
  }

  static logSummary(info: DeviceInfo = this.detect()): void {
    // eslint-disable-next-line no-console
    console.group('[DeviceDetector]');
    // eslint-disable-next-line no-console
    console.log({
      class: info.deviceClass,
      os: info.os,
      browser: info.browser,
      touch: info.isTouchDevice,
      screen: `${info.innerWidth}x${info.innerHeight} @${info.devicePixelRatio}x`,
      orientation: info.orientation,
      tier: info.performanceTier,
      webgl: info.supportsWebGL,
      cores: info.hardwareConcurrency,
      memory: info.deviceMemory,
    });
    // eslint-disable-next-line no-console
    console.groupEnd();
  }

  // ---------- helpers ----------

  /** Safe matchMedia — some embedded WebViews / old browsers don't implement it. */
  private static mediaQuery(query: string): boolean {
    try {
      return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
      return false;
    }
  }

  private static testWebGL(version: 1 | 2): boolean {
    try {
      const canvas = document.createElement('canvas');
      const ctx = version === 2
        ? canvas.getContext('webgl2')
        : canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      return !!ctx;
    } catch {
      return false;
    }
  }

  private static readSafeArea(): DeviceInfo['safeArea'] {
    // Read CSS env() values via a probe element
    try {
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
        'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const parse = (v: string) => parseInt(v, 10) || 0;
      const area = {
        top: parse(cs.paddingTop),
        right: parse(cs.paddingRight),
        bottom: parse(cs.paddingBottom),
        left: parse(cs.paddingLeft),
      };
      probe.remove();
      return area;
    } catch {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
  }

  private static detectBrowser(ua: string): string {
    if (/edg\//.test(ua)) return 'Edge';
    if (/chrome\//.test(ua) && !/chromium/.test(ua)) return 'Chrome';
    if (/firefox\//.test(ua)) return 'Firefox';
    if (/safari\//.test(ua) && !/chrome\//.test(ua)) return 'Safari';
    if (/opera|opr\//.test(ua)) return 'Opera';
    return 'Unknown';
  }

  private static extractOSVersion(ua: string, os: OSType): string {
    try {
      if (os === 'ios') {
        const m = ua.match(/OS (\d+[._]\d+(?:[._]\d+)?)/);
        return m ? m[1].replace(/_/g, '.') : '';
      }
      if (os === 'android') {
        const m = ua.match(/Android (\d+(?:\.\d+)?)/);
        return m ? m[1] : '';
      }
      if (os === 'windows') {
        const m = ua.match(/Windows NT (\d+\.\d+)/);
        return m ? m[1] : '';
      }
      if (os === 'macos') {
        const m = ua.match(/Mac OS X (\d+[._]\d+(?:[._]\d+)?)/);
        return m ? m[1].replace(/_/g, '.') : '';
      }
    } catch {
      /* ignore */
    }
    return '';
  }
}

/** Haptic feedback helper — safe no-op on unsupported devices. */
export function vibrate(pattern: number | number[] = 15): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}
