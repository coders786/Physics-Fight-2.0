# Arena Redesign — Inspection, Gap Analysis, and Implementation Plan

Branch `arena/e067373c-physics-fight-2-0`. Everything below was **read out of the
codebase**, not assumed. Where a premise in the brief turned out to be already
satisfied or factually different, that is stated explicitly rather than "fixed"
again.

---

## 0. What was in flight when this task arrived

Completed and committed immediately before this plan (all verified
`tsc` 0 errors · `vitest` 476/476 · `vite build` 0 errors):

| Commit | Work |
|---|---|
| `6ebeeca` | Arena & Camera Audit Suite (83 tests) + 4 real defects it caught |
| `d64a194` | Pillar 7 — on-screen blast-zone proximity telegraph |
| `019fe2b` | Pillar 5 — actually build the interactive stage elements (34 across 9 stages) |

The four defects fixed in `6ebeeca` are relevant here because two of them are
*geometry* bugs this redesign would otherwise have inherited:

1. `bumperSquash` used a half cosine period — pads squashed and never rebounded.
2. `SEESAW_TORQUE_SCALE` was ~6× too weak — a 4.0-mass anvil tilted the plank 3.5°,
   so seesaws read as decoration.
3. `resolveCameraFrame` solved zoom from the bbox **centre** but framed the
   **weighted focus**, cropping the target it leaned toward.
4. `repairAnchor` could return `-0`, so the baked correction table disagreed with
   runtime by the sign of zero.

And from `019fe2b`: `seesaws`, `bumpers`, `springPads`, `pendulums` had complete
update loops, collision responses, trajectory prediction and five generated
textures — but **zero creation sites**. Every consumer iterated an always-empty
array. That is now closed by `src/systems/StagePlacement.ts`.

**This matters for the redesign:** the placement planner is pure and derives every
coordinate from the decks that were actually built. Rewriting arena geometry does
not break it — it re-plans against the new decks automatically.

---

## 1. Verified inventory (no invention)

### 1.1 Arena IDs — 18 layouts, 17 in the rotation pool, 1 boss

`src/data/ArenaLayouts.ts` → `ALL_ARENA_IDS` (18).
`src/data/catalog.ts` → `ARENAS` (17) **+ `BOSS_ARENA` (1, exported separately)**.

The 18th is `boss_citadel`, deliberately outside `ARENAS` because it is the boss
arena (`BattleScene.ts:1080` selects it directly).

> **Brief premise "fix the `7 STAGES` vs `18` menu discrepancy" — ALREADY FIXED.**
> `MenuScene.ts:690` derives `rotatingPoolSize = stageOrder.length - 1` and
> `UiText.formatRotatingStageLabel(n)` prints it. The stale literal is gone.
> Nothing to do here; re-fixing it would be churn.

### 1.2 Display names (`catalog.ts`, verbatim)

| id | name |
|---|---|
| `flat_dojo` | CLOUD-SEAL SANCTUARY |
| `lava_pit` | VULCAN FORGE CALDERA |
| `ocean_boat` | THE GOLDEN OAK FLAGSHIP |
| `glass_bridge` | APEX SKY-SPIRE ATRIUM |
| `ricochet_cage` | VAULT ZERO: AEGIS LAB |
| `box_warehouse` | EMERALD BIO-FOUNDRY |
| `sky_shrine` | ASTRAL TORII ARCHIPELAGO |
| `boss_citadel` | ASTRAL CORE RELIQUARY *(BOSS_ARENA)* |
| `enclosed_sky` | ASTRAL VAULT: SKY-ENCLOSED COLOSSEUM |
| `floating_isles` | STRATOSPHERE ISLES |
| `clockwork_spire` | CLOCKWORK CITADEL |
| `ancient_ruins` | ANCIENT POLYGON RUINS — VERTEX TEMPLE |
| `moon_bay` | LUNAR CRATER BASIN |
| `solar_flare` | SOLAR CORONA ARENA |
| `void_station` | VOID STATION — ORBITAL DEEP-SPACE HAB |
| `earth_core` | EARTH-CORE MANTLE — SUBTERRANEAN FORGE |
| `frost_peak` | FROST PEAK — ICELANDIC GLACIER SUMMIT |
| `highway` | NEON EXPRESSWAY |

IDs must not change: `MenuScene` stage order, `ARENA_BIOME`, `SPIKE_FREE_MANDATED_ARENAS`,
the baked `ArenaCorrections` table and every `arenaId === '...'` branch in
`ArenaBuilder` key off them.

### 1.3 Measured current geometry (all 18, from `ARENA_LAYOUTS`)

`walk` = decks matching `ArenaBuilder`'s own walkable-surface filter
(`|angle| < 0.2 && w >= 140 && h <= 80 && y > 150 && !destructible`).
`minGap` = smallest vertical distance between two x-overlapping walkable decks.

| id | biome | W | H | plats | walk | deck w range | minGap | spawns | weapons |
|---|---|---:|---:|---:|---:|---|---:|---:|---:|
| flat_dojo | dojo_temple | **4760** | **1860** | 26 | 23 | 180–460 | **5** | 6 | 8 |
| lava_pit | volcanic_forge | **4760** | **1860** | 19 | 16 | 140–760 | 115 | 6 | 6 |
| ocean_boat | harbor_timber | **4760** | **1860** | 15 | 15 | 140–400 | 62 | 4 | 4 |
| glass_bridge | crystal_glass | **4760** | **1860** | 17 | 16 | 140–660 | 117 | 6 | 6 |
| ricochet_cage | orbital_station | **2288** | **710** | 16 | 16 | 140–320 | 67 | 6 | 6 |
| box_warehouse | toxic_industrial | **4760** | **1860** | 16 | 16 | 140–680 | 82 | 6 | 4 |
| sky_shrine | astral_colosseum | **4760** | **1860** | 16 | 16 | 140–440 | 64 | 6 | 6 |
| boss_citadel | volcanic_forge | **4760** | **1860** | 19 | 18 | 140–2080 | **47** | 6 | 6 |
| enclosed_sky | astral_colosseum | 2600 | **900** | 21 | 17 | 140–2600 | **61** | 6 | 6 |
| floating_isles | astral_colosseum | **3400** | 1500 | 21 | 16 | 140–600 | **53** | 6 | 6 |
| clockwork_spire | toxic_industrial | **3000** | **1200** | 20 | 19 | 140–700 | **62** | 6 | 6 |
| ancient_ruins | dojo_temple | **3200** | 1400 | 26 | 23 | 140–800 | **20** | 6 | 6 |
| moon_bay | orbital_station | **3400** | 1600 | 26 | 23 | 140–700 | **49** | 6 | 6 |
| solar_flare | volcanic_forge | **3000** | **1200** | 26 | 23 | 140–700 | **39** | 6 | 6 |
| void_station | orbital_station | 2600 | **900** | 27 | 21 | 140–2600 | **53** | 6 | 6 |
| earth_core | volcanic_forge | **3000** | **1200** | 26 | 23 | 140–800 | **38** | 6 | 6 |
| frost_peak | glacier_cryo | **3200** | 1400 | 26 | 23 | 140–800 | **25** | 6 | 6 |
| highway | cyber_neon | **3000** | **1200** | 26 | 23 | 140–900 | **35** | 6 | 6 |

**Bold = violates a hard constraint in the brief.**

### 1.4 The single most important finding: 8 arenas have no bounds at all

`4760 × 1860` is exactly the builder's **default** (`minX -1080, maxX 3680,
minY -540, maxY 1320`). Eight arenas never set `bounds`, so they inherit it:
`flat_dojo`, `lava_pit`, `ocean_boat`, `glass_bridge`, `box_warehouse`,
`sky_shrine`, `boss_citadel` (+ any 4P variant).

Consequences already observed this session:

- The camera's clamp rectangle is ~2× the actual stage, so `resolveCameraFrame`
  can centre on empty space a thousand pixels from any platform.
- `planStagePhysics`' open-air pendulum search initially resolved `lava_pit` to
  `anchorX = -780` — geometrically clear, in-bounds, and completely outside the
  stage's real content (decks run 400–2200). Fixed locally by
  `contentExtent()`, but the underlying data is still wrong.
- Any "open-air negative space ratio" computed against these bounds is
  meaningless (the audit above shows 97–98% "open" purely because the
  denominator is a default rectangle).

**Fixing the 8 default-bounds arenas is prerequisite work for every other
constraint in the brief.** It is also cheap and independently valuable.

### 1.5 Platform primitives — what exists vs what the legend needs

| Legend | Primitive | Status |
|---|---|---|
| `========` | solid thick deck | ✅ exists (static Matter rect) |
| `~~~~~~~~` | breakable deck | ✅ exists — `DestructiblePlatform`, `destructiblePlatforms.push` ×1 |
| `<======>` | moving rail / shuttle | ✅ exists — `MovingPlatform`, constraint-driven, waypoint oscillation |
| `/======\` | tilting seesaw | ✅ **now exists** (`019fe2b`) — hinged plank + constraint |
| `\|CHAIN\|` | chain-suspended swing | ✅ **now exists** (`019fe2b`) — `PendulumHazard`, severable |
| `/------\` | curved/sloped roof | ⚠️ **partial** — angled platforms exist and `querySupportAt` reports `slopeAngle` (clamped ±0.55), but nothing *slides* items/yeets along the normal |
| `--------` | **one-way drop-through** | ❌ **rules only** — see below |
| `[ 0-G ]` | zero-G zone | ⚠️ **rules only** — `StagePhysics.insideZeroGPocket`/`gravityScaleAt` exist; no zone bodies are built |
| `[ PAD ]` | jump pad / vent | ✅ **now exists** — `SpringPad`, `BattleScene:915` launches at `vy = -26.5` |
| `[ ^^^ ]` | telegraphed geyser | ⚠️ **partial** — `StagePhysics` has full telegraph/erupt/cooldown timing; `getThermalUpdraft` exists but is **lava_pit-only**, hardcoded `y 290–875, x 1005/1595 ±160` |
| `[ ORB ]` | kinetic gravity / bumper orb | ⚠️ **partial** — `Bumper` exists and ricochets projectiles (`WeaponSystem:4919`); it does **not** curve shots or slingshot dashes |
| `########` | enclosed wall/ceiling | ✅ exists (`enclosed`, `arena_wall`) |
| `..BZ..` | open blast zone | ✅ exists (`blast.mode`, `blastProximity` telegraph from `d64a194`) |

**Archetype-specific new content the brief asks for:**

| Requested | Status |
|---|---|
| Horizontal mag-rail conveyor | ❌ does not exist (no `conveyor` anywhere) |
| Telegraphed hardlight side wings (3s fade-bar) | ❌ does not exist |
| Central hanging temple bell (pendulum bumper) | ⚠️ `PendulumHazard` is the right body; no bell variant/art |
| Low-friction cryo-ice span + skid sparks | ⚠️ **hooks exist** — `SurfaceMaterial = 'deck'\|'ice'\|'rubber'\|'grate'`, `surfaceFrictionFor`, `shouldEmitSkidSparks`; only `'ice'` is ever assigned (`Fighter.ts:1696`, via `onIceSurface`). `'rubber'`/`'grate'` are dead |
| Slow drifting glacier raft | ⚠️ `MovingPlatform` can do it (horizontal waypoints) |
| Piston lift platforms (sinusoidal) | ⚠️ `MovingPlatform` oscillates linearly; needs an ease/sine mode |
| Corner rubberized rebound bumpers | ⚠️ `Bumper` exists; `restitution 0.86` set in `019fe2b`, not yet `'rubber'` material |

### 1.6 One-way drop-through — the biggest single missing feature

Verified state:

- `src/systems/GroundPhysics.ts` exports the **complete pure rules**:
  `DROP_THROUGH_CLEARANCE_PX = 4`, `DROP_THROUGH_WINDOW_MS = 420`,
  `isDroppingThrough({ msSinceDropStart, fighterBottomY, platformTopY })`.
- `grep -rn "shouldDropThrough\|dropThrough" src/ | grep -v GroundPhysics.ts` →
  **zero consumers**.
- `isSensor` appears **3 times in the entire codebase**, all of them *negative*
  filters (`Fighter.ts:1061`, `Fighter.ts:1149`, `WeaponSystem.ts:900` — "ignore
  sensors"). No body is ever created as a sensor.
- `InputBindings.ts` already resolves the `S` key to "aim-down / drop-through"
  intent (the prior-task fix that stopped `S` raising the Aegis Shield), and
  exposes "the down axis is free whenever it was not consumed by a crouch guard".

So: **input intent ✅, pure rules ✅, physics implementation ❌, per-platform flag ❌.**
Implementing it needs a `oneWay` flag in the schema, a sensor or
collision-callback gate on the platform body, and wiring `isDroppingThrough` into
`Fighter`'s ground probe.

### 1.7 Visual theme handlers

- **9 biome kits** in `src/gfx/BiomeKits.ts`: `orbital_station`,
  `astral_colosseum`, `volcanic_forge`, `glacier_cryo`, `dojo_temple`,
  `cyber_neon`, `toxic_industrial`, `crystal_glass`, `harbor_timber`.
  Mapped per arena by `ARENA_BIOME` / `biomeKitForArena`.
- `getPlatformTexture(w, h, fillHex, trimHex, arenaId)` at `ArenaBuilder.ts:240`
  caches per-`themeTag = arenaId ?? 'std'`; `:278` special-cases
  `lava_pit || boss_citadel` (obsidian + magma fissures), `:641` pillar art,
  `:447/:449` 4P grand variants.
- `ParallaxComposer.ts` ships **7 planes** already (`:204` per-arena backdrop keys,
  `:313/:331/:444` arena-specific layers), driven by `StageLayerDirector`
  (`parallaxMult` clamped 0..2.5).
- `StageDepth.ts` (this session) supplies `PLANE_FAR 0.12 / PLANE_MID 0.38 /
  PLANE_FOREGROUND 1.0`, `backgroundContrast`, `backgroundDesaturation`,
  `vignetteAlphaAt`, `contactShadowFactor` (180px falloff), `blastWarningAlpha`.
- **`shadowBlur` count in `src/` is already 0** — the "no blurry glow" requirement
  is already met; do not re-do it.

> **Brief premise "identical neon-cyan T-bars across every stage"** — partly true.
> Palette *is* per-arena via kits, but `getPlatformTexture`'s surface styling is
> **not** kit-driven (known open gap from the pillar work): the deck silhouette is
> shared and only `fillHex`/`trimHex`/a few `arenaId ===` branches vary.

> **Brief premise "fake white under-platform triangles (▼ ▼)"** — ALREADY FIXED in
> P3. The fake spikes were `vpx_sup_capital_*` (112×36 downward trapezoid, 14px/side
> taper) in `VectorPixelLayerArt.ts`; replaced with `SAFE_BRACKET_PROFILE`
> (vertical-sided chamfered corbel, bottomInset 6, chamfer 9). `isSpikeFreeBracket`
> + `LEGACY_SPIKE_BRACKET_PROFILE` pin the regression, and
> `auditDecorativeSpikes` / `DECORATIVE_SPIKE_ON_WALKABLE` guard it in the suite.

---

## 2. Gap analysis against the 7 hard constraints

| # | Constraint | Current | Verdict |
|---|---|---|---|
| 1 | Grand scale 2400–2700 × 1350–1500 | 8 arenas on the **4760×1860 default**; others 2288×710 … 3400×1600 | ❌ **0 of 18 in range** |
| 2 | Max 5–7 main walkable decks | 15–23 walkable decks | ❌ **0 of 18** (2–4× over) |
| 3 | 40%+ open-air negative space | unmeasurable today (default bounds inflate it to 94–99%) | ⚠️ needs a real metric *after* #1 |
| 4 | Max 1–2 signature mechanics | `fx` flags already cap at 2 for most; `boss_citadel`/`earth_core`/`lava_pit` carry 2–3 | ⚠️ mostly ✅, needs the flag audit |
| 5 | Calm value-separated art (15–30% bg value) | `backgroundContrast`/`backgroundDesaturation` exist per kit; no measured value-range guarantee | ⚠️ measurable, not yet enforced |
| 6 | HUD-safe band: top 160px + outer 110px free of spawns/weapons | **✅ already enforced** by P1 (`hudSafeTopWorldY`, `repairAnchor`, `correctedAnchorList`, 56 baked anchor corrections) — but against *wrong bounds* on 8 arenas | ⚠️ re-verify after #1 |
| 7 | No fake decorative spikes on safe platforms | **✅ already fixed** (P3) and guarded by `auditDecorativeSpikes` | ✅ done |

Camera: `MIN_ZOOM 0.56` / `MAX_ZOOM 1.06` already match the brief's `0.58–1.05`
closely; `resolveZoomFloor` drops the floor to 0.3× base (grand ≤0.48×) when the
bbox demands it, which the brief's fixed 0.58 would break on 4P.

---

## 3. Proposed 18-arena mapping

Art-style column uses the brief's `artStyle` presets. Two shipped kits
(`crystal_glass`, `harbor_timber`) have **no counterpart** in the brief's list of 8;
see Decision D3.

| # | arena id | display name | artStyle | Archetype | Signature mechanics (max 2) |
|---|---|---|---|---|---|
| 1 | `void_station` | VOID STATION | `orbital_nasa` | **Blueprint 1** | `[0-G]` hex dome + breakable observation glass span |
| 2 | `enclosed_sky` | ASTRAL VAULT | `astral_gilded` | **Blueprint 2** | central tilting altar `/======\` + twin kinetic `[ORB]` |
| 3 | `earth_core` | EARTH-CORE MANTLE | `volcanic_forge` | **Blueprint 3** | twin chain anvils `\|CHAIN\|` + telegraphed magma geyser |
| 4 | `lava_pit` | VULCAN FORGE CALDERA | `volcanic_forge` | Volcanic (variant) | thermal updraft columns + breakable slag crust |
| 5 | `solar_flare` | SOLAR CORONA ARENA | `volcanic_forge` | Volcanic (variant) | corona geyser vents + chain anvil |
| 6 | `boss_citadel` | ASTRAL CORE RELIQUARY | `championship_dome` | **H** | twin symmetric wings + **zero hazards** (boss duel) |
| 7 | `sky_shrine` | ASTRAL TORII ARCHIPELAGO | `championship_dome` | **H** | 1 central moving drone platform, zero hazards |
| 8 | `highway` | NEON EXPRESSWAY | `cyber_noir` | **D** | mag-rail conveyor + telegraphed hardlight wings |
| 9 | `flat_dojo` | CLOUD-SEAL SANCTUARY | `ukiyo_dojo` | **E** | sloped pagoda roof wings + hanging temple bell |
| 10 | `ancient_ruins` | ANCIENT POLYGON RUINS | `ukiyo_dojo` | **E** | sloped roof wings + breakable bamboo span |
| 11 | `frost_peak` | FROST PEAK | `arctic_ice` | **F** | low-friction glaze span (high-grip stone flanks) + drifting ice raft |
| 12 | `glass_bridge` | APEX SKY-SPIRE ATRIUM | `arctic_ice` *(or keep `crystal_glass`, D3)* | **F** | breakable glazed span + kinetic orbs |
| 13 | `box_warehouse` | EMERALD BIO-FOUNDRY | `industrial_steel` | **G** | piston lifts + corner rebound bumpers |
| 14 | `clockwork_spire` | CLOCKWORK CITADEL | `industrial_steel` | **G** | piston lifts + mag-rail shuttle |
| 15 | `ricochet_cage` | VAULT ZERO: AEGIS LAB | `orbital_nasa` | Enclosed lab | rebound bumpers in a sealed vault (walls, no ring-out) |
| 16 | `moon_bay` | LUNAR CRATER BASIN | `orbital_nasa` | Lunar variant | `[0-G]` pockets + jump-pad vents |
| 17 | `floating_isles` | STRATOSPHERE ISLES | `astral_gilded` | Sky variant | `[0-G]` pockets + rune jump pads |
| 18 | `ocean_boat` | THE GOLDEN OAK FLAGSHIP | `harbor_timber` *(no brief preset — D3)* | Harbor | floating deck + ocean hazard (floats pickups, never destroys) |

Balance check: `volcanic_forge` 3, `orbital_nasa` 3, `astral_gilded` 2,
`championship_dome` 2, `ukiyo_dojo` 2, `arctic_ice` 2, `industrial_steel` 2,
`cyber_noir` 1, `harbor_timber` 1 → 18. No style used more than 3×.

**Preserved from the shipped `fx` data** (so the round-intro callout stays true):
`ZERO_G {void_station, moon_bay, floating_isles}`, `GEYSER {lava_pit, earth_core,
solar_flare}`, `SEESAW {enclosed_sky, glass_bridge, ancient_ruins}`,
`CHAIN {lava_pit, earth_core, boss_citadel}`, `BREAKABLE {void_station,
earth_core, glass_bridge}`, `RUNE {sky_shrine, enclosed_sky, boss_citadel,
ancient_ruins, floating_isles}`.

Conflicts this mapping introduces, to resolve during implementation:
- `boss_citadel` currently carries `chainAnvils + runeJumpPads` (2 mechanics) but
  Archetype H says **zero hazards**. Its biome was set to `volcanic_forge` this
  session because `ArenaBuilder:278` groups it with `lava_pit` for obsidian art —
  moving it to `championship_dome` supersedes that and resolves the tension.
- `flat_dojo` has **no `fx` flags at all** today, so its callout is empty.
  Archetype E gives it sloped roofs + a temple bell → needs new flags
  (`slopedRoofs`, `pendulumBell`) or reuse of `chainAnvils`.

---

## 4. Schema refactor

`src/data/ArenaLayouts.ts` today:

```ts
export interface ArenaLayoutSpec {
  id: ArenaId;
  biome: BiomeKit;
  enclosed: boolean;
  hazardY: number | null;
  hazardType: 'lava' | 'ocean' | 'abyss' | 'none';
  bounds: { minX; maxX; minY; maxY };
  blast: BlastZoneSpec;                 // mode/top/left/right/bottom/topRequiresLaunch
  platforms: [x, y, w, h, angleRad, destructible][];
  spawns: [x, y][];
  weaponSpawns: [x, y][];
  fx: { zeroGPockets; magmaGeysers; seesawBridges; chainAnvils;
        breakableBridges; runeJumpPads };
}
```

Proposed additions (additive — nothing renamed, so unlocks/rotation keep working):

```ts
export type PlatformKind =
  | 'solid' | 'oneWay' | 'breakable' | 'moving' | 'seesaw'
  | 'chainSwing' | 'sloped' | 'conveyor' | 'hardlightToggle';

export type ArtStyle =
  | 'orbital_nasa' | 'astral_gilded' | 'volcanic_forge' | 'cyber_noir'
  | 'ukiyo_dojo' | 'arctic_ice' | 'industrial_steel' | 'championship_dome'
  | 'crystal_glass' | 'harbor_timber';        // last two pending Decision D3

export interface StageNode {              // interactive nodes, not decks
  kind: 'zeroGZone' | 'jumpPad' | 'thermalGeyser' | 'gravityOrb'
      | 'pendulumBell' | 'wallBumper' | 'pistonLift';
  x: number; y: number;
  w?: number; h?: number; r?: number;
  /** archetypes that toggle on a timer (hardlight wings) */
  periodMs?: number; dutyMs?: number;
  directionDeg?: number;                  // jump pads / conveyors
}
```

and on `ArenaLayoutSpec`: `artStyle: ArtStyle`, `cameraBounds?`,
`nodes: StageNode[]`, plus a **7th platform tuple slot** for `PlatformKind`
(defaulting to `'solid'`, so existing tuples stay valid) — or a parallel
`platformKinds` array if the tuple must not grow.

The tuple→object question matters: `platforms` is a
`[number, number, number, number, number, boolean][]` and is consumed
positionally by `ArenaAudit`, `ArenaRepairs`, `StagePlacement` (via the derived
deck list) and the generated `ArenaCorrections`. Growing the tuple is the
lower-risk change; migrating to objects touches every consumer.

---

## 5. Implementation phases

Each phase ends green on `tsc --noEmit` + `vitest run` + `vite build`, and each is
independently committable.

**Phase A — DONE (commit `1c604f8`). Fixed the default-bounds arenas.**
Seven arenas, not eight (re-measured: `flat_dojo`, `lava_pit`, `ocean_boat`,
`glass_bridge`, `box_warehouse`, `sky_shrine`, `boss_citadel`), never assigned
`bounds` in `ArenaBuilder`'s switch and inherited the default `-1080..3680 ×
-540..1320` = 4760×1860, roughly twice their real content (2510–3200 × 642–933).

Delivered as a new pure module `src/systems/ArenaBounds.ts` (`contentExtentOf`,
`deriveBounds`, `boundsContainContent`, `anchorHeadroomPx`) rather than a one-off
script, so the derivation is reusable and testable. Margins were **read off the 11
arenas that already author theirs**, not invented: open stages measure left
−420..−180, right +110..+310, top −240..−40, bottom +150..+300; enclosed chambers
hug their walls at −4..+4 / −70..0 / 0..+90. Chosen 160 / 220 / 250 (side / top /
bottom), with 160 traceable to the brief's 110px edge exclusion and 220 to its
160px HUD band.

Two structural decisions worth keeping:
- `ArenaBuilder` now falls back to the layout data whenever a case leaves `bounds`
  at the default, so `isDefaultBounds` can never be true at runtime again. Patching
  seven cases would have left the failure mode available to arena #19.
- Verified **before** editing that this is KO-safe: the ring-out test at
  `BattleScene:2184` uses `hazardY`/`minX`/`maxX`/`maxY` and **never `minY`** —
  there is no top ring-out. So raising `minY` moves only the camera clamp and the
  ambient-glow centre. A test pins that invariant.

Results: the seven land at 2830–3520 × 1110–1410. `ArenaCorrections.ts`
regenerated — exactly one anchor moved (`glass_bridge` `1300,140` now repairs to
y=120, was 96) because its real ceiling replaced the phantom −540 sky.
`ocean_boat` came out at 1110px, below the 1200 floor, and is recorded on an
explicit `OPEN_HEIGHT_WORKLIST` in `tests/arenaCameraAudit.test.ts` with its
reason (a single ship deck has content spanning only y 308..950 — no mast,
rigging or crow's nest). Faking the 90px by inflating `minY` would add sky the
camera can pan into with nothing to fight on; Phase C adds the geometry instead.


**Phase B — The Blueprint Geometry Validator (test-first).**
A new `tests/arenaBlueprintValidator.test.ts` asserting the brief's numbers across
all 18:
- world width ≥ 2350, height ≥ 1300;
- primary walkable decks strictly between 4 and 8;
- open-air negative space ≥ 40% of the *playable interior* — defined as a grid
  sample over the content extent where a cell counts as "open" if no walkable
  surface is within a fighter's jump-reach radius; the current
  `1 - deckArea/(W*H)` metric is meaningless and must not be reused;
- zero decorative spike props on safe walkable platforms (reuse
  `auditDecorativeSpikes`);
- min vertical clearance ≥ 135px between x-overlapping walkable decks;
- every `[P1]`/`[P2]`/`(W)` inside safe bounds and outside the top 160px HUD strip
  and outer 110px edges (reuse `hudSafeTopWorldY` / `repairAnchor`);
- art-style variation across the roster (no style on more than N arenas).

Written **before** the geometry rewrite so it is the acceptance gate.

**Phase B — DONE. Delivered as `src/systems/ArenaBlueprint.ts` (pure measurement)
plus `tests/arenaBlueprintValidator.test.ts` (20 tests).**

The predicates live in `src/` rather than the test file so Phase C can call them
from the arena code itself and self-check a rewritten blueprint before it ships.
`walkableDecks()` copies `ArenaBuilder`'s own filter verbatim
(`|angle| < 0.2 && w >= 140 && h <= 80 && y > 150 && !destructible`) — anything the
game never lets a fighter stand on must not be counted here.

The open-air metric is defined as planned: a grid sample over the **content
extent** (not bounds — bounds carry empty blast lane by design) where a cell counts
as open only when a 60px disc fits without touching any platform. 60px is the
fighter body radius (29–33px) with room to manoeuvre, so "open" means a corridor a
projectile can fly down and a dash can travel through, not merely a pixel that
isn't platform. The old `1 − deckArea/(W×H)` metric is not reused.

**Measured worklist on today's data** (repaired geometry, shipped anchors):

| Constraint | Brief | Today | Failing |
|---|---|---|---|
| world width | ≥ 2350px | 2600–3520 (open) | 0 of 18 ✅ |
| world height | ≥ 1300px | 1110–1600 | 7 of 18 |
| primary decks | 5–7 | 6–16 | 16 of 18 |
| vertical clearance | ≥ 135px | 31–143px | 12 of 18 |
| open-air ratio | ≥ 40% | 32.3–63.8% | 2 of 18 |
| anchor HUD safety | top 160 / edge 110 | 0 violations | **0 of 18** ✅ |
| decorative spikes | zero | zero | **0 of 18** ✅ |
| art-style spread | distinct | 9 styles, max share 22% | 0 of 18 ✅ |

Two constraints already pass fleet-wide and are worth noting. **Anchors:** the P1
repair pass resolves to `bounds.minY + 199.6px` at a 720p view and max zoom 1.06 —
*stricter* than the brief's flat 160px band, so nothing to fix. **Spikes:** P3
already replaced the wedges with a single chamfered corbel. Both are gated here so
Phase C cannot regress them.

Notable: `void_station` (6) and `ocean_boat` (7) **already meet** the 5–7 deck
budget, while the two enclosed vaults fail open-air (`enclosed_sky` 32.3%,
`void_station` 36.5%) — packed shelves in a sealed room, exactly what the brief's
Blueprints 1 and 2 replace.

The worklist is a **shrinking budget, not a permanent exemption**: an entry must
*still* violate its constraint (so it cannot go stale and overstate remaining work)
and an unlisted arena must *not* (so the list cannot grow silently). Each Phase C
arena rewrite deletes an entry and the test proves it. Per-stage baselines are
recorded in the test file's header comment.

Known limitation, stated in-test rather than papered over: the bracket silhouette
that reaches the screen is drawn inside `VectorPixelLayerArt`'s
`packProceduralCanvas` against a live 2D canvas, so it cannot be exercised in Node,
and this project has no `@types/node` in its tsc graph, so a source-graph scan is
unavailable too. What is provable without a browser is asserted instead: one
spike-free profile, the legacy wedge fails the predicate, all 18 arenas resolve to
a kit, no layout flags a spike on a walkable deck.

**Phase C1 — DONE (commit `af152a8`). One-way drop-through (`--------`).**
Promoted ahead of the geometry work per the `with_geometry` decision, because most
rewritten arenas lay catwalks and they cannot be laid into an engine that ignores
them. New pure module `src/systems/OneWayPlatforms.ts`, wired through
`ArenaBuilder`, `Fighter` and `BattleScene`. `isDroppingThrough` — written in an
earlier pass with zero consumers — is now the drop-window oracle.

Three findings that changed the design, all caught by tests rather than by reading:

1. **There is no `beforeSolve`.** Phaser 4.2.1's Matter exposes
   `collisionStart/Active/End` and `beforeUpdate` only, and this project has no
   collision hooks at all, so per-pair suppression is unavailable. The only per-tick
   mechanism is `collisionFilter.mask` — and fighter bodies carried no filter at all.
   Mask installation must reach every *part*, not just the parent: fighters are
   compound bodies and Matter tests the filters of the parts in the broadphase
   buckets.
2. **One shared category for all catwalks is provably wrong.** Clearing a mask is
   all-or-nothing, so the decision becomes a union over nearby surfaces — but a
   fighter standing on an upper catwalk is always above every catwalk below it, so
   the lower one always qualifies, the union is always "solid", and the fighter can
   never drop through the upper deck at all. A tick-by-tick simulation of exactly
   that two-deck stack caught it. Each catwalk now gets its own bit (`8 << index`),
   capped at `MAX_ONE_WAY_SURFACES` 24 so the bit never reaches 31 and goes negative
   in a JS int32; past the cap a deck degrades to solid geometry and warns rather
   than aliasing two catwalks onto one bit.
3. **The drop window must be measured against the slab's underside.** Fed the top
   face, the window closed while the fighter was still inside the 6px landing
   tolerance, the deck re-engaged, and the fighter fell a few pixels and popped back
   onto the surface it had just dropped through. `OneWaySurface.bottomY` fixes it.

The governing constraint throughout: grounding here is decided **twice and
independently** — physically by Matter collision, and logically by
`querySupportAt` → `Fighter.probeGroundSupport`. Suppress one and not the other and
the fighter falls through a deck while `isGrounded()` still returns true, breaking
jump, dash, shield and coyote time at once. So a single `OneWayTickResult` now
feeds both, and support is suppressed for exactly `passThroughIds`.

Nothing changed for the 18 shipped arenas: no arena lays a catwalk yet, so
`oneWaySurfaces` is empty and the pass returns on its first line.

**Phase C2 — DONE. Schema: `PlatformKind`, `ArtStyle`, tuple growth.**
Additive only, nothing renamed. `platforms` grew an **optional 7th slot** for
`PlatformKind` rather than migrating to objects — objects would touch all four
positional consumers (`ArenaAudit`, `ArenaRepairs`, `StagePlacement`, the generated
`ArenaCorrections`) and the 185-entry correction table at once. Only one signature
needed fixing (`toPlatformRect`), now typed on the shared `PlatformTuple`. Verified
in fact, not just in type: every shipped tuple is still a 6-tuple, and
`toPlatformRect`/`deriveBounds`/`contentExtentOf` all ignore the kind slot.

`artStyle` is the brief's **target** and coexists with `biome`, which is the kit the
stage renders with **today**. Collapsing them would break `biomeKitForArena`, the
round banner in `ArenaBiomeFx` and the audit display name simultaneously. All 18 are
assigned per the mapping table: orbital_nasa 3, volcanic_forge 3, astral_gilded 2,
championship_dome 2, ukiyo_dojo 2, industrial_steel 2, arctic_ice 1, cyber_noir 1,
crystal_glass 1, harbor_timber 1 — ten styles, max share 3/18.

The art migration gap is derived from `BIOME_KIT_LIST`, not hardcoded: exactly three
styles resolve to a shipped kit today (`volcanic_forge`, `crystal_glass`,
`harbor_timber`), covering 5 arenas that need refinement only; the other 13 need one
of seven new kits in Phase D/E. An earlier version of this test defined the
style→kit bridge *from* the current biomes, which made the worklist circular and
reported 17 of 18 as already migrated. Deriving it from the kit table makes it
self-updating as kits land.

Both additions are currently data-only at runtime — `artStyle` is read by tests, and
no arena declares a kind yet. Their consumers are C3 (the data-driven builder) and
Phase D/E (the kits), and both are gated so a kind with no builder path cannot be
declared: `UNIMPLEMENTED_PLATFORM_KINDS` currently lists `conveyor` and
`hardlightToggle`, and a test fails if any layout uses one.

**Phase C3 — Deck reduction + landmark geometry, arena by arena.**
The generic data-driven build path in `ArenaBuilder` (the `hybrid` decision: new path
for rewritten arenas, legacy `switch` retained for unmigrated ones, cases deleted as
they move), then rewrite each arena's `platforms` to 5–7 bold decks (240–1050px wide)
at ≥150px vertical separation, matching the three exact blueprints first
(`void_station`, `enclosed_sky`, `earth_core`), then archetypes D–H. Per arena:
geometry → validator green → re-run the correction generator → commit.
`StagePlacement` re-plans interactive elements automatically from the new decks;
the `enclosed_sky` seesaw exemption recorded in the audit suite is expected to
resolve here (its gaps are too tight today only because the vault is cramped) and
that test will start failing **correctly** when it does — the assertion is written
to catch exactly that.

**Phase E — Remaining new primitives.**
`conveyor` (mag-rail), `hardlightToggle` (3s fade-bar telegraph), `pistonLift`
(sinusoidal `MovingPlatform` mode), `gravityOrb` (curve shots + slingshot dashes,
extending today's `Bumper`), `sloped` roof sliding (extend the existing
`slopeAngle` report into an actual tangential force), `pendulumBell`, and
assigning the dead `'rubber'`/`'grate'` `SurfaceMaterial` values.

**Phase F — Art direction.**
Add the 8 `artStyle` presets as biome-kit art variants, make
`getPlatformTexture`'s surface styling kit-driven (known open gap), enforce the
15–30% background value range with a measured test on the generated palettes, and
keep the existing 7-plane parallax (do **not** reduce it — the brief's "3 planes"
style simplification is already exceeded by shipped code).

---

## 6. Risks

1. **Deck reduction is destructive.** Going from 15–23 decks to 5–7 changes every
   arena's routing, and 63 pre-existing decks are already unreachable by the
   repair reachability sweep. Stage rotation and unlocks key off IDs (safe), but
   muscle memory and any hardcoded `arenaId === '...'` geometry branch in
   `ArenaBuilder` (there are ~10) will need review.
2. **The baked correction table is geometry-keyed.** `ArenaCorrections.ts`
   (185 platform + 56 anchor) is regenerated from authored coordinates; rewriting
   geometry invalidates it wholesale. It must be regenerated per arena in Phase C,
   not once at the end.
3. **`ArenaBuilder` is ~4600 lines with a `switch (arenaId)` of 18 hand-written
   cases.** The redesign is the right moment to drive it from `ArenaLayouts`
   instead, but that is a large refactor with real regression risk. Doing geometry
   edits *inside* the existing switch is slower but far safer.
4. **No browser verification.** Per the standing constraint there is no
   Playwright/Puppeteer, so "does it look calm and readable" can only be checked
   through pure/numeric assertions (value ranges, contrast ratios, clearance
   numbers) — never visually. Art-direction claims must be reduced to measurable
   proxies.

---

## 7. Decisions needed before Phase C

See the questions raised alongside this document.
