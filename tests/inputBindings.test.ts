import { describe, expect, it } from 'vitest';
import {
  assertNoMovementActionConflict,
  CONTROL_LEGENDS,
  findBindingConflicts,
  formatBinding,
  formatKeyLabel,
  MULTI_KB_SLOT_BINDINGS,
  P1_BINDINGS,
  P1_SOLO_ONLY_ACTIONS,
  P2_BINDINGS,
  resolveShield,
  resolveTurretSnap,
} from '../src/systems/InputBindings';

const S = 'KeyS';

describe('P1 input map has zero S-key collision', () => {
  it('binds S to the down movement axis', () => {
    expect(P1_BINDINGS.movement.moveDown).toContain(S);
  });

  it('binds S to no action slot whatsoever', () => {
    for (const [slot, codes] of Object.entries(P1_BINDINGS.actions)) {
      expect(codes, `S must not be bound to P1 action "${slot}"`).not.toContain(S);
    }
  });

  it('reports zero movement/action conflicts for the P1 map', () => {
    expect(findBindingConflicts(P1_BINDINGS)).toEqual([]);
  });

  it('reports zero conflicts for P2 and the multi-keyboard slots too', () => {
    expect(findBindingConflicts(P2_BINDINGS)).toEqual([]);
    expect(findBindingConflicts(MULTI_KB_SLOT_BINDINGS)).toEqual([]);
  });

  it('still reports zero conflicts once 1P-solo-only keys are folded in', () => {
    const merged = {
      label: 'P1 SOLO',
      movement: P1_BINDINGS.movement,
      actions: {
        jump: P1_BINDINGS.actions.jump,
        attack: [...P1_BINDINGS.actions.attack, ...P1_SOLO_ONLY_ACTIONS.attack],
        shield: [...P1_BINDINGS.actions.shield, ...P1_SOLO_ONLY_ACTIONS.shield],
        dash: [...P1_BINDINGS.actions.dash, ...P1_SOLO_ONLY_ACTIONS.dash],
        throw: [...P1_BINDINGS.actions.throw, ...P1_SOLO_ONLY_ACTIONS.throw],
        aimLock: P1_BINDINGS.actions.aimLock,
      },
    };
    expect(findBindingConflicts(merged)).toEqual([]);
  });

  it('does not throw for any shipped binding table', () => {
    expect(() => assertNoMovementActionConflict(P1_BINDINGS)).not.toThrow();
    expect(() => assertNoMovementActionConflict(P2_BINDINGS)).not.toThrow();
    expect(() => assertNoMovementActionConflict(MULTI_KB_SLOT_BINDINGS)).not.toThrow();
  });

  it('detects a conflict when one is reintroduced (verifier is not vacuous)', () => {
    const broken = {
      label: 'BROKEN',
      movement: { moveUp: ['KeyW'], moveDown: [S], moveLeft: ['KeyA'], moveRight: ['KeyD'] },
      // The legacy bug: S doubling as the shield key.
      actions: {
        jump: ['Space', 'KeyW'],
        attack: ['KeyF'],
        shield: ['KeyG', S],
        dash: ['KeyE'],
        throw: ['KeyQ'],
        aimLock: ['ShiftLeft'],
      },
    };
    const conflicts = findBindingConflicts(broken);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.keyCode).toBe(S);
    expect(conflicts[0]!.movementAxes).toContain('moveDown');
    expect(conflicts[0]!.actionSlots).toContain('shield');
    expect(() => assertNoMovementActionConflict(broken)).toThrow(/KeyS/);
  });
});

describe('resolveShield: S alone never raises the Aegis Shield', () => {
  const downOnly = {
    explicitShieldDown: false,
    rawMoveX: 0,
    rawMoveY: 1, // holding S on the ground
    aimClutch: false,
    attackHeld: false,
  };

  it('does not shield when only the down axis is held', () => {
    const r = resolveShield(downOnly);
    expect(r.shieldHeld).toBe(false);
    expect(r.explicitShield).toBe(false);
  });

  it('leaves the down axis free for aim-down / drop-through', () => {
    expect(resolveShield(downOnly).downAxisIsFree).toBe(true);
  });

  it('does not shield for a diagonal down input either', () => {
    expect(resolveShield({ ...downOnly, rawMoveX: 1 }).shieldHeld).toBe(false);
    expect(resolveShield({ ...downOnly, rawMoveX: -1 }).shieldHeld).toBe(false);
  });

  it('raises the shield on the dedicated G key', () => {
    const r = resolveShield({ ...downOnly, explicitShieldDown: true });
    expect(r.shieldHeld).toBe(true);
    expect(r.explicitShield).toBe(true);
  });

  it('raises the shield from the touch button or gamepad trigger', () => {
    expect(resolveShield({ ...downOnly, touchShieldDown: true }).shieldHeld).toBe(true);
    expect(resolveShield({ ...downOnly, padShieldDown: true }).shieldHeld).toBe(true);
  });

  it('can still shield while holding S, because G is what triggers it', () => {
    const r = resolveShield({ ...downOnly, explicitShieldDown: true });
    expect(r.shieldHeld).toBe(true);
    // Down-aim remains meaningful even while the dedicated key is held.
    expect(r.downAxisIsFree).toBe(true);
  });

  it('supports the legacy crouch guard only when explicitly opted in', () => {
    expect(resolveShield({ ...downOnly, allowStationaryDownGuard: true }).shieldHeld).toBe(
      true
    );
    // ...and the crouch guard then consumes the down axis.
    expect(
      resolveShield({ ...downOnly, allowStationaryDownGuard: true }).downAxisIsFree
    ).toBe(false);
  });

  it('does not crouch-guard while attacking, aim-locking or strafing', () => {
    const base = { explicitShieldDown: false, rawMoveY: 1, allowStationaryDownGuard: true };
    expect(resolveShield({ ...base, rawMoveX: 0, attackHeld: true }).shieldHeld).toBe(false);
    expect(resolveShield({ ...base, rawMoveX: 0, aimClutch: true }).shieldHeld).toBe(false);
    expect(resolveShield({ ...base, rawMoveX: 1 }).shieldHeld).toBe(false);
    expect(resolveShield({ ...base, rawMoveX: 0, rawMoveY: 0.4 }).shieldHeld).toBe(false);
  });
});

describe('resolveTurretSnap: S aims downward cleanly', () => {
  it('snaps the reticle down when the down axis is free', () => {
    expect(
      resolveTurretSnap({
        rawMoveX: 0,
        rawMoveY: 1,
        attackHeld: false,
        jumpHeld: false,
        usingAnalogAim: false,
        downAxisIsFree: true,
      })
    ).toBe(true);
  });

  it('snaps for all down diagonals', () => {
    for (const x of [-1, 1]) {
      expect(
        resolveTurretSnap({
          rawMoveX: x,
          rawMoveY: 1,
          attackHeld: false,
          jumpHeld: false,
          usingAnalogAim: false,
          downAxisIsFree: true,
        })
      ).toBe(true);
    }
  });

  it('snaps up only while attacking or holding jump', () => {
    const up = {
      rawMoveX: 0,
      rawMoveY: -1,
      jumpHeld: false,
      usingAnalogAim: false,
      downAxisIsFree: true,
    };
    expect(resolveTurretSnap({ ...up, attackHeld: false })).toBe(false);
    expect(resolveTurretSnap({ ...up, attackHeld: true })).toBe(true);
    expect(resolveTurretSnap({ ...up, attackHeld: false, jumpHeld: true })).toBe(true);
  });

  it('defers to analog aim and never snaps then', () => {
    expect(
      resolveTurretSnap({
        rawMoveX: 0,
        rawMoveY: 1,
        attackHeld: true,
        jumpHeld: true,
        usingAnalogAim: true,
        downAxisIsFree: true,
      })
    ).toBe(false);
  });

  it('does not snap down while the down axis is consumed by a crouch guard', () => {
    expect(
      resolveTurretSnap({
        rawMoveX: 0,
        rawMoveY: 1,
        attackHeld: false,
        jumpHeld: false,
        usingAnalogAim: false,
        downAxisIsFree: false,
      })
    ).toBe(false);
  });
});

describe('control legends match the real binding tables', () => {
  it('never documents S as a shield key', () => {
    const allLegends = Object.values(CONTROL_LEGENDS).join('\n');
    expect(allLegends).not.toMatch(/SHIELD[^•\n]*\bS\b/);
    expect(allLegends).not.toContain('G / S');
    expect(allLegends).not.toContain('Neutral S');
  });

  it('documents AEGIS SHIELD as G for P1', () => {
    expect(CONTROL_LEGENDS.p1Single).toContain('AEGIS SHIELD: G');
    expect(CONTROL_LEGENDS.menuHelp).toContain('AEGIS SHIELD     :   G');
  });

  it('states the corrected role of S explicitly in the menu help', () => {
    expect(CONTROL_LEGENDS.menuHelp).toContain('S = AIM DOWN / FAST-FALL  (NEVER SHIELD)');
  });

  it('keeps WASD documented as the movement/aim cluster', () => {
    expect(CONTROL_LEGENDS.p1Single).toContain('WASD MOVE & AIM');
    expect(CONTROL_LEGENDS.menuHelp).toContain('MOVE & 8-WAY AIM :   W  A  S  D');
  });

  it('renders every legend with real key glyphs, not placeholders', () => {
    for (const legend of Object.values(CONTROL_LEGENDS)) {
      expect(legend.length).toBeGreaterThan(10);
      expect(legend).not.toContain('undefined');
      expect(legend).not.toContain('KeyG');
    }
  });
});

describe('key label formatting', () => {
  it('formats physical key codes for humans', () => {
    expect(formatKeyLabel('KeyS')).toBe('S');
    expect(formatKeyLabel('Space')).toBe('SPACE');
    expect(formatKeyLabel('ShiftLeft')).toBe('L-SHIFT');
    expect(formatKeyLabel('ArrowDown')).toBe('DOWN');
    expect(formatKeyLabel('Numpad2')).toBe('NUM2');
    expect(formatKeyLabel('Slash')).toBe('/');
    expect(formatKeyLabel('Quote')).toBe("'");
  });

  it('joins a binding into a legend fragment and respects the cap', () => {
    expect(formatBinding(['KeyG'])).toBe('G');
    expect(formatBinding(['KeyE', 'KeyX'])).toBe('E / X');
    expect(formatBinding(['KeyE', 'KeyX', 'KeyL'], 2)).toBe('E / X');
    expect(formatBinding([])).toBe('');
  });
});
