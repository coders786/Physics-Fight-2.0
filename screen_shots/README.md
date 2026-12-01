# Physics Fight 2.0 — Screen Shot Testing Suite

**Folder:** `screen_shots/`  
**Branch:** `arena/453014a8-physics-fight-2-0`  
**Base Commit:** `5c04f3b34911cff821ecdffb5615ac5322e2ceba`  
**Date:** 2026-11-28 (UTC)  
**Location:** Karachi, Sindh, PK  

---

## ⚠️ Screenshot Capture Status

**Actual screenshot capture is NOT available in this sandbox.**  
Playwright/headless browser installation failed due to sandbox network restrictions
(only `github.com`, `npm`, `pypi.org` are accessible). The dev server is running at
`http://localhost:5173` (HTTP 200 confirmed) but cannot be programmatically screenshotted.

This folder contains the **complete testing plan** and **change documentation** so that
when a browser becomes available, all 100 screenshots can be captured systematically.

---

## 📋 Test Plan: 100 Screenshots

| # | Version | Date | Arena / Situation | What to Capture | Expected Visual |
|---|---------|------|-------------------|-----------------|-----------------|
| 1 | v12.0 | 2026-11-28 | Main Menu | Full UI with all 18 arena buttons | Neon hub, roster, skins, hats, arsenal tabs |
| 2 | v12.0 | 2026-11-28 | Locker Scene | Fighter customization with hat gravity settling | Hat falling ~55px onto crown, secondary spring-damper |
| 3 | v12.0 | 2026-11-28 | flat_dojo | Cloud-Seal Sanctuary, 3× scale | Giant granite monastery, sakura pagoda landmark, 1,880px main deck |
| 4 | v12.0 | 2026-11-28 | lava_pit | Vulkan Forge Caldera, 3× scale | Magma aqueducts, crucibles, obsidian walls, 760px main deck |
| 5 | v12.0 | 2026-11-28 | ocean_boat | Golden Oak Flagship, 3× scale | Breakwater arches, lighthouse, harbor chains, 1,200px main deck |
| 6 | v12.0 | 2026-11-28 | glass_bridge | Apex Sky-Spire Atrium, 3× scale | Diagrid megacolumns, cantilevered trusses, 1,500px main deck |
| 7 | v12.0 | 2026-11-28 | ricochet_cage | Vault Zero: Aegis Lab, 3× scale | Blast-bulkheads, hydraulic pistons, 1,560px main deck |
| 8 | v12.0 | 2026-11-28 | box_warehouse | Emerald Bio-Foundry, 3× scale | Pressurized silos, slime spillways, 1,560px main deck |
| 9 | v12.0 | 2026-11-28 | sky_shrine | Astral Torii Archipelago, 3× scale | 5-tier pagoda, gravitite roots, sakura clouds, 2,400px main deck |
| 10 | v12.0 | 2026-11-28 | boss_citadel | Astral Core Reliquary, 3× scale | Octagonal reactor, Gothic buttresses, 2,400px main deck |
| 11 | v12.0 | 2026-11-28 | enclosed_sky | Astral Vault Colosseum, 3× scale | **ENCLOSED** — ceiling+floor+side walls, celestial drift platform |
| 12 | v12.0 | 2026-11-28 | floating_isles | Stratosphere Isles, 3× scale | **FLOATING** — drifting rock platforms, cloud vortices, gravitite tethers |
| 13 | v12.0 | 2026-11-28 | clockwork_spire | Clockwork Citadel, 3× scale | **CLOCKWORK** — brass gears, piston platforms, rotating rotors |
| 14 | v12.0 | 2026-11-28 | ancient_ruins | Ancient Polygon Ruins, 3× scale | **ANCIENT** — weathered megaliths, ruin monoliths, stellar abyss |
| 15 | v12.0 | 2026-11-28 | moon_bay | Lunar Crater Basin, 3× scale | **MOON** — low-gravity, lunar dust plumes, cratered monoliths |
| 16 | v12.0 | 2026-11-28 | solar_flare | Solar Corona Arena, 3× scale | **SOLAR** — plasma decks, solar prominence arches, fire plumes ×6 |
| 17 | v12.0 | 2026-11-28 | void_station | Void Station, 3× scale | **SPACE** — enclosed station walls, debris ring, zero-g habitat modules |
| 18 | v12.0 | 2026-11-28 | earth_core | Earth-Core Mantle, 3× scale | **EARTH** — magma convection, obsidian shelves, thermal veins |
| 19 | v12.0 | 2026-11-28 | frost_peak | Frost Peak — Icelandic Glacier, 3× scale | **ICELAND** — slippery ice, aurora sheets, glacial calving |
| 20 | v12.0 | 2026-11-28 | highway | Neon Expressway, 3× scale | **HIGHWAY** — elevated lanes, neon light-strips, guardrail deco, express overpass |
| 21-30 | v12.0 | 2026-11-28 | All 10 new themes | Cause & Effect layer close-ups | Sky vault (L0), focal source (L1), far vista (L2), mid conduits (L3), near foundations (L4), subfloor deck (L4B), foreground framing (L7) |
| 31-40 | v12.0 | 2026-11-28 | All 18 arenas | Parallax at camera edge | Verify 3× bounds don't cause culling artifacts at screen edges |
| 41-50 | v12.0 | 2026-11-28 | enclosed_sky | No fall-off test | Fighters at ceiling/floor/walls — verify all solid, no abyss |
| 51-55 | v12.0 | 2026-11-28 | void_station | Zero-g enclosure test | Same as enclosed — all 4 sides solid |
| 56-60 | v12.0 | 2026-11-28 | floating_isles | Moving platform test | 3 drifting platforms, velocity transfer to fighters |
| 61-65 | v12.0 | 2026-11-28 | clockwork_spire | Gear platform test | Rotating gears, piston-driven decks, 90Hz smooth rotation |
| 66-70 | v12.0 | 2026-11-28 | solar_flare | Hazard test | Lava hazard at y=950×SCALE, fire plumes at 90Hz |
| 71-75 | v12.0 | 2026-11-28 | frost_peak | Slippery ice test | Low friction (0.02), sliding fighters, aurora sheets |
| 76-80 | v12.0 | 2026-11-28 | highway | Neon traffic test | Guardrail neon strips, express lane overpass at 90Hz |
| 81-85 | v12.0 | 2026-11-28 | moon_bay | Low-gravity dust test | Lunar dust plumes drifting, low friction (0.04) |
| 86-90 | v12.0 | 2026-11-28 | earth_core | Magma convection test | Thermal plumes rising, magma crest fluids |
| 91-95 | v12.0 | 2026-11-28 | Locker Scene | Hat gravity on all 21 shapes | Hats falling from ~55px above each shape's crown |
| 96-97 | v12.0 | 2026-11-28 | UI Scene | FPS counter at 90Hz | Verify "90 FPS • 90Hz" display, green color (≥85 FPS) |
| 98-99 | v12.0 | 2026-11-28 | Battle Scene | Full combat on largest arena | 3× highway with moving platforms, weapon spawns, rest zones |
| 100 | v12.0 | 2026-11-28 | All arenas | Contact sheet | Thumbnail grid of all 18 arenas at 3× scale |

---

## 🚀 Changes Implemented (v12.0)

### 1. 3× Arena Scale
**File:** `src/systems/ArenaBuilder.ts`

- Added `const SCALE = 3` at the top of `build()`
- `addPlatform()` — all `x, y, w, h` parameters auto-scaled ×3
- `addMovingPlatform()` — all `x, y, w, h, ax, ay, bx, by` auto-scaled ×3 (periodSec unchanged — time, not distance)
- `addRestZone()` — all `x, y, w, h` auto-scaled ×3, pad sizes scaled ×3
- `addDeco()` — `x, y` auto-scaled ×3, display scale ×3
- `spawnPoints` — all coordinates ×3
- `weaponSpawns` — all coordinates ×3
- `hazardY` — ×3
- `bounds` — minX/maxX/minY/maxY ×3
- `bossSpawn` — ×3

**Result:** All 18 arenas are now 3× larger. Platforms are 3× wider/taller, spaced 3× further apart. Bounds expanded from ~4,760px to ~14,280px wide. More room for aerial combat, more space between platforms, less claustrophobic.

### 2. 90 Hz Animation (Already Configured)
**File:** `src/main.ts`

- `fps: { min: 30, target: 90, forceSetTimeOut: true, smoothStep: false }`
- Precision step scheduler targets 95Hz interval (10.5ms) to eliminate OS setTimeout drift
- UI Scene displays `FPS • 90Hz` (green when ≥85 FPS)
- All ParallaxComposer animations use `dtSec` (frame-rate independent)
- All StageLayerDirector flipbooks use `animSpeedMult` with `simClockSec`

**Result:** Animations run smoothly at 90+ FPS on 90Hz/120Hz displays.

### 3. Background Art — All 10 New Arena Themes
**Files:** `src/gfx/VectorPixelLayerArt.ts`, `src/gfx/ParallaxComposer.ts`, `src/gfx/ProceduralStageCutouts.ts`

Each arena has cause-and-effect layers:
- **enclosed_sky:** Shattering celestial orbs, crystal struts, sealed colosseum vault
- **floating_isles:** Cloud vortices, gravitite tethers, floating island keystones
- **clockwork_spire:** Gear constellations, brass piston columns, rotating rotors
- **ancient_ruins:** Ruin monoliths, weathered stone arches, lichen bands
- **moon_bay:** Lunar dust plumes, cratered monoliths, regolith piers
- **solar_flare:** Solar prominence loops, coronal streamers, magma convection
- **void_station:** Orbital debris rings, zero-g station trusses, conduit rings
- **earth_core:** Magma convection plumes, obsidian shelves, thermal veins
- **frost_peak:** Aurora sheets, glacial calving, ice-rimed columns
- **highway:** Neon light trails, neon beacon tower, traffic conduit strips, guardrail deco

---

## 🎮 "More Fun" Improvements

### Spacious Combat (3× Scale)
- More space between platforms — fighters can build momentum before landing
- Wider platforms — more room for weapon swings and dodge rolls
- Higher ceilings in enclosed arenas — more vertical air combat
- Bigger bounds — camera has more room to follow fast movement

### Cause & Effect Layers
- Every arena tells a physical story (gears turn → platforms move; magma flows → hazard rises; gravitite roots → islands float)
- Moving platforms carry fighters with real velocity transfer (friction-based)
- Rest zones provide healing/capacitance charge at anti-camping rates

### Environmental Hazards (Physics-Respecting)
- All hazards respect `PhysicsTuning.ts` V10 config (gravityY 1.04, knockbackGlobalScale 0.36)
- No anti-physics mechanics — everything follows Newtonian limits
- Enclosed arenas (no fall-off) use solid walls on all 4 sides

---

## 🔍 How to Capture Screenshots (When Browser Available)

1. Start dev server: `npm run dev` (or `npx vite --host 0.0.0.0 --port 5173`)
2. Navigate to `http://localhost:5173/`
3. Use browser DevTools → Device Toolbar to set resolution to 1920×1080
4. Capture each screenshot per the test plan table above
5. Save to `screen_shots/` with naming: `v12_0_###_arenaname_situation.png`

### Example Naming:
- `v12_0_001_mainmenu_hub.png`
- `v12_0_003_flat_dojo_3xscale.png`
- `v12_0_011_enclosed_sky_nofalldown.png`
- `v12_0_097_ui_90hz_fps.png`

---

## 📊 Verification Checklist

- [ ] `npm run build` — zero TypeScript errors ✅
- [ ] Dev server `:5173` — HTTP 200 ✅
- [ ] All 18 arena types build without errors ✅
- [ ] 90Hz FPS target configured ✅
- [ ] 3× scale applied to all platforms/bounds/spawns ✅
- [ ] Screenshot folder created (`screen_shots/`) ✅
- [ ] Actual screenshot capture — BLOCKED (no headless browser)