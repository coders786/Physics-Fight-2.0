# Phaser 4 — 2D Game Starter

From-scratch starter for **Phaser 4** 2D games. No Next.js, no React, no generic web framework — just the game engine, Vite and TypeScript.

Ships with **mobile native controls** and **smart device detection** already wired in, plus a small playable demo (move, jump, attack, dash, stomp, coins, enemies) so you can start building immediately.

---

## Quick start

```bash
npm install
npm run dev       # http://localhost:5173 — bound to 0.0.0.0 (LAN + Arena preview)
npm run build     # type-check + production build → dist/
npm run preview   # serve the production build on :4173
npm run typecheck # tsc --noEmit
```

Open the dev URL on a phone (same Wi‑Fi, use your LAN IP) — the touch UI appears automatically.

Requires **Node 20.19+ or 22.12+** (Vite 8).

---

## What's inside

```
index.html                  Full-bleed canvas shell, mobile viewport, boot overlay
vite.config.ts              Dev server on 0.0.0.0:5173, Phaser split into its own chunk
src/
  main.ts                   Game config (Scale FIT 960×540, Matter physics), wake lock
  vite-env.d.ts
  scenes/
    BootScene.ts            Procedural textures → runs with zero assets
    MenuScene.ts            Title, device badge, PLAY, fullscreen toggle, rotate hint
    GameScene.ts            Demo brawler/platformer + HUD + tuning constants
  systems/
    DeviceDetector.ts       Device class, OS, browser, touch, orientation, safe-area,
                            capabilities, performance tier
    MobileControls.ts       Floating joystick, action buttons, pause button, multi-touch,
                            haptics, swipe, safe-area aware, auto show/hide
    InputManager.ts         Keyboard + touch + gamepad → one InputState
    PerformanceManager.ts   Tier-based quality (FPS, antialias, particles, entity count)
    AudioManager.ts         iOS autoplay unlock, mute, safe play()
  utils/helpers.ts
public/assets/              sprites / audio / atlases — drop your files here
```

---

## Smart device detection

```ts
import { DeviceDetector } from './systems/DeviceDetector';

const info = DeviceDetector.detect();   // cached
const fresh = DeviceDetector.refresh(); // re-run (call on resize / orientation change)
```

| Field | Meaning |
|---|---|
| `deviceClass` | `mobile` / `tablet` / `desktop` / `tv` |
| `os`, `osVersion` | `ios 17.4`, `android 14`, `windows`, `macos`, `linux` |
| `browser` | Chrome / Safari / Firefox / Edge / Opera |
| `hasTouchScreen` | hardware touch capability (`navigator.maxTouchPoints > 0`) |
| `isTouchDevice` | touch is the primary input (coarse pointer, no fine pointer) |
| `orientation` | `portrait` / `landscape` / `square` |
| `devicePixelRatio` | raw DPR |
| `safeArea` | `{ top, right, bottom, left }` notch / gesture-bar insets in px |
| `supportsWebGL`, `supportsWebAudio`, `supportsVibration`, `supportsFullscreen`, `supportsGamepad` | capability checks |
| `hardwareConcurrency`, `deviceMemory` | used for the tier |
| `performanceTier` | `low` / `medium` / `high` |
| `recommendedPixelRatio`, `recommendedParticleCount` | quality hints |
| `isPWA`, `isStandalone` | installed-app detection |

What the starter does with it:

| Tier | FPS | Antialias | Particles | Enemies |
|---|---|---|---|---|
| low (≤ 2 cores or ≤ 2 GB RAM) | 30 (capped) | off, pixels rounded | 40 | 3 |
| medium (≤ 4 cores / ≤ 4 GB / any phone) | 60 | on | 120 | 6 |
| high | 60 | on | 300 | 6 |

Renderer: WebGL when available, Canvas otherwise. The HUD and every touch control are positioned inside `info.safeArea`.

> Phaser 4 removed the `resolution` game-config option, so `recommendedPixelRatio` is a hint for your own texture/canvas choices rather than something the engine applies.

---

## Mobile native controls

- **Floating joystick** — appears under your left thumb (left 55 % of the screen)
- **Action buttons** — JUMP / ATK / DASH (+ optional SPECIAL) in a right-thumb cluster, circular hit targets
- **Pause button** — top-right, shown whenever `onPause` is provided
- **Multi-touch** — joystick + several buttons at once (`input.addPointer(4)`)
- **Haptics** — `navigator.vibrate()` on press, hit and pickup
- **Swipe** — 4-direction swipe on the free area (not on the joystick or buttons)
- **Auto show / hide** — hidden while you use the keyboard, shown again on the next touch
- **Lazy build** — devices that don't report touch support get the UI on the first real touch
- **Safe-area aware** — buttons move clear of the notch and gesture bar
- **Desktop** — no touch UI at all; keyboard and gamepad instead

```ts
const controls = new MobileControls(this, {
  buttons: ['jump', 'attack', 'dash'],
  onJump: () => this.tryJump(),
  onAttack: () => this.tryAttack(),
  onDash: () => this.tryDash(),
  onPause: () => this.togglePause(),
  onSwipe: (dir) => { /* 'up' | 'down' | 'left' | 'right' */ },
});
```

Gameplay never branches on device type — it reads `InputManager.poll()`:

```ts
const input = this.inputMgr.poll();
input.moveX        // -1..1
input.jumpPressed  // true only on the frame it was pressed
```

---

## Controls (demo)

| Action | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Move | WASD / Arrows | Joystick | Left stick |
| Jump | Space / W / ↑ | JUMP button / swipe up | A / Cross |
| Attack | J | ATK button | X / Square |
| Dash | K / Shift | DASH button / swipe ← → | B / Circle |
| Special | L | (add `'special'` to `buttons`) | Y / Triangle |
| Pause | P / Esc / Enter | Pause button / tap the PAUSED banner | Start |

The game also pauses itself when the tab or app goes to the background.

---

## 2D environment

- **Matter.js physics** built into Phaser 4 — gravity, friction, bounce, sensors
- **Scale FIT** — 960×540 logical size, letterboxed and centred on any screen
- **Camera follow + parallax** background
- **Particles** with a tier-based budget (one shared emitter for bursts)
- **Procedural textures** so the starter runs before you have any art

### Important: Matter velocity units

Phaser's Matter runner uses a **fixed 60 Hz step**, so `body.velocity` is *pixels per step*, not pixels per second. `GameScene` keeps all tuning in px/s and converts with `STEP = 1/60`:

```ts
this.player.setVelocity(input.moveX * TUNING.moveSpeed * STEP, vy);
```

Tune the `TUNING` object at the top of `GameScene.ts` (move speed, jump height, dash, knockback, i-frames…).

---

## Adding real assets

1. Put files in `public/assets/` (e.g. `hero.png`, `jump.mp3`, `atlas.json`)
2. Load them in `BootScene.preload()`:
   ```ts
   this.load.image('hero', 'assets/hero.png');
   this.load.audio('jump', 'assets/jump.mp3');
   this.load.atlas('chars', 'assets/atlas.png', 'assets/atlas.json');
   ```
3. Use them normally: `this.add.image(x, y, 'hero')`, `this.audio.play('jump')`

---

## Tech

- **Phaser 4.2.1** — 2D game engine (WebGL + Canvas)
- **Vite 8** — dev server and production build
- **TypeScript 7** — strict mode

---

## Tips

- Test on a real phone — touch, haptics and safe areas only show up on device
- `window.__game` and `window.__device` are exposed for console debugging
- The demo is landscape-first; portrait phones get a rotate hint. For a portrait game change the base size in `main.ts` and lay out scenes from `this.scale.width / height`
- Rename the game in `package.json`, `index.html` (`<title>`) and the title text in `MenuScene.ts`
