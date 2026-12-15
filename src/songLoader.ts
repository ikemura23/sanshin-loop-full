// =====================================================================
//  src/songs/*.ts を自動で読み込む（ファイルを追加するだけで曲が増える）
//  更新時刻をクエリに付けて import するので、サーバー起動中の編集も反映される。
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Song } from './types.ts';

export const SONGS_DIR = path.resolve('src/songs');

export function listSongFiles(): string[] {
  return fs
    .readdirSync(SONGS_DIR)
    .filter((f) => f.endsWith('.ts') && !f.startsWith('_') && f !== 'index.ts')
    .sort();
}

export async function loadSong(id: string): Promise<Song> {
  const file = path.join(SONGS_DIR, `${id}.ts`);
  if (!fs.existsSync(file)) {
    const ids = listSongFiles().map((f) => f.replace(/\.ts$/, ''));
    throw new Error(`曲 "${id}" が見つかりません。候補: ${ids.join(', ')}`);
  }
  const mtime = fs.statSync(file).mtimeMs;
  const mod = await import(`${pathToFileURL(file).href}?v=${mtime}`);
  const song = (mod.default ?? mod.song) as Song | undefined;
  if (!song || !song.tracks) throw new Error(`${id}.ts は Song を default export していません`);
  if (song.id !== id) {
    console.warn(`[warn] ${id}.ts の song.id が "${song.id}" です。ファイル名に合わせて "${id}" として扱います`);
    return { ...song, id };
  }
  return song;
}

export async function loadAllSongs(): Promise<{ songs: Song[]; errors: { id: string; message: string }[] }> {
  const songs: Song[] = [];
  const errors: { id: string; message: string }[] = [];
  for (const f of listSongFiles()) {
    const id = f.replace(/\.ts$/, '');
    try {
      songs.push(await loadSong(id));
    } catch (e) {
      errors.push({ id, message: (e as Error).message });
    }
  }
  return { songs, errors };
}
