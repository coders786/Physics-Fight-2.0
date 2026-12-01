/**
 * Multi-Keyboard Raw Hardware Multiplexer (`KB1`..`KB4` Independent WASD Streams).
 *
 * Why this exists:
 * Operating systems merge multiple USB/Bluetooth keyboards into one core DOM KeyboardEvent stream,
 * so standard `window.addEventListener('keydown')` cannot tell `KeyW` on Keyboard 1 apart from
 * `KeyW` on Keyboard 2.
 *
 * This service consumes per-device raw keyboard events `(deviceId, code, down)` from:
 *   1. Same-origin SSE stream `./api/multikb/events` (hosted by Vite + fed by `npm run multikb`
 *      using Windows RawInput `WM_INPUT` `hDevice` or Linux `/dev/input/by-id/*-event-kbd` evdev),
 *   2. Optional WebHID Raw-HID interfaces (`navigator.hid`, e.g. QMK/VIA `0xFF60` devices),
 *   3. Direct programmatic/bridge injection (`window.__pf2MultiKB.injectRawKey(...)`).
 *
 * As distinct physical keyboards press gameplay keys (WASD / Space / F / G / E / Q / C / Shift),
 * each `deviceId` is dynamically bound to Player Slot 0 (`KB1`), Slot 1 (`KB2`), Slot 2 (`KB3`),
 * or Slot 3 (`KB4`) — allowing 2+ players on separate physical keyboards to ALL use `WASD`
 * simultaneously without interfering with one another!
 */

export interface PhysicalKeyboardDevice {
  deviceId: string;
  name: string;
  assignedSlot: number; // 0..3
  pressedCodes: Set<string>;
  lastActiveAt: number;
}

const GAMEPLAY_BINDING_CODES = new Set<string>([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'KeyF',
  'KeyG',
  'KeyE',
  'KeyQ',
  'KeyC',
  'KeyJ',
  'KeyK',
  'KeyL',
  'ShiftLeft',
]);

class MultiKeyboardManager {
  private devices = new Map<string, PhysicalKeyboardDevice>();
  private slotToDevice = new Map<number, PhysicalKeyboardDevice>();
  private sseConnected = false;
  private initialized = false;

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    // Expose programmatic & diagnostic hook for local bridges and automated tests
    (window as unknown as { __pf2MultiKB?: unknown }).__pf2MultiKB = {
      injectRawKey: (
        deviceId: string,
        code: string,
        down: boolean,
        deviceName?: string
      ) => this.handleRawEvent(deviceId, code, down, deviceName),
      getConnectedDevices: () => this.getDevicesSummary(),
      resetAssignments: () => this.resetAssignments(),
      pairWebHidKeyboard: () => this.requestWebHidPair(),
    };

    // Connect to same-origin relative SSE relay if hosted by dev/companion server
    if (
      typeof EventSource !== 'undefined' &&
      !/jsdom/i.test(navigator.userAgent || '')
    ) {
      try {
        const es = new EventSource('./api/multikb/events');
        es.addEventListener('open', () => {
          this.sseConnected = true;
        });
        es.addEventListener('rawkey', (ev: MessageEvent) => {
          try {
            const payload = JSON.parse(ev.data) as {
              deviceId?: string;
              name?: string;
              code?: string;
              down?: boolean;
            };
            if (payload.deviceId && payload.code !== undefined) {
              this.handleRawEvent(
                payload.deviceId,
                payload.code,
                Boolean(payload.down),
                payload.name
              );
            }
          } catch {
            // ignore malformed frame
          }
        });
        es.addEventListener('error', () => {
          // Quietly close if running as static bundle without companion relay
          if (es.readyState === EventSource.CLOSED || !this.sseConnected) {
            es.close();
          }
        });
      } catch {
        // Static environment without SSE relay
      }
    }
  }

  public handleRawEvent(
    deviceId: string,
    code: string,
    down: boolean,
    deviceName?: string
  ): void {
    if (!deviceId || !code) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

    let dev = this.devices.get(deviceId);
    if (!dev) {
      // Only claim a player slot once the device presses a real gameplay key
      // (filters out ghost HID consumer volume knobs / mouse macro keyboards!)
      if (!down || !GAMEPLAY_BINDING_CODES.has(code)) return;
      const nextSlot = this.findNextFreeSlot();
      if (nextSlot === null) return;
      dev = {
        deviceId,
        name: deviceName || `Keyboard #${nextSlot + 1}`,
        assignedSlot: nextSlot,
        pressedCodes: new Set<string>(),
        lastActiveAt: now,
      };
      this.devices.set(deviceId, dev);
      this.slotToDevice.set(nextSlot, dev);
    }

    dev.lastActiveAt = now;
    if (down) {
      dev.pressedCodes.add(code);
    } else {
      dev.pressedCodes.delete(code);
    }
  }

  private findNextFreeSlot(): number | null {
    for (let s = 0; s < 4; s++) {
      if (!this.slotToDevice.has(s)) return s;
    }
    return null;
  }

  /**
   * True when >= 2 distinct physical keyboards have registered gameplay input
   * (or when Slot 1+ has an explicitly bound physical keyboard), enabling
   * independent Dual-WASD / Quad-WASD mode!
   */
  public hasMultipleKeyboards(): boolean {
    return this.slotToDevice.size >= 2;
  }

  public getDeviceCount(): number {
    return this.slotToDevice.size;
  }

  public getDeviceForSlot(slot: number): PhysicalKeyboardDevice | null {
    return this.slotToDevice.get(slot) ?? null;
  }

  public isCodeDownForSlot(slot: number, code: string): boolean {
    const dev = this.slotToDevice.get(slot);
    if (!dev) return false;
    return dev.pressedCodes.has(code);
  }

  public clearAllPressed(): void {
    for (const dev of this.devices.values()) {
      dev.pressedCodes.clear();
    }
  }

  public resetAssignments(): void {
    this.devices.clear();
    this.slotToDevice.clear();
  }

  /**
   * Swaps two physical keyboard slot assignments (e.g. KB1 <-> KB2) in one click.
   */
  public swapSlots(slotA: number, slotB: number): void {
    if (slotA === slotB) return;
    const devA = this.slotToDevice.get(slotA) ?? null;
    const devB = this.slotToDevice.get(slotB) ?? null;
    if (devA) {
      devA.assignedSlot = slotB;
      this.slotToDevice.set(slotB, devA);
    } else {
      this.slotToDevice.delete(slotB);
    }
    if (devB) {
      devB.assignedSlot = slotA;
      this.slotToDevice.set(slotA, devB);
    } else {
      this.slotToDevice.delete(slotA);
    }
  }

  public getDevicesSummary(): {
    slot: number;
    deviceId: string;
    name: string;
    activeKeys: string[];
  }[] {
    const out: {
      slot: number;
      deviceId: string;
      name: string;
      activeKeys: string[];
    }[] = [];
    for (let s = 0; s < 4; s++) {
      const dev = this.slotToDevice.get(s);
      if (dev) {
        out.push({
          slot: s,
          deviceId: dev.deviceId,
          name: dev.name,
          activeKeys: Array.from(dev.pressedCodes),
        });
      }
    }
    return out;
  }

  /**
   * Optional WebHID pairing for QMK/VIA Raw-HID (`0xFF60`) or auxiliary HID keypads.
   */
  public async requestWebHidPair(): Promise<boolean> {
    const nav = navigator as unknown as {
      hid?: {
        requestDevice: (opts: { filters: object[] }) => Promise<
          {
            productName?: string;
            vendorId?: number;
            productId?: number;
            opened?: boolean;
            open: () => Promise<void>;
            addEventListener: (
              ev: string,
              cb: (e: { data: DataView }) => void
            ) => void;
          }[]
        >;
      };
    };
    if (!nav?.hid) return false;
    try {
      const picked = await nav.hid.requestDevice({
        filters: [{ usagePage: 0xff60 }, { usagePage: 0x0c }],
      });
      if (!picked || picked.length === 0) return false;
      for (const d of picked) {
        if (!d.opened) await d.open();
        const id = `webhid:${d.vendorId ?? 0}:${d.productId ?? 0}:${d.productName ?? 'pad'}`;
        d.addEventListener('inputreport', (e) => {
          if (e.data.byteLength >= 2) {
            const keyIdx = e.data.getUint8(0);
            const isDown = e.data.getUint8(1) > 0;
            const map: Record<number, string> = {
              26: 'KeyW',
              4: 'KeyA',
              22: 'KeyS',
              7: 'KeyD',
              44: 'Space',
              9: 'KeyF',
              10: 'KeyG',
              8: 'KeyE',
              20: 'KeyQ',
              6: 'KeyC',
            };
            const code = map[keyIdx];
            if (code) this.handleRawEvent(id, code, isDown, d.productName || 'WebHID Keyboard');
          }
        });
      }
      return true;
    } catch {
      return false;
    }
  }
}

export const multiKeyboard = new MultiKeyboardManager();
