import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

function multiKeyboardRelayPlugin(): Plugin {
  const clients = new Set<ServerResponse>();
  let linuxWatched = false;

  const broadcast = (payload: {
    deviceId: string;
    name?: string;
    code: string;
    down: boolean;
  }) => {
    const msg = `event: rawkey\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(msg);
      } catch {
        clients.delete(res);
      }
    }
  };

  const tryAutoWatchLinuxEvdev = () => {
    if (linuxWatched || process.platform !== 'linux') return;
    linuxWatched = true;
    const dir = '/dev/input/by-id';
    if (!fs.existsSync(dir)) return;
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith('-event-kbd'));
    } catch {
      return;
    }
    if (files.length < 2) return;

    const is64 = process.arch === 'x64' || process.arch === 'arm64';
    const packetSize = is64 ? 24 : 16;
    const typeOffset = is64 ? 16 : 8;
    const keyMap: Record<number, string> = {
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

    for (const file of files) {
      const full = path.join(dir, file);
      try {
        fs.accessSync(full, fs.constants.R_OK);
        const stream = fs.createReadStream(full);
        let carry = Buffer.alloc(0);
        stream.on('data', (chunk: Buffer | string) => {
          const bufChunk = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          const buf = Buffer.concat([carry, bufChunk]);
          let offset = 0;
          while (offset + packetSize <= buf.length) {
            const type = buf.readUInt16LE(offset + typeOffset);
            const code = buf.readUInt16LE(offset + typeOffset + 2);
            const val = buf.readInt32LE(offset + typeOffset + 4);
            offset += packetSize;
            if (type === 1 && (val === 0 || val === 1) && keyMap[code]) {
              broadcast({
                deviceId: `evdev:${file}`,
                name: file.replace(/-event-kbd$/, ''),
                code: keyMap[code],
                down: val === 1,
              });
            }
          }
          carry = buf.subarray(offset);
        });
        stream.on('error', () => {});
      } catch {
        // Not readable without input group; companion script can still push to /api/multikb/push
      }
    }
  };

  const attachMiddleware = (middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
  }) => {
    tryAutoWatchLinuxEvdev();
    middlewares.use((req, res, next) => {
      const url = req.url?.split('?')[0] || '';
      if (url.endsWith('/api/multikb/events') && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
        res.write(': connected\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.endsWith('/api/multikb/push') && req.method === 'POST') {
        let raw = '';
        req.on('data', (c) => {
          raw += c;
          if (raw.length > 4096) req.destroy();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            if (parsed?.deviceId && parsed?.code) {
              broadcast({
                deviceId: String(parsed.deviceId),
                name: parsed.name ? String(parsed.name) : undefined,
                code: String(parsed.code),
                down: Boolean(parsed.down),
              });
            }
          } catch {
            // ignore
          }
          res.writeHead(204);
          res.end();
        });
        return;
      }
      next();
    });
  };

  return {
    name: 'pf2-multikb-relay',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [multiKeyboardRelayPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    cors: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 2500,
  },
});
