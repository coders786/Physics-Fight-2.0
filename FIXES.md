# Physics Fight 2.0 — Engine, Input & UI Fix Report

Branch `arena/e067373c-physics-fight-2-0`, base `20926a6` of `main`.

## Verification (no browser tooling used)

Per the constraint, **no Playwright / Puppeteer / Selenium or any headless browser was used.**
Everything below was verified by static inspection, the TypeScript compiler, the production
bundler, and deterministic Node/Vitest unit checks.

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | **exit 0** (now also covers `tests/`) |
| Build | `npm run build` | **exit 0** — 39 modules, 2,451.87 kB (gzip 588.03) |
| Unit tests | `npx vitest run` | **149 passed / 0 failed** across 6 files |

Baseline for comparison: 33 modules, 2,436.53 kB (gzip 582.07). The +15 kB (+5.9 kB gzip) is
the six new pure modules; no runtime art or data was added.

---

## Fix 1 — Performance

### Audit findings (measured, not assumed)

- `shadowBlur`: **0 occurrences** anywhere in `src/`. Nothing to replace.
- Live `Graphics` / `add.graphics` objects in the combat loop: **0**. All drawing is pre-baked.
- Gradients: **253**, and every one is inside an offline texture baker that runs once at load —
  none are created per frame.
- `devicePixelRatio`: **0 references** in `src/` before this change — supersampling was
  hard-coded at 2× regardless of display.
- Particle / popup / VFX pools: already pooled in `JuiceManager`. Projectiles already bounded by
  `MAX_PROJECTILES = 52` with recycling.
- There is **no runtime debris system**; "debris" is pre-baked stage art, so there was nothing to
  pool.
- A 90 Hz accumulator already existed but was hand-rolled inline in `BattleScene`.

### Changes

**`src/gfx/DisplayScale.ts`** (new) — DPR/supersample policy in one testable place.
`resolveSupersample()` clamps to `[1, 2]` (the requested `Math.min(devicePixelRatio || 1, 2)`
cap) while keeping a camera-zoom headroom floor, and `roundStaticBlit()` snaps static blit
coordinates to whole pixels. `window.__pf2Supersample` overrides for A/B testing.

**`src/gfx/ProceduralTextures.ts`** — `UHD_SS` now comes from `resolveSupersampleFromWindow()`
instead of the hard-coded `2`. On a dpr-1 desktop this drops baked texel count ~36%; on a dpr-3
phone it caps at 2 instead of over-baking. `HD_SCALE` stays the exact reciprocal, so no
downstream code assumes a literal 2×.

**`src/systems/FixedTimestep.ts`** (new) — strict fixed-timestep accumulator, extracted and
hardened: `FIXED_DT_SEC = 1/90`, `MAX_FRAME_DELTA_SEC = 0.05` (the requested clamp),
`MAX_SUBSTEPS = 3`, plus refresh-rate jitter snapping. Exposes `alpha` for render interpolation
and `lerpPose` / `lerpAngle` (shortest-arc) helpers. Reports `saturated` / `wasClamped` so the
spiral-of-death condition is observable rather than silent.

**`src/scenes/BattleScene.ts`** — replaced the inline `physicsAccMs` bookkeeping with a
`FixedTimestepAccumulator`. `update()` now consumes `frame.steps` and feeds `frame.alpha` to
render transforms as `interpAlpha`.

**`src/systems/JuiceManager.ts`** — added `spawnShockwaveRing()`, a bounded free-list pool
(`MAX_ACTIVE_RINGS = 12`) for expanding blast rings. Previously each explosion did
`add.image('p_ring')` → tween → `destroy()`, i.e. one allocation + one GC per blast. During TNT
chains and supernovas that was the largest remaining per-frame allocation source.

**`src/systems/WeaponSystem.ts`** — the explosion blast ring now calls the pooled
`spawnShockwaveRing()` instead of creating and destroying an image.

**`src/scenes/UIScene.ts`** — HUD card roots are positioned through `roundStaticBlit()`. These
roots are static between resizes (they never animate), so snapping them to whole pixels puts
every child `Text` on a pixel boundary instead of letting the fractional `uiScale`
bilinear-filter it.

### Residual gaps, deliberately not touched

These are real, but changing them needs visual confirmation I cannot make without a browser:

- `main.ts` still has `roundPixels: false` and no renderer-level DPR cap. The DPR cap that
  matters for cost (texture supersampling) is done; the renderer flag is a visual-quality
  decision.
- `main.ts` uses a custom ~95 FPS `setTimeout` scheduler rather than Phaser's RAF loop.
- Gravity is inconsistent: `main.ts` passes `1.12` while `PhysicsTuning.gravityY` is `1.04`.
  Reconciling this changes game feel, so it needs a human play-test.
- `StageLayerDirector.update()` (L240–330) runs per node per frame. Its positions are *animated*
  parallax, so rounding them would cause visible stepping — this is why `roundStaticBlit` is
  applied to the HUD and not here.
- Two one-shot tweens still allocate (`WeaponSystem` L2155 warn-line, L4331 stuck-projectile).
  Both are rare events, not per-frame.

---

## Fix 2 — The `S` key / AEGIS SHIELD conflict

**Root cause.** All three keyboard read paths in `InputManager` computed
`stationaryDownBlock = !aimClutch && !atkHeld && rawX === 0 && rawY > 0.5`, which fed
`wantsShield` in `Fighter`. So holding `S` while standing still raised the Aegis Shield — and the
legend literally documented it as `G / S`.

**`src/systems/InputBindings.ts`** (new) — single source of truth for the binding tables.
`P1_BINDINGS` maps `S` to `moveDown` **only**; shield is `KeyG`. Includes
`findBindingConflicts()`, a verifier that returns every movement axis colliding with an action
slot, and `assertNoMovementActionConflict()`. `resolveShield({ allowStationaryDownGuard })` and
`resolveTurretSnap({ downAxisIsFree })` encode the routing decisions as pure functions.
`CONTROL_LEGENDS` generates every legend string from the same tables the input code reads, so the
UI cannot drift from the bindings again.

**`src/systems/InputManager.ts`** — deleted `stationaryDownBlock` from all three keyboard paths
and routed them through `resolveShield({ allowStationaryDownGuard: false })` +
`resolveTurretSnap({ downAxisIsFree })`. P1 explicit shield is now
`KeyG`, or `KeyK` in single-human mode, or the touch button. P2 keeps `Slash` / `Numpad2` /
`Quote`.

**`src/scenes/MenuScene.ts`** and **`src/scenes/UIScene.ts`** — every legend (menu help, bottom
HUD for single-player, split-keyboard, dual-keyboard and multiplayer-pad layouts) is now rendered
from `CONTROL_LEGENDS`. The menu help states the corrected role explicitly:
`S = AIM DOWN / FAST-FALL  (NEVER SHIELD)`. The gamepad `LT/G` legend was intentionally left
alone — pads have no WASD conflict.

### Important finding: one-way / drop-through platforms do not exist in this build

The task asked that `S` drop through one-way platforms without firing Aegis. **This build has no
one-way or drop-through platform implementation at all**, so there was nothing to unblock:

- `grep isStatic|isSensor src/systems/ArenaBuilder.ts` → nine `isStatic` hits, **zero `isSensor`**.
- `grep -rni "dropDown|dropThrough|fallThrough|passThrough|platformDrop"` → only
  `Fighter.ts:1431` (meteor slam) and an unrelated `weaponDropTimerMs`.

After unbinding, `S` cleanly does: aim downward (`resolveTurretSnap`), fast-fall dive
(`Fighter.ts:1421`, `moveY > 0.65`), and meteor slam (`Fighter.ts:1431`, `moveY > 0.55` +
dash) — with no shield. If drop-through platforms are wanted, that is a new feature, not a fix.

---

## Fix 3 — Shop UI

**`src/systems/UiText.ts`** (new) — all shop/HUD text formatting as pure, testable functions:
contrast maths, swatch resolution, hat badges, wrapping, and stage/rival labels.

**`src/scenes/LockerScene.ts`** —

- **COLORS channel sync.** Added `syncColorChannelLabels(loadout)`, called from *both* the
  channel-toggle `pointerdown` and the swatch-equip `pointerdown`. It rewrites the two channel
  buttons (re-tinting via `UIFactory.getExactButtonTex`) and every visible swatch badge in place,
  so `SET BODY` ↔ `SET ACCENT` flips on the same frame with no page switch.
- **Swatch legibility.** Replaced the one-off `col.hex === 0x22283e` special case (which only
  rescued *Obsidian Night*) with `resolveSwatchContrast()`, which lifts any dark swatch's fill and
  rim and picks a label colour meeting **≥ 3:1** against the card body. Verified for all 32
  shipped swatches in both selected and unselected states.
- **Stagger removed.** Deleted the `animateNextGridCascade` field and every assignment, and made
  `attachCardChoreography` mount cards instantly (opaque, full scale, correct Y on the creation
  frame). Hover lift is preserved. The unnamed `delay: Math.min(index * 20, 240)` was the actual
  culprit — `grep -i stagger` found nothing.
- **Hat badges.** `STYL`, `STYL+ANIM`, `REAL+ANIM`, `VEC+ANIM`, `256PX`, `256PX+ANIM` are gone
  from the UI. `hatDisplayBadge()` now yields player-facing tags (`RETRO PIXEL`, `ARCANE`,
  `MECHA`, `ROYAL`, `ANIMATED`, …) with a separate `✦ ANIMATED` strip, while
  `badge.renderMeta = { artStyle, animated, hatId }` stays the source of truth for the renderer.
  Internal metadata is preserved, just no longer shown as if it were a category.
- **ARSENAL names.** The 24-char `slice` is replaced by `balanceTwoLines(title, 24)`, which wraps
  at word boundaries and **never elides**. All five named offenders now show in full:
  `HYDRA-4 MICRO-MISSILE POD`, `MK-14 TRACKER SMART-CARBINE`, `GAU-8 VULCAN ROTARY GATLING`,
  `MURAMASA GUNBLADE REVOLVER`, `CHAMPIONSHIP BOXING GLOVES`. Verified across every weapon in
  `WEAPON_LIST`.
- **SKINS taglines.** Removed the hard slice at 34 chars that rewrote author copy (it turned
  *"Thin-film holographic interference & pixel prism glints!"* into *"…& pixel!"*). Now wrapped
  with `wrapIntoLines(tagline, { maxCharsPerLine: 22, maxLines: 3 })`; all 22 shipped taglines
  fit losslessly.
- **Page label.** The hard-coded `32 COLORS` is now derived: `${COLORS.length} COLORS`.

**`src/scenes/MenuScene.ts`** —

- **Stage pool.** The stale `ROTATING ALL (7 STAGES)` literal is replaced by
  `formatRotatingStageLabel(rotatingPoolSize)`, derived from
  `stageOrder = ['random', ...ARENAS.map(a => a.id)]` → **17**. Note the count discrepancy: the
  task said 18 arenas, `ARENAS` ships 17, and `ArenaId` declares 18 — the extra
  `boss_citadel` appears in `stageStrategyTags` but not in `stageOrder`, so it is not in the
  rotating pool. The label is now derived, so it cannot go stale again.
- **P2 rival pill.** Added `armedMode` tracking plus a real P2 pill state machine. When
  `1v1 DUEL` is set to `1P VS RIVAL CHAMPION`, the P2 selector greys out (tint `0x5a6785`, parts
  at 0.45 alpha), reads `RIVAL: AUTO-ROTATING`, shows the tooltip
  `1v1 DUEL (1P) PICKS YOUR RIVAL AUTOMATICALLY`, and clicks flash that tooltip instead of
  cycling. Otherwise it shows `P2: <name> • <passive>`. `armedMode` is set by hovering a mode card
  or touching that card's chips.

An earlier draft armed the mode on a per-card interactive overlay zone; I replaced it with
`static MODE_CARD_RECTS` + a scene-level `pointermove` hit-test, because the overlay risked
swallowing clicks on each card's chips and play button.

### Note on "legible locked/unlocked contrast"

`COLORS` swatches have **no cost, tier or locked fields** in the catalog, so locked/unlocked
contrast cannot apply to the COLORS tab as specified. That requirement is implemented where
locking actually exists (shapes, skins, auras, eyes, hands, hats, via
`addCardStatusBadge`). For COLORS the real defect was dark swatches on a dark card body, which is
what `resolveSwatchContrast` solves.

### Note on `NEON HECKSAW` vs `HACKSAW`

`NEON HECKSAW LAUNCHER` (`catalog.ts:1155`) is the **intentional catalog spelling**, not a typo
of `HACKSAW`. The real defect was the opposite direction: `WeaponSystem`'s hand-written
`projSourceMap` had *drifted* from the catalog. There is no `HACKSAW` anywhere — asserted by test.

---

## Fix 4 — In-game HUD & text

### 4a. Floating damage popups

**`src/systems/UiText.ts`** — `formatDamagePopup(amount, comicWord)` produces crisp values:
`-9`, `-22 RAMMED!`, `-10 DRILLED!`.

The key decision: long verbs are **rejected, never truncated**. An earlier draft truncated them,
which is precisely what produced `-9 • JUMBO SWIRL L`. `normalizePopupVerb` now drops anything
over 2 words, over 14 chars, or containing a digit, so a weapon name can never leak into a world
popup.

**`src/entities/Fighter.ts`** — both the hurt float and its `comicPopup` use
`formatDamagePopup(roundedDmg, opts.comicWord)`; the old `shortCause = resolvedSourceLabel.slice(0, 13)` is gone.

Full attribution still reaches the HUD: `onDamageTaken({ sourceLabel, attackerName, isKo })` feeds
`formatLastHitLog` into the `LAST HIT` log, which renders the whole line (downscaled to 292px,
floor 0.74) rather than truncating it.

**`src/systems/ProjectileAttribution.ts`** (new, extracted from `WeaponSystem`) — the projectile →
weapon table as a pure, Phaser-free module so it can be unit-tested in plain Node. Labels are
derived from `WEAPONS[id].name`, fixing the drift (`NEON HECKSAW` → `NEON HECKSAW LAUNCHER`,
`MK-14 SMART CARBINE` → `MK-14 TRACKER SMART-CARBINE`, `GAU-8 VULCAN GATLING` →
`GAU-8 VULCAN ROTARY GATLING`, `MURAMASA GUNBLADE` → `MURAMASA GUNBLADE REVOLVER`).
`WeaponSystem` re-exports everything, so existing import sites are unchanged.

### 4b. Round-intro banner lore

**`src/systems/UiText.ts`** — `formatRoundIntroSubtitle()` wraps `NAME • subtitle` at
62 chars × 2 lines and progressively drops trailing subtitle *clauses* at word boundaries until
it fits, so the arena name always survives. No mid-word ellipsis, ever.

While building this I found and fixed a defect in my own `wrapIntoLines`: it could silently
**drop** trailing words once `maxLines` ran out. It is now lossless — the un-placed tail is folded
onto the final line — and `linesFit()` lets callers detect "did not fit" and react instead of
losing text.

The three reported truncations are fixed and asserted against the real catalog strings:
`Zero-gravity habit…` (void_station, 76-char subtitle), `Permanently sealed…` (enclosed_sky,
82 chars), `Molten magma bri…` (earth_core, 70 chars). Every one of the 17 shipped arenas wraps
cleanly.

**`src/scenes/UIScene.ts`** — two-line subtitles grow the pill to 512×76. The banner appears at
`(isBoss ? 158 : 104) * uiScale` full scale, then after **600 ms** tweens over 260 ms to a docked
upper-third position `(isBoss ? 74 : 52) * uiScale` at `0.68 * uiScale` (`bannerDocked = true`)
before fading. `layoutHud()` re-applies the docked Y and scale, so a mid-round resize cannot
re-centre the banner over the spawn platforms.

### 4c. Offscreen opponent indicator (`TORUS 7.0m`)

**Root cause was a unit mismatch.** The old `inView` test compared a **25 world-pixel** margin
against a **98×44 screen-pixel** pill, then clamped with `padTop = 118` / `padBot = 235|64`. A
fighter just outside the world view was classified off-screen, and the badge was drawn at the
fighter's own projected screen position — straight on top of a visible TORUS.

**`src/systems/ViewportMath.ts`** (new) — `computeOffscreenIndicator()` with a strict contract:

- Visibility is decided **in world space against the world view**, using the target's real body
  radius (`(spec.radius ?? 32) * minion * boss * scaleMultiplier`), so giant-overdrive scaling and
  camera zoom cannot desynchronise it from what the player sees.
- `onScreen === true` ⇒ **skip the badge entirely**.
- `onScreen === false` ⇒ anchor via `clampPointToRectEdge`, projecting from screen centre along
  the true `atan2` bearing onto the safe-rect edge.

**`src/scenes/UIScene.ts`** — radar rewritten onto that contract, with `safeRect` padding
54/54/118/(235 when touch controls are shown, else 64) and `edgeSlackWorld: 8`.
`formatRadarDistanceMeters(dist, 60)` gives whole metres with a floor of 1 (never `0.0m`). The
`DANGER! <name>` branch and the +40px de-overlap are preserved.

A test sweeps all 36 directions × 4 distances and asserts the badge never sits on the fighter's
own projected position whenever that projection lands inside the screen.

I also hardened the function against a non-finite target (a body removed mid-frame), which would
otherwise leak `NaN` into `setRotation` / `setPosition` and corrupt the badge transform for the
rest of the match.

### 4d. Bonus, same bug class

`UIScene` was chopping fighter names in FFA/raid HUD cards:
`count >= 3 && name.length > 8 → name.slice(0, 7) + '.'`, rendering `SIR ANVIL` as `SIR ANV.`
(the only shipped name over 8 chars). Replaced with a font auto-fit that measures the real
remaining width beside the weapon label and shrinks the type (floor 7.5px) instead of cutting the
name. The decision is cached and only recomputed when the title or the card budget changes, so it
adds no per-frame text measurement.

---

## Files

### New — pure, DOM-free, unit-testable

| File | Purpose |
| --- | --- |
| `src/systems/FixedTimestep.ts` | 90 Hz accumulator, 0.05 s clamp, substep ceiling, jitter snapping, interpolation alpha |
| `src/systems/ViewportMath.ts` | World/screen conversion, rect-edge clamping, offscreen-indicator contract, radar distance |
| `src/systems/InputBindings.ts` | Binding tables, conflict verifier, shield/turret-snap resolution, generated control legends |
| `src/systems/UiText.ts` | Damage popups, last-hit log, subtitle wrapping, hat badges, colour-slot state, contrast, stage/rival labels |
| `src/systems/ProjectileAttribution.ts` | Projectile → catalog weapon label/icon (extracted from `WeaponSystem`) |
| `src/gfx/DisplayScale.ts` | DPR supersample cap, zoom headroom, static blit rounding |

### New — tests and config

| File | Purpose |
| --- | --- |
| `tests/fixedTimestep.test.ts` | 19 tests — clamping, substeps, rate-independence, alpha, determinism |
| `tests/inputBindings.test.ts` | 27 tests — zero `S` collision, shield routing, turret snap, legends |
| `tests/viewportMath.test.ts` | 32 tests — overlap, projection, edge clamping, offscreen contract |
| `tests/uiText.test.ts` | 51 tests — colour slots, contrast, popups, wrapping, hats, subtitles, stage labels |
| `tests/projectileAttribution.test.ts` | 9 tests — catalog-exact labels, drift regressions |
| `tests/displayScale.test.ts` | 11 tests — DPR cap/floor, headroom, override, blit rounding |
| `vitest.config.ts` | Node environment, `tests/**/*.test.ts` |

### Modified

| File | What changed |
| --- | --- |
| `src/scenes/UIScene.ts` | Radar rewrite, banner wrap/dock, generated legends, full-line damage log, HUD card name auto-fit, pixel-snapped card roots |
| `src/scenes/LockerScene.ts` | Colour channel sync, swatch contrast, stagger removal, hat badges, ARSENAL/SKINS wrapping, derived page label |
| `src/scenes/MenuScene.ts` | Generated legends, derived rotating-pool size, P2 rival auto-rotating pill |
| `src/systems/InputManager.ts` | Removed `stationaryDownBlock`; routed through `resolveShield` / `resolveTurretSnap` |
| `src/systems/WeaponSystem.ts` | Attribution extracted + re-exported; blast ring pooled |
| `src/systems/JuiceManager.ts` | New pooled `spawnShockwaveRing()` with bounded free list and teardown |
| `src/scenes/BattleScene.ts` | Swapped inline accumulator for `FixedTimestepAccumulator` + interpolation alpha |
| `src/entities/Fighter.ts` | Damage popups via `formatDamagePopup` |
| `src/gfx/ProceduralTextures.ts` | Supersample from `resolveSupersampleFromWindow()` instead of hard-coded 2 |
| `package.json` / `package-lock.json` | `vitest` devDependency; `test`, `test:watch`, `typecheck` scripts |
| `tsconfig.json` | `include` now covers `tests` and `vitest.config.ts`, so `tsc --noEmit` checks the tests too |

---

## Test coverage mapped to the requested checks

| Requested check | Where |
| --- | --- |
| Fixed-timestep accumulator clamping | `tests/fixedTimestep.test.ts` — 0.05 s clamp holds for deltas up to `MAX_SAFE_INTEGER`; 60/90/120/144 Hz each fund **exactly 90 steps/sec**; 1 FPS spiral guard; alpha ∈ [0,1) |
| COLORS slot state formatting | `tests/uiText.test.ts` — a full 16-swatch page is toggled and every badge re-derived; equipped badges stay stable, all 14 others flip in one call |
| Viewport offscreen check math | `tests/viewportMath.test.ts` — includes an explicit regression asserting the **old** 25px centre-point rule classified a visible fighter as off-screen |
| P1 input map has zero `S` collision | `tests/inputBindings.test.ts` — `S` bound to `moveDown` only, absent from every action slot, `findBindingConflicts()` empty for all three tables; plus a deliberately broken table proving the verifier is not vacuous |

Three test failures found real issues rather than being waved off: the `saturated` flag was
computed after the accumulator had already been trimmed (always false — fixed by deriving it from
the *demanded* time), a `NaN` target could corrupt the radar transform (fixed), and
`wrapIntoLines` could silently drop words (fixed).
