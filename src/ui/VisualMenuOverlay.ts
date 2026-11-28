import type { SynthAudioEngine } from '../audio/SynthAudioEngine';
import type { FighterSlotConfig, SimulationWorld } from '../core/SimulationWorld';
import type { InputManager } from '../input/InputManager';
import { ARENA_REGISTRY, type ArenaSpec } from '../registries/ArenaRegistry';
import type { MaterialId } from '../registries/MaterialRegistry';
import { MODE_REGISTRY, type ModeId } from '../registries/ModeRegistry';
import { POSTFX_REGISTRY, type BiomeId } from '../registries/PostFXRegistry';
import { PLAYER_PALETTES, SHAPE_REGISTRY, type ShapeId } from '../registries/ShapeRegistry';
import type { RendererOrchestrator } from '../render/RendererOrchestrator';
import { ArenaForgeEditor } from './ArenaForgeEditor';
import { bootTitlePlayground } from './TitlePlayground';

export type ScreenState = 'TITLE' | 'SETUP' | 'PLAYING' | 'PAUSED' | 'FORGE' | 'SETTINGS';

export class VisualMenuOverlay {
  public screen: ScreenState = 'TITLE';
  public selectedMode: ModeId = 'versus_duel';
  public selectedArenaId = 'classic_timber';
  public slots: FighterSlotConfig[] = [
    { playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0, weaponId: 'p9_pistol' },
    { playerIndex: 1, shapeId: 'orb_sphere', isBot: true, teamId: 1, weaponId: 'p9_pistol' }
  ];
  public readonly forge = new ArenaForgeEditor();

  constructor(
    private overlayEl: HTMLElement,
    private world: SimulationWorld,
    private renderer: RendererOrchestrator,
    private input: InputManager,
    private audio: SynthAudioEngine
  ) {
    this.renderUI();
  }

  public setScreen(next: ScreenState): void {
    this.screen = next;
    this.renderer.showHud = next === 'PLAYING' || next === 'PAUSED';
    this.renderUI();
  }

  public launchMatch(customArena?: ArenaSpec): void {
    this.audio.unlock();
    const arena =
      customArena ?? ARENA_REGISTRY[this.selectedArenaId] ?? ARENA_REGISTRY.classic_timber;
    const modeDef = MODE_REGISTRY[this.selectedMode];

    let activeSlots = this.slots.slice(0, modeDef.maxPlayers);
    if (this.selectedMode === 'geo_gauntlet' || this.selectedMode === 'titan_takedown') {
      // Co-op or solo vs waves/bosses: keep P1 (and optional P2 if human)
      activeSlots = activeSlots.filter((s, idx) => idx === 0 || !s.isBot);
      activeSlots = activeSlots.map((s) => ({ ...s, teamId: 0 }));
    }

    this.world.startMatch(arena, this.selectedMode, activeSlots, modeDef.defaultRoundsToWin);
    this.setScreen('PLAYING');
  }

  public renderUI(): void {
    const root = this.overlayEl;
    root.innerHTML = '';

    if (this.screen === 'TITLE') {
      this.renderTitleOverlay(root);
    } else if (this.screen === 'SETUP') {
      this.renderSetupScreen(root);
    } else if (this.screen === 'PAUSED') {
      this.renderPauseModal(root);
    } else if (this.screen === 'SETTINGS') {
      this.renderSettingsModal(root);
    } else if (this.screen === 'FORGE') {
      this.renderForgeToolbar(root);
    } else if (this.screen === 'PLAYING') {
      this.renderInGameTopRightControls(root);
      if (this.world.modeState.winnerPlayerIndex !== null) {
        this.renderVictoryBanner(root);
      }
    }
  }

  private renderTitleOverlay(root: HTMLElement): void {
    const wrap = document.createElement('div');
    wrap.style.cssText =
      'position:absolute;inset:0;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:24px 32px;';

    // Top Floating Tactile Title Ribbon (doesn't block center playground!)
    const header = document.createElement('div');
    header.style.cssText =
      'pointer-events:auto;align-self:center;background:rgba(20,24,31,0.86);border:3px solid #14181F;box-shadow:0 8px 0 #14181F;border-radius:18px;padding:12px 28px;display:flex;align-items:center;gap:20px;color:#F8FAFC;';
    header.innerHTML = `
      <div>
        <div style="font-size:28px;font-weight:900;letter-spacing:-0.02em;color:#FFCB45;text-shadow:2px 2px 0 #14181F;">PHYSICS FIGHT <span style="color:#4AC6FF;">3.0</span></div>
        <div style="font-size:11px;font-weight:700;color:#94A3B8;letter-spacing:0.08em;">LIVE PLAYGROUND · MOVE WASD · DASH E · SHOOT R · SPECIAL Q</div>
      </div>
    `;

    // Bottom Dock Buttons
    const dock = document.createElement('div');
    dock.style.cssText =
      'pointer-events:auto;align-self:center;display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin-bottom:14px;';

    const makeBtn = (label: string, bg: string, fg: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = `cursor:pointer;padding:12px 24px;font-size:15px;font-weight:900;border-radius:12px;border:3px solid #14181F;background:${bg};color:${fg};box-shadow:0 5px 0 #14181F;transition:transform 0.08s;`;
      b.onclick = () => {
        this.audio.unlock();
        onClick();
      };
      return b;
    };

    dock.appendChild(makeBtn('PLAY ARENA', '#FFCB45', '#14181F', () => this.setScreen('SETUP')));
    dock.appendChild(
      makeBtn('QUICK DUEL', '#4AC6FF', '#14181F', () => {
        this.selectedMode = 'versus_duel';
        this.launchMatch();
      })
    );
    dock.appendChild(
      makeBtn('ARENA FORGE', '#6EE787', '#14181F', () => {
        this.selectedMode = 'arena_forge';
        this.world.startMatch(this.forge.spec, 'arena_forge', [
          { playerIndex: 0, shapeId: this.slots[0].shapeId, isBot: false, teamId: 0, weaponId: 'matter_staff' }
        ]);
        this.setScreen('FORGE');
      })
    );
    dock.appendChild(makeBtn('SETTINGS', '#E2E8F0', '#14181F', () => this.setScreen('SETTINGS')));

    wrap.appendChild(header);
    wrap.appendChild(dock);
    root.appendChild(wrap);
  }

  private renderSetupScreen(root: HTMLElement): void {
    const panel = document.createElement('div');
    panel.style.cssText =
      'position:absolute;inset:24px;background:rgba(15,23,42,0.94);border:3px solid #14181F;border-radius:18px;padding:20px 24px;color:#F8FAFC;display:flex;flex-direction:column;gap:14px;overflow-y:auto;pointer-events:auto;';

    // Header
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
    top.innerHTML = `<div style="font-size:22px;font-weight:900;color:#FFCB45;">MATCH SETUP</div>`;
    const backBtn = document.createElement('button');
    backBtn.textContent = '← TITLE';
    backBtn.style.cssText =
      'cursor:pointer;padding:8px 16px;font-weight:800;border-radius:8px;border:2px solid #14181F;background:#475569;color:#FFF;';
    backBtn.onclick = () => {
      bootTitlePlayground(this.world);
      this.setScreen('TITLE');
    };
    top.appendChild(backBtn);
    panel.appendChild(top);

    // 1. Mode Grid (6 Modes)
    const modeTitle = document.createElement('div');
    modeTitle.style.cssText = 'font-size:12px;font-weight:800;color:#94A3B8;letter-spacing:0.08em;';
    modeTitle.textContent = 'SELECT GAME MODE';
    panel.appendChild(modeTitle);

    const modeGrid = document.createElement('div');
    modeGrid.style.cssText = 'display:grid;grid-template-columns:repeat(6,1fr);gap:8px;';
    for (const m of Object.values(MODE_REGISTRY)) {
      const active = this.selectedMode === m.id;
      const card = document.createElement('button');
      card.style.cssText = `cursor:pointer;padding:10px 8px;border-radius:10px;border:2px solid ${active ? '#FFCB45' : '#334155'};background:${active ? '#1E293B' : '#0F172A'};color:#F8FAFC;text-align:left;`;
      card.innerHTML = `<div style="font-size:12px;font-weight:800;color:${active ? '#FFCB45' : '#E2E8F0'}">${m.displayName}</div><div style="font-size:10px;color:#94A3B8;margin-top:3px;">${m.minPlayers}-${m.maxPlayers} PLAYERS</div>`;
      card.onclick = () => {
        if (m.id === 'arena_forge') {
          this.selectedMode = 'arena_forge';
          this.world.startMatch(this.forge.spec, 'arena_forge', [
            { playerIndex: 0, shapeId: this.slots[0].shapeId, isBot: false, teamId: 0, weaponId: 'matter_staff' }
          ]);
          this.setScreen('FORGE');
          return;
        }
        this.selectedMode = m.id;
        this.renderUI();
      };
      modeGrid.appendChild(card);
    }
    panel.appendChild(modeGrid);

    // 2. Fighter Slots (P1..P4) + 12 Shapes Picker
    const slotRow = document.createElement('div');
    slotRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;';
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const pal = PLAYER_PALETTES[i % PLAYER_PALETTES.length];
      const box = document.createElement('div');
      box.style.cssText = `padding:8px 12px;border-radius:10px;border:2px solid ${pal.primary};background:#1E293B;display:flex;align-items:center;gap:8px;`;
      const shapeName = SHAPE_REGISTRY[s.shapeId]?.displayName ?? s.shapeId;
      box.innerHTML = `<span style="font-weight:900;color:${pal.primary}">P${i + 1}</span> <span style="font-size:12px;font-weight:700;">${shapeName}</span>`;

      if (i > 0) {
        const botToggle = document.createElement('button');
        botToggle.textContent = s.isBot ? 'BOT' : 'HUMAN';
        botToggle.style.cssText =
          'cursor:pointer;padding:3px 8px;border-radius:6px;border:none;background:#334155;color:#F8FAFC;font-size:10px;font-weight:800;';
        botToggle.onclick = () => {
          s.isBot = !s.isBot;
          this.renderUI();
        };
        box.appendChild(botToggle);
      }

      const cycleShape = document.createElement('button');
      cycleShape.textContent = 'CYCLE';
      cycleShape.style.cssText =
        'cursor:pointer;padding:3px 8px;border-radius:6px;border:none;background:#4AC6FF;color:#14181F;font-size:10px;font-weight:800;';
      cycleShape.onclick = () => {
        const keys = Object.keys(SHAPE_REGISTRY) as ShapeId[];
        const idx = keys.indexOf(s.shapeId);
        s.shapeId = keys[(idx + 1) % keys.length];
        this.renderUI();
      };
      box.appendChild(cycleShape);
      slotRow.appendChild(box);
    }

    if (this.slots.length < 4) {
      const addP = document.createElement('button');
      addP.textContent = '+ ADD FIGHTER';
      addP.style.cssText =
        'cursor:pointer;padding:8px 12px;border-radius:10px;border:2px dashed #475569;background:transparent;color:#94A3B8;font-size:11px;font-weight:800;';
      addP.onclick = () => {
        const nextIdx = this.slots.length;
        const keys = Object.keys(SHAPE_REGISTRY) as ShapeId[];
        this.slots.push({
          playerIndex: nextIdx,
          shapeId: keys[nextIdx % keys.length],
          isBot: true,
          teamId: nextIdx,
          weaponId: 'p9_pistol'
        });
        this.renderUI();
      };
      slotRow.appendChild(addP);
    }
    if (this.slots.length > 2) {
      const remP = document.createElement('button');
      remP.textContent = '- REMOVE';
      remP.style.cssText =
        'cursor:pointer;padding:8px 12px;border-radius:10px;border:2px solid #475569;background:#1E293B;color:#FCA5A5;font-size:11px;font-weight:800;';
      remP.onclick = () => {
        this.slots.pop();
        this.renderUI();
      };
      slotRow.appendChild(remP);
    }
    panel.appendChild(slotRow);

    // 12-Shape Quick Grid for P1
    const shapeTitle = document.createElement('div');
    shapeTitle.style.cssText = 'font-size:12px;font-weight:800;color:#94A3B8;letter-spacing:0.08em;';
    shapeTitle.textContent = 'P1 GEOMETRIC SHAPE (12 DISTINCT PHYSICS BODIES)';
    panel.appendChild(shapeTitle);

    const shapeGrid = document.createElement('div');
    shapeGrid.style.cssText = 'display:grid;grid-template-columns:repeat(6,1fr);gap:8px;';
    for (const sh of Object.values(SHAPE_REGISTRY)) {
      const active = this.slots[0].shapeId === sh.id;
      const card = document.createElement('button');
      card.style.cssText = `cursor:pointer;padding:8px;border-radius:10px;border:2px solid ${active ? '#FFCB45' : '#334155'};background:${active ? '#1E293B' : '#0F172A'};color:#F8FAFC;text-align:left;`;
      card.innerHTML = `<div style="font-size:11px;font-weight:800;color:${active ? '#FFCB45' : '#F8FAFC'}">${sh.displayName}</div><div style="font-size:10px;color:#38BDF8;">${sh.abilityId.replace(/_/g, ' ')}</div>`;
      card.onclick = () => {
        this.slots[0].shapeId = sh.id;
        this.renderUI();
      };
      shapeGrid.appendChild(card);
    }
    panel.appendChild(shapeGrid);

    // 3. 10-Arena Selector
    const arenaTitle = document.createElement('div');
    arenaTitle.style.cssText = 'font-size:12px;font-weight:800;color:#94A3B8;letter-spacing:0.08em;';
    arenaTitle.textContent = 'SELECT DESTRUCTIBLE ARENA (10 BUILT-IN)';
    panel.appendChild(arenaTitle);

    const arenaGrid = document.createElement('div');
    arenaGrid.style.cssText = 'display:grid;grid-template-columns:repeat(5,1fr);gap:8px;';
    for (const ar of Object.values(ARENA_REGISTRY)) {
      const active = this.selectedArenaId === ar.id;
      const card = document.createElement('button');
      card.style.cssText = `cursor:pointer;padding:8px;border-radius:10px;border:2px solid ${active ? '#6EE787' : '#334155'};background:${active ? '#1E293B' : '#0F172A'};color:#F8FAFC;text-align:left;`;
      card.innerHTML = `<div style="font-size:11px;font-weight:800;color:${active ? '#6EE787' : '#F8FAFC'}">${ar.displayName}</div><div style="font-size:10px;color:#94A3B8;">${ar.biomeId.replace('_', ' ')}</div>`;
      card.onclick = () => {
        this.selectedArenaId = ar.id;
        this.renderUI();
      };
      arenaGrid.appendChild(card);
    }
    panel.appendChild(arenaGrid);

    // Launch CTA
    const launch = document.createElement('button');
    launch.textContent = 'START FIGHT!';
    launch.style.cssText =
      'cursor:pointer;align-self:center;padding:12px 42px;font-size:16px;font-weight:900;border-radius:12px;border:3px solid #14181F;background:#FFCB45;color:#14181F;box-shadow:0 5px 0 #14181F;';
    launch.onclick = () => this.launchMatch();
    panel.appendChild(launch);

    root.appendChild(panel);
  }

  private renderInGameTopRightControls(root: HTMLElement): void {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;top:14px;right:290px;display:flex;gap:8px;pointer-events:auto;';
    const pauseBtn = document.createElement('button');
    pauseBtn.textContent = 'PAUSE [ESC]';
    pauseBtn.style.cssText =
      'cursor:pointer;padding:6px 12px;font-size:11px;font-weight:800;border-radius:8px;border:2px solid #14181F;background:rgba(20,24,31,0.8);color:#F8FAFC;';
    pauseBtn.onclick = () => this.setScreen('PAUSED');
    bar.appendChild(pauseBtn);
    root.appendChild(bar);
  }

  private renderVictoryBanner(root: HTMLElement): void {
    const box = document.createElement('div');
    box.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:rgba(15,23,42,0.94);border:3px solid #FFCB45;border-radius:16px;padding:22px 34px;text-align:center;color:#F8FAFC;pointer-events:auto;box-shadow:0 10px 30px rgba(0,0,0,0.6);';
    const winPlayer = this.world.modeState.winnerPlayerIndex;
    box.innerHTML = `<div style="font-size:26px;font-weight:900;color:#FFCB45;">PLAYER ${Number(winPlayer) + 1} VICTORY!</div>`;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:12px;justify-content:center;margin-top:14px;';
    const rematch = document.createElement('button');
    rematch.textContent = 'REMATCH';
    rematch.style.cssText =
      'cursor:pointer;padding:10px 22px;font-weight:900;border-radius:10px;border:2px solid #14181F;background:#FFCB45;color:#14181F;';
    rematch.onclick = () => this.launchMatch();

    const setup = document.createElement('button');
    setup.textContent = 'CHANGE SETUP';
    setup.style.cssText =
      'cursor:pointer;padding:10px 22px;font-weight:900;border-radius:10px;border:2px solid #14181F;background:#4AC6FF;color:#14181F;';
    setup.onclick = () => this.setScreen('SETUP');

    row.appendChild(rematch);
    row.appendChild(setup);
    box.appendChild(row);
    root.appendChild(box);
  }

  private renderPauseModal(root: HTMLElement): void {
    const box = document.createElement('div');
    box.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:rgba(15,23,42,0.95);border:3px solid #4AC6FF;border-radius:16px;padding:24px 36px;display:flex;flex-direction:column;gap:10px;min-width:260px;pointer-events:auto;';
    box.innerHTML = `<div style="font-size:20px;font-weight:900;color:#F8FAFC;text-align:center;margin-bottom:6px;">PAUSED</div>`;

    const mk = (t: string, bg: string, fn: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.textContent = t;
      b.style.cssText = `cursor:pointer;padding:10px;font-weight:800;border-radius:8px;border:2px solid #14181F;background:${bg};color:#14181F;`;
      b.onclick = fn;
      return b;
    };

    box.appendChild(mk('RESUME', '#FFCB45', () => this.setScreen('PLAYING')));
    box.appendChild(mk('RESTART MATCH', '#4AC6FF', () => this.launchMatch()));
    box.appendChild(mk('SETTINGS', '#E2E8F0', () => this.setScreen('SETTINGS')));
    box.appendChild(
      mk('RETURN TO TITLE', '#FF7B8E', () => {
        bootTitlePlayground(this.world);
        this.setScreen('TITLE');
      })
    );
    root.appendChild(box);
  }

  private renderSettingsModal(root: HTMLElement): void {
    const box = document.createElement('div');
    box.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:rgba(15,23,42,0.96);border:3px solid #FFCB45;border-radius:16px;padding:24px 32px;color:#F8FAFC;display:flex;flex-direction:column;gap:12px;min-width:340px;pointer-events:auto;';
    box.innerHTML = `<div style="font-size:20px;font-weight:900;color:#FFCB45;">SETTINGS</div>`;

    const addToggle = (label: string, val: boolean, onChange: (v: boolean) => void): void => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;cursor:pointer;';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = val;
      chk.onchange = () => onChange(chk.checked);
      row.appendChild(document.createTextNode(label));
      row.appendChild(chk);
      box.appendChild(row);
    };

    addToggle('Mute Procedural Audio', this.audio.muted, (v) => this.audio.setMuted(v));
    addToggle('P1 Mouse Aim (KBM)', this.input.useMouseForP1, (v) => {
      this.input.useMouseForP1 = v;
    });
    addToggle('Low-Spec WebGL2 Bypass', this.renderer.postFX.lowSpecBypass, (v) => {
      this.renderer.postFX.lowSpecBypass = v;
    });
    addToggle('Reduce Flashes & Shake', this.renderer.postFX.reduceFlashes, (v) => {
      this.renderer.postFX.reduceFlashes = v;
    });

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'DONE';
    closeBtn.style.cssText =
      'cursor:pointer;margin-top:8px;padding:10px;font-weight:900;border-radius:8px;border:2px solid #14181F;background:#FFCB45;color:#14181F;';
    closeBtn.onclick = () => this.setScreen('TITLE');
    box.appendChild(closeBtn);
    root.appendChild(box);
  }

  private renderForgeToolbar(root: HTMLElement): void {
    const bar = document.createElement('div');
    bar.style.cssText =
      'position:absolute;top:12px;left:16px;right:16px;background:rgba(15,23,42,0.92);border:2px solid #6EE787;border-radius:12px;padding:10px 14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:#F8FAFC;pointer-events:auto;';

    const mats: MaterialId[] = [
      'pine_wood',
      'granite_stone',
      'steel_girder',
      'tempered_glass',
      'nitro_barrel',
      'rubber_bumper',
      'glacial_ice'
    ];
    for (const m of mats) {
      const active = this.forge.activeMaterial === m;
      const b = document.createElement('button');
      b.textContent = m.replace('_', ' ');
      b.style.cssText = `cursor:pointer;padding:5px 10px;border-radius:6px;border:2px solid ${active ? '#FFCB45' : '#334155'};background:${active ? '#1E293B' : '#0F172A'};color:#F8FAFC;font-size:11px;font-weight:700;`;
      b.onclick = () => {
        this.forge.activeMaterial = m;
        this.renderUI();
      };
      bar.appendChild(b);
    }

    const staticBtn = document.createElement('button');
    staticBtn.textContent = this.forge.isStatic ? 'STATIC' : 'DYNAMIC';
    staticBtn.style.cssText =
      'cursor:pointer;padding:5px 10px;border-radius:6px;border:none;background:#4AC6FF;color:#14181F;font-size:11px;font-weight:800;';
    staticBtn.onclick = () => {
      this.forge.isStatic = !this.forge.isStatic;
      this.renderUI();
    };
    bar.appendChild(staticBtn);

    const biomeBtn = document.createElement('button');
    biomeBtn.textContent = `BIOME: ${this.forge.spec.biomeId.split('_')[0].toUpperCase()}`;
    biomeBtn.style.cssText =
      'cursor:pointer;padding:5px 10px;border-radius:6px;border:none;background:#A78BFA;color:#14181F;font-size:11px;font-weight:800;';
    biomeBtn.onclick = () => {
      const keys = Object.keys(POSTFX_REGISTRY) as BiomeId[];
      const idx = keys.indexOf(this.forge.spec.biomeId);
      this.forge.setBiome(keys[(idx + 1) % keys.length]);
      this.world.startMatch(this.forge.spec, 'arena_forge', [
        { playerIndex: 0, shapeId: this.slots[0].shapeId, isBot: false, teamId: 0, weaponId: 'matter_staff' }
      ]);
      this.renderUI();
    };
    bar.appendChild(biomeBtn);

    const exportBtn = document.createElement('button');
    exportBtn.textContent = 'EXPORT JSON';
    exportBtn.style.cssText =
      'cursor:pointer;padding:5px 10px;border-radius:6px;border:none;background:#334155;color:#F8FAFC;font-size:11px;font-weight:800;';
    exportBtn.onclick = () => {
      const json = this.forge.exportJSON();
      void navigator.clipboard?.writeText(json);
      window.prompt('Copy Arena JSON:', json);
    };
    bar.appendChild(exportBtn);

    const testBtn = document.createElement('button');
    testBtn.textContent = 'TEST PLAY →';
    testBtn.style.cssText =
      'cursor:pointer;margin-left:auto;padding:6px 14px;border-radius:8px;border:2px solid #14181F;background:#FFCB45;color:#14181F;font-size:12px;font-weight:900;';
    testBtn.onclick = () => {
      this.selectedMode = 'versus_duel';
      this.launchMatch(this.forge.spec);
    };
    bar.appendChild(testBtn);

    const exitBtn = document.createElement('button');
    exitBtn.textContent = 'TITLE';
    exitBtn.style.cssText =
      'cursor:pointer;padding:6px 10px;border-radius:8px;border:none;background:#475569;color:#FFF;font-size:11px;font-weight:800;';
    exitBtn.onclick = () => {
      bootTitlePlayground(this.world);
      this.setScreen('TITLE');
    };
    bar.appendChild(exitBtn);

    const hint = document.createElement('div');
    hint.style.cssText = 'width:100%;font-size:11px;color:#94A3B8;';
    hint.textContent = 'Left-click canvas to place block · Right-click to erase nearest block.';
    bar.appendChild(hint);

    root.appendChild(bar);
  }
}
