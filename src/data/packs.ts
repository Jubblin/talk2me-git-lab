import type { Store } from './store';
import { paletteColor, tilePalette } from '../lib/theme';

/**
 * Board packs: shareable, non-personal board templates (see ADR 0001,
 * option C). A pack is plain JSON so it can live in a git repo, be reviewed
 * in pull requests, and be served as a static file. It never holds anything
 * about a real person: no photos, no names, no usage.
 */

export const PACK_FORMAT = 1;
/** Upper bounds so a hostile or broken pack can't flood a low-end device. */
export const PACK_LIMITS = { boards: 50, tilesPerBoard: 120, text: 200, bytes: 256 * 1024 };

export interface PackTile {
  label: string;
  /** Spoken instead of the label when set. */
  speech?: string;
  /** A tile palette name, e.g. "Orange". White when left out. */
  colour?: string;
  /** ARASAAC pictogram id. Kept as an id only (licence risk R1). */
  arasaacId?: number;
  /** Key of another board in the same pack: the tile becomes a folder. */
  navigate?: string;
  /** https link; the tile opens it instead of speaking. */
  url?: string;
}

export interface PackBoard {
  key: string;
  name: string;
  columns?: number;
  tiles: PackTile[];
}

export interface BoardPack {
  format: typeof PACK_FORMAT;
  id: string;
  version: string;
  locale: string;
  title: string;
  /** SPDX id for the words and layout in this pack. */
  licence: string;
  homeBoard: string;
  boards: PackBoard[];
}

const colourNames = tilePalette.map((p) => p.name.split(' ')[0]!);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Check untrusted JSON against the pack format. Returns the pack, or throws
 * with every problem found so pack authors can fix them in one go.
 */
export function validatePack(input: unknown): BoardPack {
  const errors: string[] = [];
  const text = (v: unknown, where: string, optional = false) => {
    if (v === undefined && optional) return;
    if (typeof v !== 'string' || v.trim() === '') errors.push(`${where} must be text`);
    else if (v.length > PACK_LIMITS.text) errors.push(`${where} is too long`);
  };

  if (!isObj(input)) throw new Error('Pack is not an object');
  if (input.format !== PACK_FORMAT) errors.push(`format must be ${PACK_FORMAT}`);
  for (const k of ['id', 'version', 'locale', 'title', 'licence', 'homeBoard'] as const) {
    text(input[k], k);
  }
  if (typeof input.id === 'string' && !/^[a-z0-9-]+$/.test(input.id)) {
    errors.push('id must be lower-case letters, digits and dashes');
  }

  const boards = input.boards;
  if (!Array.isArray(boards) || boards.length === 0) {
    errors.push('boards must be a non-empty list');
  } else if (boards.length > PACK_LIMITS.boards) {
    errors.push(`no more than ${PACK_LIMITS.boards} boards`);
  } else {
    const keys = new Set<string>();
    for (const [i, b] of boards.entries()) {
      if (!isObj(b)) {
        errors.push(`boards[${i}] must be an object`);
        continue;
      }
      text(b.key, `boards[${i}].key`);
      text(b.name, `boards[${i}].name`);
      if (typeof b.key === 'string') {
        if (keys.has(b.key)) errors.push(`board key "${b.key}" is used twice`);
        keys.add(b.key);
      }
      if (
        b.columns !== undefined &&
        !(Number.isInteger(b.columns) && (b.columns as number) >= 1 && (b.columns as number) <= 12)
      ) {
        errors.push(`boards[${i}].columns must be a whole number from 1 to 12`);
      }
      if (!Array.isArray(b.tiles) || b.tiles.length > PACK_LIMITS.tilesPerBoard) {
        errors.push(`boards[${i}].tiles must be a list of at most ${PACK_LIMITS.tilesPerBoard}`);
        continue;
      }
      for (const [j, t] of b.tiles.entries()) {
        const at = `boards[${i}].tiles[${j}]`;
        if (!isObj(t)) {
          errors.push(`${at} must be an object`);
          continue;
        }
        text(t.label, `${at}.label`);
        text(t.speech, `${at}.speech`, true);
        if (t.colour !== undefined && !colourNames.includes(t.colour as string)) {
          errors.push(`${at}.colour must be one of ${colourNames.join(', ')}`);
        }
        if (
          t.arasaacId !== undefined &&
          !(Number.isInteger(t.arasaacId) && (t.arasaacId as number) > 0)
        ) {
          errors.push(`${at}.arasaacId must be a positive whole number`);
        }
        if (t.navigate !== undefined && t.url !== undefined) {
          errors.push(`${at} can't both navigate and open a link`);
        }
        text(t.navigate, `${at}.navigate`, true);
        if (
          t.url !== undefined &&
          !(typeof t.url === 'string' && /^https:\/\/[^\s]+$/.test(t.url))
        ) {
          errors.push(`${at}.url must be an https link`);
        }
      }
    }
    // Folder links and the home board must point at boards in this pack.
    if (typeof input.homeBoard === 'string' && !keys.has(input.homeBoard)) {
      errors.push(`homeBoard "${input.homeBoard}" is not a board in this pack`);
    }
    for (const b of boards) {
      if (!isObj(b) || !Array.isArray(b.tiles)) continue;
      for (const t of b.tiles) {
        if (isObj(t) && typeof t.navigate === 'string' && !keys.has(t.navigate)) {
          errors.push(`tile "${String(t.label)}" links to missing board "${t.navigate}"`);
        }
      }
    }
  }

  if (errors.length) throw new Error(`Invalid board pack:\n- ${errors.join('\n- ')}`);
  return input as unknown as BoardPack;
}

/**
 * Fetch a published pack (for example from GitHub Pages or a raw file in a
 * public content repo), read-only and anonymous. Treated as untrusted:
 * size-capped and validated before anything is returned.
 */
export async function fetchPack(url: string, fetchImpl: typeof fetch = fetch): Promise<BoardPack> {
  return validatePack(JSON.parse(await fetchText(url, fetchImpl)));
}

/**
 * Create the pack's boards for one person. Boards are created first so
 * folder tiles can point at real board ids. Returns board ids in pack
 * order; the pack's home board is listed first.
 */
export async function installPack(
  store: Store,
  ownerUserId: string,
  pack: BoardPack,
  firstSortOrder = 0,
): Promise<{ boardIds: string[]; homeBoardId: string }> {
  const ordered = [
    ...pack.boards.filter((b) => b.key === pack.homeBoard),
    ...pack.boards.filter((b) => b.key !== pack.homeBoard),
  ];
  const ids = new Map<string, string>();
  for (const [i, b] of ordered.entries()) {
    const board = await store.createBoard({
      ownerUserId,
      name: b.name,
      columns: b.columns,
      sortOrder: firstSortOrder + i,
    });
    ids.set(b.key, board.id);
  }
  for (const b of ordered) {
    for (const t of b.tiles) {
      await store.addSymbol({
        boardId: ids.get(b.key)!,
        label: t.label,
        speechText: t.speech ?? null,
        backgroundColor: t.colour ? paletteColor(t.colour) : null,
        ...(t.arasaacId ? { imageSource: 'arasaac' as const, imageRef: String(t.arasaacId) } : {}),
        ...(t.navigate
          ? { action: 'navigate' as const, targetBoardId: ids.get(t.navigate)! }
          : t.url
            ? { action: 'open_url' as const, targetUrl: t.url }
            : {}),
      });
    }
  }
  return { boardIds: ordered.map((b) => ids.get(b.key)!), homeBoardId: ids.get(pack.homeBoard)! };
}

/**
 * Where published packs are read from: the public talk2me-content repo,
 * served by jsDelivr (CORS-enabled, so the PWA can read it). Override with
 * `extra.packsBaseUrl` in app.json, e.g. to pin a release tag.
 */
export const DEFAULT_PACKS_BASE_URL = 'https://cdn.jsdelivr.net/gh/Jubblin/talk2me-content@main';

export interface PackIndexEntry {
  id: string;
  locale: string;
  version: string;
  title: string;
  description?: string;
  /** Path of the pack file, relative to the base URL. */
  path: string;
}

/** Check the untrusted pack list. Paths must stay inside `packs/`. */
export function validatePackIndex(input: unknown): PackIndexEntry[] {
  if (!isObj(input) || input.format !== PACK_FORMAT || !Array.isArray(input.packs)) {
    throw new Error('Pack list is not in a format this app understands');
  }
  if (input.packs.length > 500) throw new Error('Pack list is too long');
  return input.packs.filter(
    (e): e is PackIndexEntry =>
      isObj(e) &&
      typeof e.id === 'string' &&
      typeof e.locale === 'string' &&
      typeof e.version === 'string' &&
      typeof e.title === 'string' &&
      e.title.length <= PACK_LIMITS.text &&
      (e.description === undefined ||
        (typeof e.description === 'string' && e.description.length <= 500)) &&
      typeof e.path === 'string' &&
      /^packs\/[a-z0-9-]+\.[A-Za-z0-9-]+\.json$/.test(e.path),
  );
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  if (!url.startsWith('https://')) throw new Error('Packs are only fetched over https');
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Could not fetch ${url} (${res.status})`);
  const body = await res.text();
  if (body.length > PACK_LIMITS.bytes) throw new Error('Download is too large');
  return body;
}

/** The published pack list. */
export async function fetchPackIndex(
  baseUrl = DEFAULT_PACKS_BASE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<PackIndexEntry[]> {
  return validatePackIndex(JSON.parse(await fetchText(`${baseUrl}/index.json`, fetchImpl)));
}

/** One pack from the list, checked against what the list said it was. */
export async function fetchListedPack(
  entry: PackIndexEntry,
  baseUrl = DEFAULT_PACKS_BASE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<BoardPack> {
  const pack = await fetchPack(`${baseUrl}/${entry.path}`, fetchImpl);
  if (pack.id !== entry.id || pack.locale !== entry.locale) {
    throw new Error('Pack does not match the pack list');
  }
  return pack;
}
