# Physics Fight 2.0 — Balanced-Realistic 2D Physics Rework

Branch `arena/e067373c-physics-fight-2-0`, base `20926a6`.
Verification: `npx tsc --noEmit` → **exit 0** · `npx vitest run` → **289/289 passed (9 files)** · `npm run build` → **exit 0** (41 modules, 2,461.55 kB / gzip 591.28 kB).

No browser automation was used at any point. No headless browser tool (Playwright / Puppeteer / Selenium) was invoked, despite `playwright` being present in `devDependencies`.

---

## 0. Scope caveat — read this first

**Your specification was truncated.** It cut off mid-sentence inside pillar 4:

```
- **Directional Recoil Conservation
```

Pillars **1–3 arrived complete and are implemented in full**. Pillars **4–10 never arrived**. I asked twice and did not receive them.

I deliberately did **not** guess at pillars 4–10. Inventing seven pillars of physics/combat design and shipping them silently would be worse than shipping nothing — you would have no way to tell my inventions from your intent. Everything below is traceable to pillars 1–3 or to one of the four decisions you made explicitly.

**To finish the job, re-send pillars 4–10.** The groundwork is in place: both new modules (`RigidBodyCore.ts`, `CombatFeel.ts`) are pure, DOM-free and unit-tested, so most further pillars should be wiring plus tests rather than new infrastructure.

Two things I built that were *not* in pillars 1–3 are flagged as such in §12, because they fix defects you reported rather than implement spec.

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

- **Pillars 4–10** — never received. Blocking; see §0.
- **`wallSlamCooldownMs` still shared** by ~7 remaining systems (ball, rubble, prop, glass). Only BUMPER RING was split out, because that's what decision 3 covered. Splitting the rest is straightforward but is a balance change beyond the mandate.
- **One-way / drop-through platforms are not implemented** — there is zero `isSensor` usage anywhere in the repo. I did not invent the feature.
- **1.12 vs 1.04 gravity: now fixed.** `main.ts` hardcoded `y: 1.12` while `BattleScene` re-applied `gravityY` (1.04) on round start, so menus and battle ran under two different gravities. `main.ts` now reads `getPhysicsTuning().gravityY` — single source of truth. (`PhysicsTuning` has zero imports, so it's safe to pull into `main.ts`.)
- **Ragdoll** — absent, and not requested by pillars 1–3.
- **`roundPixels: false`** and no renderer DPR cap; custom ~95 FPS `setTimeout` scheduler instead of Phaser RAF. Performance items, out of scope here.
- `StageLayerDirector.update` (L240-330) is animated parallax and must **not** be pixel-rounded — noting it so a future perf pass doesn't break it.

---

## 14. Process notes

- **One real implementation bug was found by the new tests and fixed:** `computeCcdSubsteps` returned `1` for a zero-extent body (`minExtent <= 0` was merged with the `d <= 0` early-out), which would let a point-like body tunnel. Now `d <= 0 → 1` but `minExtent <= 0 → MAX_CCD_SUBSTEPS` (fail safe).
- **Two of my own earlier claims were wrong and are corrected above:** the mass rescale is *not* uniform (§4), and `knockbackGlobalScale = 0.108` was *not* optimal (§4). I also wrote a test asserting a uniform ratio and a test asserting `ShapeSpec.class`; both were my errors — the real field is `archetypeClass`, and the real ratios span 0.259–0.339. The implementation was right in both cases; the tests were wrong.
- Several spec premises were false and are corrected in-line: `slop` was never configured (§5), `BUMPER RING!!` is a character passive not a generic callout (§9), and hitstop was dead code (§3a).
- No symbol, path or engine API was assumed. `node -e "require('phaser')"` throws `window is not defined`, so the bundle was inspected by grep/sed only.
- `grep -E` with `\|` alternation silently returns wrong counts — an early census of mine reported `hitstop 0` and `tech 0` when the real numbers were 23 and 55. Always use `|` under `-E`.
