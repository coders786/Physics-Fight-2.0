#!/usr/bin/env node
/**
 * Physics Fight 2.0 — Cross-Platform Raw Multi-Keyboard Hardware Bridge
 *
 * Distinguishes keystrokes (`WASD`, `Space`, `F`, `G`, `E`, `Q`, `C`, `Shift`) from
 * 2 to 4 separate physical USB/Bluetooth keyboards on the SAME computer so every player
 * can use `WASD` on their own physical keyboard simultaneously!
 *
 * Supported OS Backends (zero npm packages, zero drivers, zero admin rights on Windows):
 *  - Windows: Win32 RawInput API (`RegisterRawInputDevices` with `RIDEV_INPUTSINK` + `WM_INPUT` `hDevice`)
 *  - Linux: `/dev/input/by-id/*-event-kbd` kernel `evdev` streams (`EV_KEY`)
 *
 * Usage:
 *   npm run multikb
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PF2_PORT || 5173);

function postRawKey(deviceId, name, code, down) {
  const body = JSON.stringify({ deviceId, name, code, down });
  const req = http.request(
    {
      hostname: '127.0.0.1',
      port: PORT,
      path: '/api/multikb/push',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    (res) => res.resume()
  );
  req.on('error', () => {});
  req.write(body);
  req.end();
}

// Linux evdev keycode -> DOM KeyboardEvent.code
const LINUX_KEY_MAP = {
  17: 'KeyW',
  30: 'KeyA',
  31: 'KeyS',
  32: 'KeyD',
  57: 'Space',
  33: 'KeyF',
  34: 'KeyG',
  18: 'KeyE',
  16: 'KeyQ',
  46: 'KeyC',
  36: 'KeyJ',
  37: 'KeyK',
  38: 'KeyL',
  42: 'ShiftLeft',
};

// Windows Virtual-Key -> DOM KeyboardEvent.code
const WIN_VK_MAP = {
  0x57: 'KeyW',
  0x41: 'KeyA',
  0x53: 'KeyS',
  0x44: 'KeyD',
  0x20: 'Space',
  0x46: 'KeyF',
  0x47: 'KeyG',
  0x45: 'KeyE',
  0x51: 'KeyQ',
  0x43: 'KeyC',
  0x4a: 'KeyJ',
  0x4b: 'KeyK',
  0x4c: 'KeyL',
  0x10: 'ShiftLeft',
  0xa0: 'ShiftLeft',
};

function startLinuxEvdev() {
  const dir = '/dev/input/by-id';
  if (!fs.existsSync(dir)) {
    console.log('[MultiKB] /dev/input/by-id not found on this Linux host.');
    return;
  }
  const entries = fs.readdirSync(dir).filter((f) => f.endsWith('-event-kbd'));
  if (entries.length === 0) {
    console.log('[MultiKB] No *-event-kbd devices found in /dev/input/by-id.');
    return;
  }
  const is64 = process.arch === 'x64' || process.arch === 'arm64';
  const packetSize = is64 ? 24 : 16;
  const typeOffset = is64 ? 16 : 8;

  console.log(`[MultiKB] Found ${entries.length} physical keyboard(s):`, entries);
  for (const file of entries) {
    const full = path.join(dir, file);
    try {
      const stream = fs.createReadStream(full);
      let carry = Buffer.alloc(0);
      stream.on('data', (chunk) => {
        const buf = Buffer.concat([carry, chunk]);
        let offset = 0;
        while (offset + packetSize <= buf.length) {
          const type = buf.readUInt16LE(offset + typeOffset);
          const code = buf.readUInt16LE(offset + typeOffset + 2);
          const value = buf.readInt32LE(offset + typeOffset + 4);
          offset += packetSize;
          if (type === 1 && (value === 0 || value === 1)) {
            const domCode = LINUX_KEY_MAP[code];
            if (domCode) {
              postRawKey(`evdev:${file}`, file.replace(/-event-kbd$/, ''), domCode, value === 1);
            }
          }
        }
        carry = buf.subarray(offset);
      });
      stream.on('error', (err) => {
        console.warn(`[MultiKB] Cannot read ${full} (${err.code}) — run with input group read access.`);
      });
    } catch (err) {
      console.warn(`[MultiKB] Failed opening ${full}:`, err.message);
    }
  }
}

function startWindowsRawInput() {
  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class RawKbSink : NativeWindow {
  [StructLayout(LayoutKind.Sequential)]
  public struct RAWINPUTDEVICE { public ushort usUsagePage; public ushort usUsage; public uint dwFlags; public IntPtr hwndTarget; }
  [StructLayout(LayoutKind.Sequential)]
  public struct RAWINPUTHEADER { public uint dwType; public uint dwSize; public IntPtr hDevice; public IntPtr wParam; }
  [StructLayout(LayoutKind.Sequential)]
  public struct RAWKEYBOARD { public ushort MakeCode; public ushort Flags; public ushort Reserved; public ushort VKey; public uint Message; public uint ExtraInformation; }
  [StructLayout(LayoutKind.Sequential)]
  public struct RAWINPUT { public RAWINPUTHEADER header; public RAWKEYBOARD keyboard; }

  [DllImport("User32.dll")]
  public static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] pRawInputDevices, uint uiNumDevices, uint cbSize);
  [DllImport("User32.dll")]
  public static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, IntPtr pData, ref uint pcbSize, uint cbSizeHeader);

  public RawKbSink() {
    CreateParams cp = new CreateParams();
    this.CreateHandle(cp);
    RAWINPUTDEVICE[] rid = new RAWINPUTDEVICE[1];
    rid[0].usUsagePage = 0x01;
    rid[0].usUsage = 0x06;
    rid[0].dwFlags = 0x00000100; // RIDEV_INPUTSINK (no admin needed!)
    rid[0].hwndTarget = this.Handle;
    RegisterRawInputDevices(rid, 1, (uint)Marshal.SizeOf(typeof(RAWINPUTDEVICE)));
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x00FF) {
      uint dwSize = 0;
      uint hdrSize = (uint)Marshal.SizeOf(typeof(RAWINPUTHEADER));
      GetRawInputData(m.LParam, 0x10000003, IntPtr.Zero, ref dwSize, hdrSize);
      if (dwSize > 0) {
        IntPtr buffer = Marshal.AllocHGlobal((int)dwSize);
        try {
          if (GetRawInputData(m.LParam, 0x10000003, buffer, ref dwSize, hdrSize) == dwSize) {
            RAWINPUT raw = (RAWINPUT)Marshal.PtrToStructure(buffer, typeof(RAWINPUT));
            if (raw.header.dwType == 1) {
              bool isUp = (raw.keyboard.Flags & 1) != 0;
              Console.WriteLine(raw.header.hDevice.ToInt64() + "," + raw.keyboard.VKey + "," + (isUp ? "0" : "1"));
              Console.Out.Flush();
            }
          }
        } finally { Marshal.FreeHGlobal(buffer); }
      }
    }
    base.WndProc(ref m);
  }
}
"@ -ReferencedAssemblies System.Windows.Forms
$sink = New-Object RawKbSink
[System.Windows.Forms.Application]::Run()
`;

  console.log('[MultiKB] Starting Windows RawInput WM_INPUT listener (zero-admin)...');
  const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript]);
  let rem = '';
  child.stdout.on('data', (chunk) => {
    const lines = (rem + chunk.toString('utf8')).split(/\\r?\\n/);
    rem = lines.pop() || '';
    for (const line of lines) {
      const [hDev, vkStr, downStr] = line.trim().split(',');
      const vk = Number(vkStr);
      const domCode = WIN_VK_MAP[vk];
      if (hDev && domCode) {
        postRawKey(`winraw:${hDev}`, `USB Keyboard (${hDev})`, domCode, downStr === '1');
      }
    }
  });
}

if (os.platform() === 'win32') {
  startWindowsRawInput();
} else {
  startLinuxEvdev();
}
