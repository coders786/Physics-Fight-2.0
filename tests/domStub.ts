/**
 * Minimal browser globals so modules that import Phaser can be loaded in Node.
 *
 * Phaser's OS detection touches `window`/`navigator`/`document` at module init, which is
 * why every suite so far avoided importing it. The suites that need the real baker have
 * to import it, so this stub satisfies exactly what module init reads -- nothing more --
 * and must be the FIRST import of any test that pulls in a Phaser-dependent module.
 */
const g = globalThis as Record<string, unknown>;

if (!g.document) {
  g.document = {
    createElement: (tag: string) => {
      const el: Record<string, unknown> = { tagName: tag, width: 0, height: 0, style: {} };
      if (tag === 'canvas') {
        // A permissive no-op 2d context: Phaser feature-detects against a canvas at
        // module init, and any method it probes must exist and accept anything.
        const noop = () => undefined;
        el.getContext = () =>
          new Proxy(
            {
              canvas: el,
              getImageData: (_x: number, _y: number, w: number, h: number) => ({
                data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
                width: w,
                height: h,
              }),
              createImageData: (w: number, h: number) => ({
                data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
                width: w,
                height: h,
              }),
              measureText: () => ({ width: 10 }),
            },
            {
              get: (t, prop) => (prop in t ? (t as Record<string | symbol, unknown>)[prop] : noop),
              set: () => true,
            }
          );
      }
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
    body: { appendChild() {} },
    // Phaser's touch detection does `'ontouchstart' in document.documentElement`.
    documentElement: {},
  };
}

if (!g.window) {
  g.window = {
    cordova: undefined,
    navigator: { userAgent: 'node', platform: 'linux', language: 'en' },
    document: g.document,
    location: { href: 'http://localhost/', protocol: 'http:' },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
  };
}

if (!g.navigator) {
  const nav = (g.window as Record<string, unknown>).navigator as Record<string, unknown>;
  nav.maxTouchPoints = 0;
  g.navigator = nav as unknown as Navigator;
}

// Phaser's module init also references media/DOM constructors unconditionally. Stub the
// set it touches rather than playing whack-a-mole one ReferenceError at a time.
for (const name of [
  'Image',
  'ImageBitmap',
  'HTMLImageElement',
  'HTMLCanvasElement',
  'HTMLVideoElement',
  'HTMLAudioElement',
  'OffscreenCanvas',
  'AudioContext',
  'webkitAudioContext',
  'Video',
  'Audio',
]) {
  if (!(name in g)) {
    g[name] = function StubCtor() {
      /* constructor stub: Phaser only feature-detects these at module init */
    };
  }
}

export {};
