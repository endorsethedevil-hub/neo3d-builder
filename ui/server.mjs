#!/usr/bin/env node
/**
 * charpipe Studio — Zero-build local Web UI server (loopback 127.0.0.1 only).
 *
 * Serves:
 *   - Interactive 5-stage workbench & Three.js 3D GLB/Animation Inspector (`ui/index.html`)
 *   - Offline Three.js + MeshoptDecoder + Basis/KTX2 transcoder directly from `node_modules/`
 *   - REST & SSE endpoints for `doctor`, workspace asset discovery, and live command streaming
 *
 * Usage:
 *   node ui/server.mjs [--port 4173] [--no-open]
 */
import {spawn} from 'node:child_process';
import {parseArgs} from 'node:util';
import {createStudioServer} from './studio-server.mjs';

const { values: opt } = parseArgs({
  options: {
    port: { type: 'string', default: '4173' },
    'no-open': { type: 'boolean', default: false },
  },
});

const PORT = Number(opt.port) || 4173;
const HOST = '127.0.0.1';
const {server} = createStudioServer();

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  charpipe Studio running at ${url}`);
  console.log('  Press Ctrl+C to stop.\n');
  if (!opt['no-open']) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const openArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
      spawn(opener, openArgs, { stdio: 'ignore', detached: true }).unref();
    } catch {
      // ignore if headless
    }
  }
});
