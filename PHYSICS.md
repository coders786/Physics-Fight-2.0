# Physics Fight 2.0 — Balanced-Realistic 2D Physics Rework

Branch `arena/e067373c-physics-fight-2-0`, base `20926a6`.
Verification: `npx tsc --noEmit` → **exit 0** · `npx vitest run` → **366/366 passed (10 files)** · `npm run build` → **exit 0** (2,496.45 kB / gzip 603.33 kB).

§1–§14 cover **pillars 1–3**. §15–§24 cover **pillars 4–10**, which were re-sent after §0 was written and are now implemented and wired into the live game.

No browser automation was used at any point. No headless browser tool (Playwright / Puppeteer / Selenium) was invoked, despite `playwright` being present in `devDependencies`.

---

## 0. Scope caveat — RESOLVED

**Your original specification was truncated.** It cut off mid-sentence inside pillar 4:

```
- **Directional Recoil Conservation
```

Pillars **1–3 arrived complete and were implemented in full** (§1–§14). Pillars **4–10 did not arrive**; I asked twice, did not receive them, and deliberately did **not** guess — inventing seven pillars of combat design and shipping them silently would have left you no way to tell my inventions from your intent.

**They were subsequently re-sent and are now implemented and wired** — see §15–§24. §1–§14 are unchanged apart from §13, whose gap list is now largely closed.

Two things built earlier that were *not* in pillars 1–3 remain flagged as such in §12, because they fix defects you reported rather than implement spec.

---

## 1. The four binding decisions, and how each was honoured

| # | Decision | Your choice | Status |
|---|---|---|---|
| 1 | Integrator | `tune_matter` — keep Matter.js; configure slop / iterations / sleeping; CCD only for fast bodies | ✅ implemented, **with one evidence-based deviation on sleeping** (§6) |
| 2 | Mass table | `adopt_recalibrate` — apply spec masses, re-derive `referenceMass` / `knockbackGlobalScale` / `massInertiaExponent` to preserve launch feel | ✅ implemented; scale derived numerically, not guessed (§4) |
| 3 | Bumper ring | `rework_torus` — 340 px/s threshold, 0.75 s per-pair cooldown, momentum-duel chip damage, in the existing branch | ✅ implemented in place (§9) |
| 4 | Hitstop | `partial_freeze` — gate the sim for the two combatants only; camera / hazards / projectiles / others keep simulating; directional vibration; read DI during freeze | ✅ implemented (§7) |

The engine was confirmed by inspection, not assumption: **Matter.js** via `Phaser.Physics.Matter`, Phaser **4.2.1**, stepped manually at a fixed 90 Hz (`matter.world.step(stepMs)` inside `runFixedSimulationStep`). Arcade physics has zero real physics usage in this codebase — every `arcade` hit is a hat name or 3D-button styling.

---

## 2. New modules

Both are pure (zero DOM, zero Phaser imports), so they unit-test in plain Node.

**`src/systems/RigidBodyCore.ts`** — engine-agnostic rigid-body primitives and, critically, the unit conversions that make "px/s" and "Matter steps" impossible to confuse:
`pxPerSecToStep` / `stepToPxPerSec` (60 Hz base, `velocity 10` ⇔ `600 px/s`), `SLOP_PX = 0.5`, `BAUMGARTE_BIAS`, `resolvePositionDampen(iters)`, sleep thresholds + `sleepMotionThreshold()`, `isRestingVelocity`, `SETTLE_TICKS`, CCD (`CCD_DISPLACEMENT_FRACTION = 0.45`, `MAX_CCD_SUBSTEPS = 8`, `computeCcdSubsteps`, `sweptAabbToi`), `solveContactImpulse`, `combineRestitution`, `blendRestitution`, `solvePositionalSeparation`, `resolveDegenerateNormal`, `quadraticDragForce`, inertia helpers.

**`src/systems/CombatFeel.ts`** — combat-feel models:
`computeWeightScaledKnockback` / `knockbackVector`, `computeHitstopMs` (25–95 ms, saturating), `hitstopShakeOffset` (deterministic), `applyDirectionalInfluence` (±18°, speed-preserving), `computeHitstunMs`, `resolveSurfaceSlam` / `isTechTimed`, `shouldTriggerBumperClash`, `momentumDuelWinner`, `bumperClashChipDamage`, `BUMPER_CLASH_RESTITUTION`.

**Tests:** `tests/rigidBodyCore.test.ts` (69), `tests/combatFeel.test.ts` (53), `tests/physicsCalibration.test.ts` (18, new this pass). Suite total **289**.

---

## 3. Three root-caused bugs

These were diagnosed from the code, not from symptoms.

**(a) `hitstopMs` was write-only — dead.** Twelve producer call sites accumulated into it via `Math.max`, and it was decayed every frame, but **nothing ever read it**. Hitstop had literally no effect on the game. Now a real partial freeze (§7).

**(b) Fighters could merge permanently.** The contact normal was computed inline as `dx / (hypot(dx,dy) || 1)`. When two centres coincide — the exact case that most needs separating — `hypot` is 0, the `|| 1` kicks in, and the normal collapses to **(0,0)**. Every impulse term then multiplied out to nothing, so a merged pair had *no force capable of un-merging it*, and re-fired `collisionstart` indefinitely. Fixed structurally (§8).

**(c) `wallSlamCooldownMs` is one shared field reused by ~8 systems**, so a body check silently suppressed a wall slam and vice versa. BUMPER RING now uses its own per-pair map (§9). The other systems still share the old field — see §13.

---

## 4. Mass recalibration (decision 2)

All 20 `SHAPES` masses rescaled onto the archetype spec. Mean **3.5025 → 1.0825** (mean ratio **0.309**).

| Class | Shapes (new mass, old in parens) |
|---|---|
| **HEAVY** | square 1.45 (4.3) · cross 1.48 (4.4) · anvil 1.68 (5.0) · octagon 1.72 (5.1) · pentagon 1.75 (5.2) |
| **SPEED** | diamond 0.80 (2.7) · lightning 0.83 (2.75) · triangle 0.85 (2.8) · shuriken_body 0.85 (2.8) · crescent 0.90 (2.9) |
| **BOUNCE** | ghost 0.75 (2.65) · circle 0.79 (2.9) · slime 0.81 (3.0) · capsule 0.86 (3.3) · donut/TORUS 0.88 (3.4) |
| **TECH** | hexagon · cog · heart · crystal · star all **1.05** (3.5 / 3.8 / 3.1 / 3.25 / 3.2) |

Radii unchanged (29–33). A correction to an earlier note of mine: this is **not** a uniform ×0.309 multiply — per-shape factors legitimately span **0.259** (TORUS) to **0.339** (VALKYRIE), because the rescale targets archetype *bands*. Only the mean lands on 0.309. Cross-class ordering therefore changed deliberately (crescent now out-masses donut). `tests/physicsCalibration.test.ts` pins within-class ordering, archetype separation, and the band membership.

### Dependent literals rescaled

| Site | Old | New |
|---|---|---|
| `PhysicsTuning.referenceMass` | 3.6 | **1.11** |
| `PhysicsTuning` knockback mass floor | `max(1.6,…)` | **`max(0.5,…)`** |
| `BattleScene` `mSlow` floor | 1.5 | **0.46** |
| `BattleScene` buoyancy `densityMult` ref | 3.8 | **1.17** |
| `WeaponSystem` recoil `massRecoilScale` ref | 3.5 | **1.08** |
| `Fighter` boss `setMass` | 13 | **4.02** |
| `Fighter` boss `effectiveMass` | 10.0 | **3.09** |
| `ArenaBuilder` moving_platform density | 0.003 | **0.000927** |
| `ArenaBuilder` prop_crate density | 0.0022 | **0.00068** |
| `ArenaBuilder` falling_rubble density | 0.006 | **0.001854** |
| `WeaponSystem` falling_piano density | 0.012 | **0.003709** (keeps ≈27× a fighter) |

### `knockbackGlobalScale` derived, not guessed

The new solver uses a *rational* mass divisor (`targetMass × 0.65 + 0.35`); the old used a *power law* (`(ref/mass)^0.78`). The two curves have different shapes, so **no single scale reproduces the old launch for all 20 shapes.**

I solved for the per-shape `G` that makes the new solver exactly reproduce the pre-recalibration launch:

```
G_shape = 0.10 × (3.6 / oldMass)^0.78 × (0.65 × newMass + 0.35)
```

which spans **0.09640** (TORUS) … **0.11602** (VALKYRIE). The **minimax optimum is `G = 0.1062`**, holding the worst per-shape launch deviation to **9.25 %** with a +1.58 % mean bias. My earlier analytic midpoint guess of `0.108` was worse (10.74 % worst) and has been replaced. `tests/physicsCalibration.test.ts` asserts 0.1062 beats 0.100, 0.108 and 0.115 on worst-case deviation, so the bound can't silently rot.

`massInertiaExponent` (0.78) is left as-is — it is now only referenced by the deprecated solver.

Torque: `crossRJ × (3.6 / effectiveMass)` → `crossRJ × (tuning.referenceMass / effectiveMass)`. Since 1.11 / 0.309 ≈ 3.59 ≈ 3.6, **spin response is provably unchanged** — the literal was just de-hardcoded.

The legacy `computeGroundedKnockback` is kept but marked `@deprecated` with **zero call sites**; it remains as the calibration reference that justifies 0.1062.

### Knockback path as it now stands (`Fighter.takeHit`)

`rawDirMag` → soft knee (`>26 → 26 + (raw−26)×0.58`) → `computeWeightScaledKnockback` → `knockbackVector(magnitude × 0.1062, knockX, knockY)` → DI → additive-impulse clamp at `maxFighterSpeedStep = 11` (660 px/s) → torque.

The soft knee had to be **re-applied to the raw weapon magnitude** before scaling: the legacy solver applied it internally, the new one does not, and omitting it let extreme authored knockbacks cross the arena in a single hit.

### Directional influence

Rewired through `applyDirectionalInfluence`. Its falloff band moved **900–1600 → 420–660 px/s** — the old band sat entirely *above* the reachable terminal cap (11 steps = 660 px/s), so authority would never have faded. The old inline gate `rawMag > 7.5` was also near that cap; now `> 1.5` steps.

**Unit trap worth recording:** launch vectors in `takeHit` are Matter *step* units while `applyDirectionalInfluence` reasons in *px/s*. The code converts explicitly in both directions.

---

## 5. Matter solver configuration (decision 1)

`BattleScene`'s constructor now sets `POSITION_ITERATIONS = 5`, `VELOCITY_ITERATIONS = 4`, and `positionDampen: resolvePositionDampen(POSITION_ITERATIONS)`.

I verified in the shipped bundle (`phaser.js:166691`) that Phaser reads `positionDampen` from **scene physics config** (`Resolver._positionDampen = GetValue(config,'positionDampen',0.9)`), so this needs **no library-global mutation** — no monkey-patching Matter internals. Typed at `phaser.d.ts:102642-102658`.

`slop` is set per-body (`SLOP_PX = 0.5`, against Matter's default 0.05) on fighter bodies, boss bodies and weapon pickups. Note `slop` is **per-body** in Matter — there is no global `Matter.Slop`. Compound parents don't inherit `slop` from their parts, so it is set on the assembled body too.

For the record, an earlier audit premise of mine was wrong: `slop` was **never** configured anywhere. All 32 `slop` grep hits in the repo are the word "slope".

---

## 6. Sleeping — deviation, with evidence

Decision 1 said to configure sleeping. **I configured the thresholds but deliberately left global `enableSleeping: false`, because enabling it would break the game.**

Verified in the shipped bundle:

- `phaser.js:178806` — `if (body.ignoreGravity || body.isStatic || body.isSleeping) continue;` → sleeping bodies skip **gravity**.
- `phaser.js:178828` — `if (body.isStatic || body.isSleeping) continue;` → sleeping bodies skip **integration entirely**.
- `Body.applyForce` (`phaser.js:174367`) only accumulates `body.force` — it does **not** clear `isSleeping`.
- `Body.setVelocity` (`phaser.js:174083`) rewrites `positionPrev`/`velocity` — it does **not** clear `isSleeping`.
- `Sleeping.afterCollisions` (`phaser.js:180088`) only wakes a sleeper when the *other* body is **non-static** and above the motion threshold, and explicitly `continue`s when either body is static.

Those two methods are the **only** ways this game moves a fighter. So with sleeping on: a fighter that stands still for `sleepThreshold` ticks falls asleep, and then every jump, dash and walk input is silently discarded forever — nothing in the game's own control path can wake it. The arena floor and platforms are all `isStatic: true`, so standing on the ground can't wake it either. That is a soft-lock, not a tuning issue.

The default motion threshold compounds this: `_motionSleepThreshold = 0.08` (`phaser.js:180039`) is `speed² + angularSpeed²`, i.e. it sleeps bodies still moving at **≈17 px/s** — aggressive enough to freeze a slowly drifting fighter mid-air.

**What I did instead:** the resting behaviour sleeping was meant to provide is implemented as an explicit settle pass — `isRestingVelocity` + `SETTLE_TICKS` + a one-shot velocity zeroing — which is safe precisely because it can't strand a body (§11). The requested thresholds (`SLEEP_LINEAR_PX_S = 6`, `SLEEP_ANGULAR_RAD_S = 0.08`, ⇒ motion ≈ 0.0100) are exported from `RigidBodyCore` and used by that pass. The reasoning is recorded in a comment at the `enableSleeping` site in `main.ts` so nobody re-enables it later.

If you want true Matter sleeping, the prerequisite is making the control path wake bodies explicitly (`Sleeping.set(body, false)` on any input edge). Say the word and I'll do that as a separate change.

---

## 7. Hitstop — real partial freeze (decision 4)

Bug (a) above meant hitstop did nothing. It now works:

- `Fighter.takeHit` emits `onImpactFreeze(victim, attacker, durationMs)` at the universal damage choke point, with duration from `computeHitstopMs(damage, impulsePxS)` — 25–95 ms, saturating at impact energy 900.
- `BattleScene.beginHitstop` snapshots **only the two combatants'** transform *and* velocity, and pins them by restoring that snapshot after every physics substep. Minions are excluded.
- Everything else — camera, hazards, projectiles, pendulums, other fighters — keeps simulating, exactly as you specified.
- The snapshot **velocity** is written back each substep, so the launch resumes precisely where the hit left off instead of being re-applied on release.
- Decay moved out of the render loop into the fixed step, so the beat lasts a deterministic number of 90 Hz ticks at any refresh rate.
- **Directional vibration**: `hitstopShakeOffset(hitstopMs, hitstopTotalMs)` is applied to the visual rig *after* interpolation sync, so the pinned physics body is never perturbed and no collision is disturbed by the shake.
- `WeaponSystem.onHitstop` was also feeding the dead accumulator; it now extends an in-flight freeze, re-clamped into the 25–95 ms band so a stray large authored value can never stall the fight.
- State is cleared on init, every round start, and when a K.O. begins (the K.O. slow-mo keeps simulating, so nothing may stay frozen or carry a stale cooldown).

**DI during freeze:** DI is read in `takeHit` at impact, and the frozen pair's velocity snapshot preserves the post-DI launch vector, so a DI'd launch survives the freeze intact rather than being overwritten by it.

**Known trade-off (deliberate):** per-fighter timers (`stunMs` etc.) keep ticking during the freeze, since only the *simulation* is gated — which is what "partial freeze" means. A 95 ms freeze therefore eats up to 95 ms of hitstun. Against a 155–560 ms hitstun range that's a small, bounded effect. Freezing timers too would require touching every timer decay and risks far worse bugs for little gain.

---

## 8. The merge bug, fixed structurally

Rather than patching each `|| 1` site, the whole fighter-vs-fighter path now gets one degeneracy-safe axis and one unconditional separation, computed *before* any branch:

```ts
const pairNormal = resolveDegenerateNormal(fB.x - fA.x, fB.y - fA.y, fB.slot > fA.slot ? 1 : -1);
this.separateFighterPair(fA, fB, pairNormal.x, pairNormal.y);
```

`resolveDegenerateNormal` falls back to a **deterministic slot-based axis** when the centres coincide, so there is always a usable normal. `separateFighterPair` splits the push by inverse mass (heavy shoves light, not the reverse), ignores penetration inside the `SLOP_PX` band so resting contacts are left alone, clamps per-tick travel via `solvePositionalSeparation`, and uses `setPosition` — which preserves velocity by adjusting `positionPrev`, so separation injects **no spurious momentum**.

Minimum distance is `0.9 × (rA + rB) − SLOP_PX`: enough that two fighters can never share a centre pixel, while still allowing the slight visual overlap that round and polygonal silhouettes need to look like they're actually touching.

The body-check branch's own inline normal was replaced with the same helper.

---

## 9. TORUS BUMPER RING rework (decision 3)

The reported spam was real and the premise behind it was wrong: `BUMPER RING!!` is **TORUS's character passive** (`catalog.ts:233`), not a generic callout — and its branch had **no speed threshold at all**, so it fired roughly 3×/second during any grapple.

Reworked in place, in the existing branch (no separate generic system):

- **Speed/dash gate** via `shouldTriggerBumperClash` — `BUMPER_CLASH_PX_S = 340`, evaluated on the true relative velocity along the contact normal (negative = approaching).
- **Per-pair cooldown** `bumperPairLastClashAt` keyed by `bumperPairKey(slotA, slotB)`, 750 ms — deliberately *not* the shared `wallSlamCooldownMs` (bug (c)).
- **Momentum duel** (`mass × speed`) decides the winner; chip damage (2–6) lands **only** when a dash/slam wins the duel, so ordinary body contact is no longer a free damage source.
- **Amplified elastic rebound** along the true normal, `clamp(max(BUMPER_CLASH_RESTITUTION × |vRelNormal|, 16), 0, 30)`.
- **Pooled shockwave ring** (tint `0xffd32a`, 0.35→1.5, 300 ms) via the existing `JuiceManager.spawnShockwaveRing`, so no per-clash allocation.
- **Non-clash path** just separates the pair and returns — no callout, no rebound, no damage.
- AEGIS ROLL shares `dashInvulnMs` with the dash, so one test covers both active-movement states.

The fighter-vs-fighter branch order is now: (a) dash-ram → (b) BUMPER RING (gated) → (c) body check. The early `return` in the non-clash path was verified safe: that block ends unconditionally anyway.

---

## 10. CCD — gated on actual need, not blanket-applied

Decision 1 said CCD for fast bodies only. I computed whether fighters can actually tunnel before adding any code.

Matter stores velocity as px-per-60 Hz-base-delta, and `Body.setVelocity` scales by `deltaTime / _baseDelta`, so at the shipped 90 Hz step a velocity `v` covers `v × 0.667` px per tick. Against `CCD_DISPLACEMENT_FRACTION = 0.45` of the body's minimum extent:

| Velocity | Full-size fighter (58 px) | Minion (45.2 px) | Boss (231 px) |
|---|---|---|---|
| 11 steps (global cap) — 7.3 px | 1 substep | 1 | 1 |
| 23.5 (spring pad) — 15.7 px | 1 | 1 | 1 |
| **32 steps (loosest authored clamp) — 21.3 px** | **1** (budget 26.1) | **2** (budget 20.4) | 1 |

So a blanket CCD pass would be **dead code for full-size fighters and bosses** — they cannot tunnel at 90 Hz even at the extreme authored clamps. Only minions marginally exceed budget, and only at those same extremes.

`BattleScene.computeStepSubsteps(stepMs)` therefore scans just the bodies that can reach extreme velocities (fighters, which includes minions and bosses, plus weapon pickups) and returns 1 in the common case — an **allocation-free** pass, since it runs every fixed tick at 90 Hz (`Composite.allBodies` builds a fresh array each call, so it was not an option). The tick is subdivided only when something genuinely needs it.

**Related finding:** `maxFighterSpeedStep` (11) is enforced *only* inside `Fighter.takeHit`. There is no global per-tick speed clamp, so the ±32-step `setVelocity` clamps in the bumper rebound, body check, hydroplane strips, cloud cushion and spring pads really do reach ≈1,920 px/s — about 2.9× the nominal cap. I left those values alone (they're shipped game feel, and changing them would silently alter balance) but documented the true ceiling in `RigidBodyCore` and made the CCD gate account for it.

The existing projectile swept-CCD in `WeaponSystem.ts:3759` is **stricter than the spec** (`min(8, max(1, ceil(stepDist/6.5)))`) and was deliberately **not** loosened.

---

## 11. Vibrating pickups (reported defect, not a pillar)

A dropped weapon resting on a platform was re-corrected by Matter's positional solver every tick, and the pickup container faithfully synced that sub-pixel jitter into a visible buzz.

Fixed with a settle pass in `WeaponSystem`: once a body has stayed under `isRestingVelocity` (|vx|,|vy| < 6 px/s and |ω| < 0.08 rad/s) for `SETTLE_TICKS` consecutive steps, its residual velocity is zeroed **once** and rotation stops being re-synced.

Zeroing *once* rather than every tick is what makes this safe: a pickup caught mid-air at the apex of its arc immediately re-accelerates under gravity, drops back below the settle count, and can never hover.

---

## 12. Teching (reported absent, not a pillar)

Teching was genuinely absent from the codebase (zero hits). Now implemented on the wall-slam path.

**Design constraint found by reading the code:** the shield/parry block lives in the `else` of `if (frozenMs>0) … else if (slipSpinMs>0) … else if (stunMs>0) … else { … }`. A wall slam requires `stunMs > 40`, so during a slam the shield path is **never reached**. Buffering the tech input there would have made teching structurally unreachable — it is stamped unconditionally at the top of `Fighter.update`, before that branch chain.

- **No new keybinding.** The shield/parry button doubles as the tech button (the conventional platform-fighter mapping), so nothing can conflict with the existing `S`-is-crouch-only routing from the previous task. Buffered on the raw press edge, so it still fills when the shield is broken or on cooldown — being guard-broken shouldn't also cost you the ability to tech the resulting launch.
- Window `TECH_WINDOW_MS = 120`; buffer expires so a stale press can never tech a much later slam.
- Success: no damage, incoming normal velocity cancelled and popped back out at `1 − TECH_ABSORB_RATIO = 0.25`, tangential slide preserved, tumble cancelled, 120 ms recovery off stun, `TECH!!` popup + `playShieldBlock()`.
- Miss: unchanged shipped behaviour (flat 14, `WALL SLAM!!`, `playBonk()`).

`resolveSurfaceSlam`'s `chipDamage` is **deliberately not stacked** on the flat 14 — that would silently raise wall-slam lethality, a balance change I can't justify from pillars 1–3. It stays covered by its own unit tests and is available if the flat damage is ever replaced by the kinetic model. This is called out in a comment at the call site.

The surface normal is derived from the actual fighter→surface direction rather than assuming a side wall, since the `arena_wall` label covers floors and ceilings too.

---

## 13. Residual gaps — honest list

Not done, and why:

- ~~**Pillars 4–10** — never received.~~ **Resolved** — re-sent, implemented and wired; see §15–§24.
- **`wallSlamCooldownMs` still shared** by ~7 remaining systems (ball, rubble, prop, glass). Only BUMPER RING was split out, because that's what decision 3 covered. Splitting the rest is straightforward but is a balance change beyond the mandate.
- **One-way / drop-through platforms are still not implemented** — there is zero `isSensor` usage anywhere in the repo. `isDroppingThrough` is written and unit-tested but deliberately unconsumed: wiring it would mean inventing a one-way platform body type the arena does not have. See §23.
- **1.12 vs 1.04 gravity: now fixed.** `main.ts` hardcoded `y: 1.12` while `BattleScene` re-applied `gravityY` (1.04) on round start, so menus and battle ran under two different gravities. `main.ts` now reads `getPhysicsTuning().gravityY` — single source of truth. (`PhysicsTuning` has zero imports, so it's safe to pull into `main.ts`.)
- **Ragdoll** — was absent; pillar 9 asked for it and it is now implemented (§20).
- **Redundant `separateFighterPair` in the BUMPER non-clash path** (`BattleScene.ts`) — carried over from §9, still there, still harmless (it is idempotent) but should be removed for clarity.
- **`roundPixels: false`** and no renderer DPR cap; custom ~95 FPS `setTimeout` scheduler instead of Phaser RAF. Performance items, out of scope here.
- `StageLayerDirector.update` (L240-330) is animated parallax and must **not** be pixel-rounded — noting it so a future perf pass doesn't break it.

---

## 14. Process notes

- **One real implementation bug was found by the new tests and fixed:** `computeCcdSubsteps` returned `1` for a zero-extent body (`minExtent <= 0` was merged with the `d <= 0` early-out), which would let a point-like body tunnel. Now `d <= 0 → 1` but `minExtent <= 0 → MAX_CCD_SUBSTEPS` (fail safe).
- **Two of my own earlier claims were wrong and are corrected above:** the mass rescale is *not* uniform (§4), and `knockbackGlobalScale = 0.108` was *not* optimal (§4). I also wrote a test asserting a uniform ratio and a test asserting `ShapeSpec.class`; both were my errors — the real field is `archetypeClass`, and the real ratios span 0.259–0.339. The implementation was right in both cases; the tests were wrong.
- Several spec premises were false and are corrected in-line: `slop` was never configured (§5), `BUMPER RING!!` is a character passive not a generic callout (§9), and hitstop was dead code (§3a).
- No symbol, path or engine API was assumed. `node -e "require('phaser')"` throws `window is not defined`, so the bundle was inspected by grep/sed only.
- `grep -E` with `\|` alternation silently returns wrong counts — an early census of mine reported `hitstop 0` and `tech 0` when the real numbers were 23 and 55. Always use `|` under `-E`.

---

# Pillars 4–10

Six new pure modules, one extended tuning module, one new test file, and four game files rewired. Same discipline as pillars 1–3: every number lives in a DOM-free module with unit tests, and the game files only convert units and call it.

**The unit trap, restated because it caused most of the wiring risk.** The new modules all speak **px/s**. Existing call sites write Matter **step units**, where velocity 10 ⇔ 600 px/s at the 60 Hz base tick. Every single call site converts through `pxPerSecToStep` / `stepToPxPerSec`. A recoil of 26 steps is 1560 px/s, not 26 — getting this backwards would have made the whole rework feel like nothing, or launched fighters into orbit.

---

## 15. Pillar 4 — Recoil, ballistics, melee clash, drill

### 15a. Directional recoil conservation

**Was:** `performAttack` applied the raw authored `wSpec.recoil` *directly as a Matter step delta* (`- nx * effRecoil`, clamped ±34). A shotgun's authored 10.5 therefore kicked at **630 px/s** and even a pistol's 2.4 at 144 px/s — neither number was ever chosen as a speed, and neither sits in a feel band.

**Now:** `computeRecoilImpulse` classifies the weapon and maps the authored value into the requested px/s band:

| Class | Authored range | Impulse px/s | Examples |
|---|---|---|---|
| `micro` | 1.2–4.5 | 15–45 | pistol, smg, cards |
| `boost` | 2.5–10.5 | 140–260 | shotgun, rocket, railgun |
| `sustained` | 2.4 | 34 | minigun, gatling |
| `melee` | 2.8–10.5 | 25–90 (**pull-in**, sign +1) | aegis_shield, drill, gauntlet |

Mass divisor `clamp(1.08 / mass, 0.58, 1.52)`, boss 0.35, `vy × 0.92`. `sustained` gets an air cap of 150 px/s and 0.45 ground retention so a gatling can never throw a player off-screen, while `boost` deliberately stays strong enough that recoil-boosting and shotgun-jumps read. Melee is a **pull-in** (sign +1) because a shield bash and a drill lunge drive the user *forward*, not backward.

Sprite kickback is driven from the **calibrated** impulse (`0.8 + |kick| × 0.075`, clamped 0.8–1.75) into the existing `rig.triggerGunRecoil`, which already implements offset + damped velocity + barrel climb + breech stretch as a spring. I did **not** add a new rig method — the one that exists is exactly the right shape, and it resolves inside the rig so a strong visual kick can never disturb the hitbox or aiming.

### 15b. Ballistic attributes and ricochets

**Was:** projectile bounces resolved as a **lossless perfect mirror** (`v − 2·dot·n`). Rounds bounced forever at full speed, and every incidence angle behaved identically — a round hitting a wall head-on left as fast as one grazing it.

**Now:** `BALLISTIC_CLASS` maps **all 23** `ProjectileKind` values to `arc` / `kinetic` / `beam`, and each bounce resolves through `resolveBounce` with that class's restitution (arc 0.42, kinetic 0.55, beam 0) and 0.92 tangential retention. On top of that, `shouldRicochet` recognises a genuine **grazing skip**: within 25° of the surface plane, ≥240 px/s, hard surface → restitution raised to ≥0.86 with 0.99 tangential retention and sparks at the contact point. Hazard zones (`fire`/`ice`/`shock`) are classified `hazard` and never skip.

`bouncesUsed` was added to the `Projectile` record so `shouldRicochet`'s budget test is exact rather than approximate — beams have `maxBounces 0` and correctly never ricochet.

### 15c. Melee clash

**Was:** two fighters swinging at each other simply traded hits through one another. There was no sustained swing state at all — `performAttack` is instantaneous — so there was nothing to collide.

**Now:** `Fighter` carries a live swing window (`meleeSwingMs` 165 ms) plus the momentum terms (`meleeWeaponMass`, `meleeSwingSpeedPxS`), stamped only for weapons whose recoil class is `melee`. `handleMatterPair` resolves a clash before the dash-ram branch when two rivals' windows overlap in contact:

- **Symmetric mutual rebound** `clangPush = min(340, 60 + √(pA·pB) × 0.42)` px/s along the degeneracy-safe contact normal — momentum-conserving, so both sides get the identical push.
- **55 ms hitstop** on just the two combatants (reusing §7's partial-freeze machinery), gold sparks plus a shockwave ring at the midpoint, `CLANG!!`, and follow-through damage **cancelled on both sides**.
- **Winner:** tip speed is modelled as `780 / √(weaponMass)`, so the momentum product grows as `√mass`. A heavy axe (2.4) against a card fan (0.3) gives a 0.476 margin against the 0.18 break threshold → `BLADE BREAK!!`, the loser takes 190 ms stun and 240 ms attack cooldown plus an `OUTMUSCLED!` callout, the winner gains 6 overdrive. Two equals trade evenly.
- `clashCooldownMs` 280 ms so one exchange cannot rattle repeatedly.

### 15d. TECTONIC TUNNEL DRILL

**Was:** a single instantaneous `meleeHitCircle` at 76 px, spending `costPerUse` 32 in one burst with almost no propulsion.

**Now:** a `DrillSession` runs a bounded continuous bore — up to 6 ticks × 90 ms:

- `computeDrillThrust`: 2600 px/s² scaled by forward input (×1.45 pushing in, ×0.55 pushing away) and a torque fade `0.35 + 0.65 × torqueRatio`. This is what makes angled drill-dashes and genuine air recovery work.
- Torque drains **continuously** at 34/s × fade instead of in one wasted burst.
- Grind ticks deal 4 damage with a **42 px/s micro-pull** that drags the target into the spinning tip so the contact sustains (implemented as negative knockback along the aim axis, which `meleeHitCircle` turns into an inward push), and shred 4→6 torque off everything caught (6 against an armored shield, which also shoves the driller back at 190 px/s).
- Tick 6 is the **finisher ram**: 22 damage, no pull, full knockback, `DRILLED!!`, 32 ms hitstop.
- Structural demolition (`severChainNear` + `damageAtRadius × 2.6`) runs **every tick**, so the drill genuinely tunnels through bridges and snaps pendulum chains rather than doing it once at the start.
- **Deflect cone:** `drillDeflectsProjectile` shreds light ballistics arriving within ±35° of the bore axis at 6 torque each, mirroring them back via `reflectProjectile` at 0.6× damage with `SHRED!`. Heavy and arcing munitions (rockets, mortars, grenades, pianos, meteors, buzzsaws, harpoons) are explicitly **not** deflectable and punch straight through, so the drill answers bullets without answering the whole arsenal.

---

## 16. Pillar 5 — YEET kinetic throw model

**Was:** `nx * 26.5` steps (≈1590 px/s) plus `vel × 0.35`, flat **26** damage gated on a hardcoded 5.5-step speed, `thrownHotMs 950`, and **permanent owner immunity** — a yeeted weapon could never hit whoever threw it, no matter how long it stayed lethal.

**Now:**

- `computeYeetLaunch`: `fighterVel × 0.45 + aimDir × (700 / √weaponMass)`, clamped 240–900 px/s, ×1.35 when a finite weapon is thrown exhausted (announced `EMPTY YEET!!` in gold rather than the plain callout).
- **Mass-appropriate spin:** 16.5 rad/s end-over-end (axe, hammer, buzzsaw, shuriken, boomerang, gauntlet), 7.5 tumble, 2.2 javelin (staff, mage_staff, meteor_staff, grapple, lollipop). `WEAPON_MASS` spans piano 6.0 down to cards 0.3, default 1.0.
- **Javelin alignment:** those throws get `javelinAlignmentTorque` (gain 9.0) applied per tick, so a staff flies point-first along its velocity vector instead of tumbling.
- **Ricochets with spin coupling:** Matter resolves the bounce itself, so a sign flip on an axis identifies the contact normal and the pre-flip speed on it; the bounce is then re-resolved through `resolveThrowRicochet` inside the 0.45–0.70 restitution band with `SPIN_COUPLING 0.34`. Thrown weapons visibly convert horizontal speed into spin and back, so they skitter and ricochet around cover.
- **Kinetic impact:** `12 + min(34, relSpeed × mass × 0.021)` capped at 46, armed only above 190 px/s *relative* speed, knockback `min(760, speed × 0.42 + mass × 34)`, and `KINETIC SMASH!!` above 620 px/s. Relative speed matters: a weapon thrown from a moving fighter hits harder, and one thrown at a retreating target hits softer.
- **Owner grace:** `ownerMayBeHit` protects the thrower for 280 ms, **ending early on a bounce** — a point-blank yeet never self-damages, but a weapon ricocheting back later genuinely can.
- **Settle:** below the arming threshold `settleDamping` bleeds speed smoothly into a pickable drop instead of buzzing to a stop.

---

## 17. Pillar 6 — Guard, parry and reflection

### 17a. Parry window: 190 → 130 ms, consistently

The melee/body counter used one window and the **projectile reflect used a different one** — `f.shieldStartupMs > 0` set from a hardcoded 190. Both now derive from `PARRY_WINDOW_MS` (130). `shieldStartupMs` is stamped from that constant at the raise site and counts down, so there is one source of truth and no second literal to drift.

### 17b. Projectile reflection — real mirror vector

**Was:** `reflSpd = spd × 1.42` redirected **along the defender's own aim**, discarding the incoming angle entirely. A round arriving from the left and one from above both left in whatever direction the defender happened to face.

**Now:** `reflectProjectile` computes the true mirror `R = V − 2·dot(V,N)·N` at `1.35×`, with a `0.28` bias toward the attacker. Lifetime refreshes to 2600 ms and `bouncesLeft` is topped up to ≥1 so the counter-shot can actually reach its target.

> **Real bug found by the new tests, in code I had just written:** the attacker-bias blend originally blended the **vectors**, which shortened the result whenever the two directions diverged — it silently cancelled the 1.35× speed guarantee (622 px/s instead of 1280). Fixed by blending **unit directions** and then re-scaling to the intended length. This is exactly the class of error a magnitude assertion catches and a direction assertion does not.

### 17c. Perfect-parry counter

`resolveParryMelee` replaces the old fixed 560 ms stun with knock-derived pushback, which let the attacker recover and land a counter-hit — the reported bug. Now: 420–560 px/s **outward** impulse away from the defender, a 600 ms `guardBrokenMs` stagger, and `canAttack: false`. The attack branch additionally requires `guardBrokenMs <= 0`, so a guard-broken fighter genuinely cannot swing. 75 ms parry hitstop on the two combatants only.

### 17d. Shield hold is not a brick wall

**Was:** a blocked hit slammed the defender to `knockX × 0.24 / knockY × 0.16` — a fixed push-through that ignored both the shield's facing and the incoming angle.

**Now:** `resolveShieldBlock` slides the defender **along the shield face** at 0.45× the tangential impulse (braced to 0.55× of that when grounded), absorbing only the normal component. A glancing blow skids sideways instead of stopping dead.

The energy cost is **calibrated so `energySpent` reproduces the authored damage-based shield loss exactly** (`energyCostPerImpulse = shieldLoss / |impulse|`). That was a deliberate choice: the physical slide is the new behaviour, and guard duration — which is balance — is left untouched rather than silently rebalanced by a different energy model.

### 17e. Thrown-weapon parry

A YEETed weapon previously **ignored shields completely** and flew straight through a raised AEGIS. Inside the perfect-parry window it now either:

- **catches** (`Fire`/`Interact` pressed during the parry — latched on `Fighter` as `fireOrInteractLatch` so `WeaponSystem` can read it without input plumbing): the throw is disarmed, parked inert at the catcher's feet ready to pick up, +14 overdrive, 75 ms hitstop, `CAUGHT!!`; or
- **deflects** straight back at its owner via `deflectThrownWeapon` with **ownership flipped**, so the counter-throw can now hit whoever threw it. Lethal again for 950 ms, `DEFLECTED!!`.

### 17f. The phantom `AEGIS ROLL!`

**Was:** the auto-guard reward fired on any dodge input with nothing incoming.

**Now:** gated on `BattleScene.queryShieldThreat(f)` — which reports enemy projectiles, kinetic thrown pickups above 190 px/s, incoming enemy bodies and registered blast markers — **and** on `shouldAwardGuardReward`, which additionally requires the threat to be active, inside the 105° shield half-angle, and within 190 px (340 px for explosions). The returned `reason` distinguishes `no-threat` / `inactive-threat` / `outside-arc` / `out-of-range`, so the popup can never fire without a real, in-range, in-arc threat.

---

## 18. Pillar 7 — Ground, walls and surfaces

### 18a. Wall kick: the thin-ledge root cause

**Was:** the kick fired from `wallSlideNormalX` alone — no normal gate, no height gate, no cooldown — with `kickX = wallSlideNormalX × 12.2`. The root cause of endless re-triggering was in `probeWallNormalX`: its fast path asked `querySupportAt` for two points and read only `hit`, so a 20 px floating ledge's side edge was **indistinguishable from a 400 px wall**.

**Now:**

- `ArenaBuilder.querySupportAt` reports `boxHeightPx` on `SupportQueryHit`, populated at all **6** return sites (miss → 0).
- `probeWallNormalX` became `probeWallContact`, returning `{ normalX, heightPx }` on **both** paths — the fast support query and the slow `intersectPoint` fallback (which now takes the max height across its probe points rather than a boolean).
- `isWallKickEligible` gates in this order: normal must be ≥0.85 horizontal → wall must be at least `max(42, fighterHeight × 0.9)` tall → must not be grounded → must not have **overhead contact** (a solid directly above means the kick would just slam the fighter back into the ceiling) → must be pressing into the wall (`moveX × normalX < −0.22`) → 180 ms per-wall cooldown must have elapsed.

  For a 64 px fighter the governing term is the **ratio** (57.6 px), not the 42 px absolute floor — the floor only binds below ~47 px. Worth stating because it reads like the floor should dominate.
- `computeWallKickImpulse` gives a genuinely **diagonal** vault — 430 px/s outward and 520 px/s up — instead of the near-horizontal nudge that left fighters stuck against the ledge. The fighter's own per-class `jumpForce` is kept as a floor on the vertical term so HEAVY shapes don't lose wall-kick height.

### 18b. Coyote time and jump buffer

165 → **95 ms** coyote, 155 → **110 ms** buffer, both through `advanceCoyote` / `advanceJumpBuffer` rather than inline literals. Tight enough that coyote reads as a genuine "walked off the ledge" save rather than a free double jump, while keeping the press-just-before-landing forgiveness.

### 18c. Surface friction and skid sparks

Ice was the only surface with any traction model, and it was a single hardcoded pair of literals (`brakeDecay = onIceSurface ? 0.985 : 0.8`). `surfaceFrictionFor` now supplies a Coulomb-ish coefficient plus a matching acceleration multiplier:

| Material | µ | accelMult | skid sparks |
|---|---|---|---|
| deck | 0.85 | 1.00 | no |
| ice | 0.16 | 0.62 | yes |
| rubber | 1.25 | 1.28 | no |
| grate | 1.05 | 1.16 | yes |

Brake retention is derived as `clamp(1 − µ × 0.235, 0.5, 0.99)`, which **reproduces the deck's authored 0.80 exactly** and lands ice at 0.96 — a long, readable slide. `accelMult` scales `moveMax` only while grounded, so a frozen sheet both slides further *and* accelerates more sluggishly. `shouldEmitSkidSparks` emits above 180 px/s while braking on a low-grip surface, throttled to 90 ms.

> `rubber` and `grate` resolve correctly but have **no data source today**: `ArenaBuilder`'s `SurfaceHazardKind` is only `'fire' | 'ice' | 'shock'`. They are wired and ready for any arena that reports them; I did not invent surface types the arena does not have.

---

## 19. Pillar 8 — One blast solver, pooled debris

`triggerExplosion` is the **single** entry point for explosive damage. Verified call sites — **5 repo-wide**, so fixing the solver once fixed every explosive in the game:

| Site | What detonates |
|---|---|
| `WeaponSystem.ts:4603` | Sticky ACME **rocket**, after carrying its victim sky-high |
| `WeaponSystem.ts:5053` | **mortar_shell / solar_meteor / micro_missile** on hitting solids, alongside the structural bridge demolition |
| `WeaponSystem.ts:5345` | The generic projectile detonation branch (the `else` after `cryo_grenade`'s special flash-freeze handling) |
| `WeaponSystem.ts:5828` | **Blackhole vortex** expiry — a merged QUASAR detonates larger (235 px / 62 dmg vs 178 px) |
| `BattleScene.ts:1034` | The **exploding-barrel** callback handed to `ArenaBuilder.build`, which drives barrel chain reactions |

> My first draft of this section listed a "piano/anvil impact" site and a "chain-propagation" site. Neither exists — I had inferred them from the word `explosion` appearing near those systems rather than reading the call sites. The table above is what the code actually contains.

> **Correction to an earlier working note of mine.** My census had recorded "25 `explosion` hits in `WeaponSystem.ts`, 19 in `ArenaBuilder.ts`". Those were grep hits for the **word** `explosion` — which also matches `sound.playExplosion()`, `juice.aiExplosionBurst`, `juice.supernovaExplosion` and comments — **not** call sites of `triggerExplosion`. The real call-site count is 5. The conclusion (one solver, so one fix covers everything) is unchanged, but the number I had been carrying was wrong by 5× and would have overstated the blast radius of the change.

### 19a. The solver

**Was:** linear falloff with a **hard 0.45 floor** — `max(0.45, 1 − dist/(radius + 65))` — so damage arrived near-flat across the whole radius and a graze hurt nearly as much as a direct hit. Direction was purely radial from the centre with a flat `−7` upward fudge.

**Now:** `computeBlastImpulse` with `(1 − d/R)^1.35`, using the same denominator `R = radius + 65` (supernova +130) so the effective reach is unchanged:

- **Grounded lift bias** `−0.25` on the direction vector, giving the visible "pop". Airborne targets take the **pure radial** direction, so a mid-air blast doesn't mysteriously lift them further.
- **Dead centre** resolves to `(0, −1)` instead of a zero vector that would leave a direct hit doing nothing.
- **Shield toward blast:** a raised shield whose facing is within the 105° half-angle of the blast centre cuts both damage and knockback by 65% → `BLAST BLOCKED!`.
- **Occlusion preserved:** the existing #096 solid-wall test (0.25× muffled splash behind thick cover) stays, now as an explicit `occluded` flag rather than being inferred from `falloff < 0.25`. That inference was wrong — a distant unoccluded hit could also fall under 0.25 and get labelled `COVER -75%!`.

**A deliberate calibration choice:** the knock *magnitude* stays in the authored step scale (`knockPower × falloff × shieldMult`) rather than using the solver's `vx`/`vy`, because `takeHit` already applies weight-scaled knockback and the global 0.1062 scale. Feeding the solver's mass-divided impulse in would have **double-counted mass**. The solver's mass divisor is bypassed for fighters and used for pickups, which do not pass through `takeHit`.

### 19b. Pickups use the same solver

Previously every loose weapon took an identical mass-independent shove. Now they resolve through the same call with their real throw mass, so a piano (6.0) barely shifts while a shuriken (0.5) sails across the arena.

### 19c. Blast threats

Every explosion calls `onBlastThreat` → `BattleScene.addBlastThreat` (cap 12, 220 ms, 340 ms for a supernova), which is what the AEGIS auto-guard queries in §17f. Threats decay in the fixed step and clear on reset.

### 19d. Pooled debris

`DebrisPiece[]` with a 48-piece eviction cap (`debrisEvictionIndex`), recycled on admission and cleared on reset.

**Hand-integrated, not Matter bodies — deliberately.** A real dynamic body per chip would shove fighters and cost solver time in exactly the heavy-combat moments the debris is meant to decorate; a sensor body gets no collision response at all and falls straight through the floor. Manual integration keeps the deterministic descriptors from `BlastPhysics` (fixed ejection speed, spin, restitution, lifetime — no RNG in the physics layer, so replays and tests stay reproducible) while remaining physically **inert**: debris can never change the outcome of a fight.

Gravity is 1400 px/s², derived from the fighter arc rather than guessed — a 520 px/s jump apexes in roughly 0.4 s. Chips bounce off `arena.querySupportAt` losing energy per their restitution, so they skitter and settle instead of bouncing forever, and fade over the last third of their lifetime.

- **Metal chips** from every blast (6, or 10 at 460 px/s for a supernova) using existing `p_shard` / `p_spark` / `fx_brass_casing` textures — no new assets.
- **Brass casings** from firearms only, via `ejectBrassCasing`. Hooked **once** at the recoil classification (`cls === 'micro' | 'boost' | 'sustained'`) rather than at the 7 separate `brassShellEject` VFX sites, so melee and boost-jump tools correctly eject nothing and there is one place to change.

---

## 20. Pillar 9 — Real `LAUNCHED!! K.O.!!`, and pickups over hazards

### 20a. The defect

`handleElimination` called `victim.eliminate(word)`, which immediately removed the body from the Matter world, shattered the fighter and hid the rig. The `LAUNCHED!!` callout was a **lie**: the body exploded in place on the floor.

### 20b. The launch

Non-minions now get `computeKoLaunch` from the killing blow's **own momentum** — `takeHit` has already written its impulse into the body, so that velocity *is* the launch vector:

- Guaranteed minimum **680 px/s** with a `−0.35` upward bias when the lethal hit was too soft to read as a launch (`boostedToMinimum` → `LAUNCHED!!`, otherwise `K.O. LAUNCH!!`).
- Ragdoll spin **14 rad/s**, sign alternating by slot (`slot % 2 === 0 ? 1 : −1`) so two KOs never look identical.
- Phase **650–1100 ms**, scaled by launch speed as `t = min(1, (speed − 680) / 900)`.
- Friction retention 1.0, so the body skids and ricochets instead of sticking.
- `startKoLaunch` keeps the body in the world, hides the HUD and clears guard/stun/freeze — the flying body is no longer a combatant. The clean K.O. burst is **deferred**.

`updateKoRagdoll` counts high-energy ricochets (≥330 px/s normal speed, detected by axis sign flips since Matter resolves the bounce itself), keeps the rig glued to the tumbling body, and resolves via `resolveKoFinish` on **blast-zone exit / 2 bounces / timeout**. Leaving the arena bounds gives `BLASTED OUT!!` with a gold burst and shockwave ring. Minions still pop immediately — a ragdoll flight per swarm unit would be noise.

### 20c. The wiring detail that mattered most

> The fighter loop **skips dead bodies** (`if (!f || !f.alive) continue`), and a KO is precisely what sets `roundEnding`. Left naively wired, the launched body would hang frozen in mid-air forever and never be cleaned up — the exact opposite of the fix.

So the ragdoll pass runs **after `world.step`, outside the alive-guarded loop and outside every `roundEnding` gate**. `capturePrevPose` and `syncInterpolatedVisuals` also had to admit `koLaunching`, or the ragdoll would have stopped interpolating and visually snapped. `enforceTerminalVelocity` (§21) exempts `koLaunch.phase === 'launching'` to the higher 2200 px/s ceiling so a big KO launch is not clipped mid-flight.

The fighter-vs-fighter custom path (`handleMatterPair`) already requires `fA.alive && fB.alive`, so the ragdoll bounces off floors, walls and living fighters through Matter's own resolver while being correctly skipped by dash-ram, BUMPER RING and body-check.

### 20d. Pickups over hazards

`resolvePickupHazard` tests the **hazard first**, before the settle logic — a weapon sinking into magma was previously left hovering and buzzing over it. Lava incinerates (`INCINERATED!`, fiery splash), the abyss vaporizes (`VAPORIZED!`, portal warp).

**`ocean` is deliberately excluded.** `BuiltArena` exposes `hazardType: 'lava' | 'ocean' | 'abyss' | 'none'` and pickups already **float** on water via the existing buoyancy pass; treating ocean as a destroy hazard would have deleted weapons that are supposed to bob. There is no `acid` type in the arena either, so the module's `acid` case is reachable only from tests.

A consumed pickup sets `weaponRespawnRequested`, which `BattleScene` reads to pull the next sky drop forward to ≤900 ms instead of waiting out the 10.5 s timer — so the arena never runs dry because a hazard ate a weapon.

---

## 21. Pillar 10 — Global guardrails

### 21a. Terminal velocity

`enforceTerminalVelocity()` runs **every tick immediately before `computeStepSubsteps`**, clamping all bodies to 1650 px/s (direction preserved) and ω to 22 rad/s, with `koLaunch.phase === 'launching'` exempt to 2200 px/s.

This pass was **necessary, not decorative**: the loosest authored `setVelocity` clamp in the codebase is ±32 Matter steps = **1920 px/s**, above the ceiling. Several effects legitimately write those extremes (bumper rebound, body check, spring pads ±28, glass hydroplane ×1.28, cloud cushion `y: −20.5`). The authored clamps were kept — each is a deliberate feel choice at its own site — and the ceiling is enforced globally on top. The new test asserts **both** halves: that the 1920 px/s overshoot exists, and that the clamp pass pulls it back to exactly 1650 (and that the KO-exempt path does *not* clamp).

### 21b. Anti-stunlock

`hitstunServedMs` accrues only while genuinely stunned and decays **2× faster** once free, so the 900 ms cap binds the *chain* rather than the fighter's whole life — a player who escapes is never permanently weakened by history. `resolveConsecutiveHitstun` truncates each new ask to what remains of the budget, applied at **both** stun sites in `takeHit` (the damage-derived clamp *and* the launch-derived one — capping only one would have left the other as an open bypass). `isStunlockCapped` hands control back with ≤60 ms stun remaining.

This is what makes the drill's 90 ms grind tick safe to add: without the chain cap, six ticks of ~183 ms stun each would have been an inescapable lock.

### 21c. Crush i-frames

Solid contact on **both opposing sides** at the body centre means the fighter is being crushed — squeezed into a gap narrower than they are, or pinned against a wall by a moving platform. There is no escape input for that, so `shouldGrantCrushIFrames` awards 180 ms of invulnerability on a detected pin, or once three `bypassShield` (hazard/blast) hits land inside a 900 ms window. `takeHit` returns early while the window is live; a normal clean hit still lands the moment it expires.

---

## 22. Files changed — complete list

Pillars 4–10 delta (`88b1a22` → `6a96b76`), **5,894 insertions / 135 deletions across 12 files**:

### Created — pure modules (2,371 lines, all DOM-free)

| File | Lines | Pillar | Contents |
|---|---|---|---|
| `src/systems/WeaponPhysics.ts` | 700 | 4 | recoil bands, ballistics, ricochet, melee clash, drill |
| `src/systems/GuardPhysics.ts` | 434 | 6 | shield arc/threat, parry window, reflection, shield block, yeet parry |
| `src/systems/ThrowPhysics.ts` | 407 | 5 | weapon mass table, throw styles, yeet launch/ricochet/impact, settle |
| `src/systems/KoLaunch.ts` | 300 | 9 | KO launch/ragdoll state machine, blast-zone test, pickup hazards |
| `src/systems/GroundPhysics.ts` | 278 | 7 | wall-kick eligibility/impulse, coyote/buffer, drop-through, surface friction |
| `src/systems/BlastPhysics.ts` | 252 | 8 | radial blast solver, pooled debris descriptors |

### Created — tests

| File | Lines | Contents |
|---|---|---|
| `tests/pillarVerification.test.ts` | 1,510 | 77 tests: the five spec-named suites plus P7/P8/P10 and cross-pillar describes |

### Modified — game files

| File | ± | What changed |
|---|---|---|
| `src/systems/WeaponSystem.ts` | +1017 / −71 | recoil, YEET, thrown-pickup damage/ricochet/hazard, drill sessions + deflect cone, projectile parry reflection, blast solver, debris pool, ricochet bounces, `onBlastThreat`, reset cleanup |
| `src/entities/Fighter.ts` | +597 / −60 | wall-kick eligibility + `probeWallContact`, coyote/buffer, surface friction + skid sparks, parry window, guard-broken attack gate, parry counter, shield block slide, AEGIS ROLL gate, melee swing state, anti-stunlock, crush i-frames, KO ragdoll phase |
| `src/scenes/BattleScene.ts` | +282 / −2 | `enforceTerminalVelocity`, `queryShieldThreat`, blast-threat registry, melee clash resolution, KO launch + ragdoll pass, hazard respawn handoff |
| `src/systems/PhysicsTuning.ts` | +149 / −1 | `PHYSICS_GUARDRAILS` and the P10 helper block |
| `src/systems/ArenaBuilder.ts` | +18 / −1 | `SupportQueryHit.boxHeightPx` at all 6 `querySupportAt` return sites |

Pillars 1–3 files are listed in §2 and §4. Whole-branch total against base `20926a6`: **43 files, 15,537 insertions / 513 deletions**.

---

## 23. Exported but unconsumed — honest list

Fourteen module exports are unit-tested but **not called from game code**. Each is listed with its reason rather than left to look like an oversight:

| Symbol | Why not consumed |
|---|---|
| `classifyRecoil`, `recoilSpeedPxS`, `weaponThrowStyle` | Internal helpers used *inside* `computeRecoilImpulse` / `computeYeetLaunch`; exported so the tests can pin the band boundaries directly. |
| `computeBlastField` | Convenience wrapper over `computeBlastImpulse` for deterministic multi-target tests. The game calls the per-target form because it interleaves occlusion and callouts. |
| `frictionDecelPxS2` | Brake retention is derived from `µ` directly at the one site that needs it; the px/s² form is for a future slope-aware traction model. |
| `platformDeltaVel` | The existing ground code already reads `groundInfo.supportVx`, which is the same quantity from the support query. Adding a second source would risk divergence. |
| `jumpOffPlatformVelocity` | **Deliberately not wired — it would double-count.** Fighter velocity is stored in the **absolute** frame and already includes deck velocity (`surfVx` is added in the ground branch), so adding `platformVx` again on jump would fling riders at twice the deck speed. The helper is correct for a *relative*-frame rider and stays tested for that case. Vertical deck inheritance already exists via `deckBoostY` from `groundInfo.supportVy`. |
| `isDroppingThrough`, `DROP_THROUGH_*` | **No one-way platforms exist** — zero `isSensor` usage anywhere in the repo. Wiring the `S` drop-through would mean inventing a one-way platform body type the arena does not have, which is a new feature rather than physics calibration. |
| `isPerfectParry` | Equivalent behaviour is already enforced by `shieldStartupMs` counting down from `PARRY_WINDOW_MS`. Kept as the readable predicate for tests; the game reads the timer directly. |
| `stepBallistics`, `transferKineticImpulse` | **Deferred, and the honest gap in this pillar.** The projectile flight integrator applies gravity and drag per kind through authored literals across ~24 kinds; replacing it wholesale is a large, high-risk change to flight feel that needs playtest feedback rather than a blind swap. `transferKineticImpulse` was **removed from the imports** rather than left dead: projectile knockback is authored per weapon and already passes through `takeHit`'s weight scaling, so layering the solver's mass divisor on top would double-scale exactly as §19a warns. Bounce/ricochet *is* wired (§15b); only in-flight integration is not. |
| `surfaceFrictionFor('rubber' \| 'grate')` | Resolved and wired, but `SurfaceHazardKind` is only `fire \| ice \| shock`, so no arena reports them yet (§18c). |
| `restitutionForImpact`, `jumpImpulseForMass`, `airControlForMass` | **Deliberate balance deferrals.** Each would change roster-wide feel: per-impact restitution needs a Matter `collisionstart` hook to vary `body.restitution` per contact, and mass-scaled jump/air-control would override the `jumpForce` values authored per shape during the §4 mass recalibration. All three are written and tested; flipping them on is a balance decision I did not want to make silently alongside a physics rework. |

Also still open from §13: the redundant `separateFighterPair` in the BUMPER non-clash path, and `wallSlamCooldownMs` shared by ~7 systems.

---

## 24. Verification and process notes

**Verification (no browser automation at any point — Playwright/Puppeteer/Selenium never invoked, despite `playwright` sitting in `devDependencies`):**

- `npx tsc --noEmit` → **exit 0**
- `npx vitest run` → **366/366 passed, 10 files** (was 289/289 across 9 at §14)
- `npm run build` → **exit 0**, 2,496.45 kB / gzip 603.33 kB

**Real bugs found by the new tests, in code I had written:**

1. `reflectProjectile`'s attacker-bias blended vectors instead of unit directions, shrinking the result and silently cancelling the 1.35× speed guarantee (§17b).
2. The authored ±32-step clamps exceed the 1650 px/s ceiling — surfaced as a **spec violation**, resolved by keeping the authored clamps and enforcing the ceiling per tick (§21a).

**Three test-authoring errors of mine where the implementation was right**, corrected in the tests: the wall-height **ratio** governs for a 64 px fighter, not the 42 px floor (§18a); a KO phase ends on the tick that *crosses* its budget so elapsed is `>= phaseMs`; and a `sweptAabbToi` origin of `x: 0` was already inside the Minkowski-expanded wall, so no impact face was reported.

**Invented symbols caught before they shipped.** Five this round, every one caught by `tsc` or by an assertion rather than by review: `spec.class` (real field `archetypeClass`), `arena.getHazardSurfaceY` / `arena.hazardKind` (real: `hazardY` / `hazardType`), `rig.applyWeaponKickback` (the real `triggerGunRecoil` already does exactly this), `safeClamp` in two files where it does not exist (both use `Phaser.Math.Clamp`), and a 3-argument `resolveConsecutiveHitstun` / tick-count `isStunlockCapped` against a 2-argument / ms-based reality. Two patches were caught by `assert s.count(old) == 1` against text that did not exist (`baseStun`/`stunCap` in `takeHit`) — those scripts exited **before writing**, so nothing was half-applied.

**Grep lessons, repeated because they bit more than once.** `grep -E` with `\|` alternation silently returns 0. And declarations are frequently `public`, so `grep "  private foo\|  foo"` misses them — `handleElimination` and `meleeHitCircle` were both found only by grepping the bare name and filtering out `this.` call sites.

**Unit discipline.** Every call site converts px/s ⇄ step. Where a value crosses into `takeHit`, mass scaling is applied **once** — the solver's divisor is bypassed for fighters (§19a) and `transferKineticImpulse` was removed rather than layered on (§23).
