// =====================================================================
//  試聴用ローカルサーバー  npm run dev → http://localhost:5173
// =====================================================================
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { remixStems, renderSong, writeRenderResult, writeWav, type RenderResult } from './renderer.ts';
import { loadSampleBank } from './sampler.ts';
import { chindamiLabel, scaleLabel } from './sanshinMap.ts';
import { loadAllSongs, loadSong } from './songLoader.ts';
import { PART_LABELS, PART_NAMES, type PartName } from './types.ts';

const PORT = Number(process.env.PORT ?? 5173);
const UI_DIR = path.resolve('src/ui');
const OUT_DIR = path.resolve('output');

/** 直近のレンダリング結果（ミックス書き出し用） */
const lastRender = new Map<string, RenderResult>();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.json': 'application/json',
};

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function serveFile(res: http.ServerResponse, root: string, rel: string) {
  const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  if (!file.startsWith(root + path.sep) && file !== root) return sendJson(res, 403, { error: 'forbidden' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, 404, { error: 'not found' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'content-length': st.size,
      'cache-control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function toUrl(file: string, version: number) {
  return `/output/${path.relative(OUT_DIR, file).split(path.sep).join('/')}?v=${version}`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/songs') {
      const { songs, errors } = await loadAllSongs();
      const bank = loadSampleBank(44100);
      return sendJson(res, 200, {
        songs: songs.map((s) => ({
          id: s.id,
          title: s.title,
          description: s.description ?? '',
          style: s.style,
          bpm: s.bpm,
          bars: s.bars,
          chindami: chindamiLabel(s.chindami, s.tuningShift ?? 0),
          scale: scaleLabel(s.scale, s.key ?? 'C'),
        })),
        errors,
        samples: bank.status,
        parts: PART_NAMES.map((p) => ({ id: p, label: PART_LABELS[p] })),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/render') {
      const body = await readBody(req);
      const song = await loadSong(String(body.id));
      const bpm = body.bpm ? Number(body.bpm) : song.bpm;
      const result = renderSong(song, { bpm });
      const files = writeRenderResult(result, OUT_DIR, true);
      lastRender.set(song.id, result);
      const v = Date.now();
      const stems: Partial<Record<PartName, string>> = {};
      for (const [p, f] of Object.entries(files.stems)) stems[p as PartName] = toUrl(f!, v);
      console.log(`[render] ${song.id} BPM ${bpm} ${result.renderMs}ms (三線: ${result.sampleStatus.mode})`);
      return sendJson(res, 200, {
        id: song.id,
        title: song.title,
        bpm: result.bpm,
        defaultBpm: song.bpm,
        bars: song.bars,
        durationSec: result.durationSec,
        master: toUrl(files.master, v),
        stems,
        warnings: result.warnings,
        samples: result.sampleStatus,
        renderMs: result.renderMs,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/export') {
      const body = await readBody(req);
      const result = lastRender.get(String(body.id));
      if (!result) return sendJson(res, 400, { error: '先にレンダリングしてください' });
      const mixed = remixStems(result, body.tracks ?? {});
      const file = path.join(OUT_DIR, `${result.song.id}_mix.wav`);
      writeWav(file, mixed, result.sampleRate);
      console.log(`[export] ${file}`);
      return sendJson(res, 200, { url: toUrl(file, Date.now()), path: path.relative(process.cwd(), file) });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/output/')) {
      return serveFile(res, OUT_DIR, decodeURIComponent(url.pathname.slice('/output/'.length)));
    }
    if (req.method === 'GET') {
      return serveFile(res, UI_DIR, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    }
    sendJson(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🎵 sanshin-loop 試聴UI: http://localhost:${PORT}\n`);
});
