import {
  fetchListedPack,
  fetchPack,
  fetchPackIndex,
  installPack,
  validatePack,
  validatePackIndex,
  type BoardPack,
} from '../src/data/packs';
import { makeStore } from './helpers';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unused' }));

// Jest runs in Node; the app's tsconfig has no Node types, so type just what we use.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as {
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
};
const packDir = `${process.cwd()}/assets/packs`;
const packFiles = fs.readdirSync(packDir).filter((f) => f.endsWith('.json'));

const tiny = (): BoardPack => ({
  format: 1,
  id: 'tiny',
  version: '1.0.0',
  locale: 'en-GB',
  title: 'Tiny',
  licence: 'CC0-1.0',
  homeBoard: 'a',
  boards: [
    {
      key: 'a',
      name: 'A',
      columns: 3,
      tiles: [
        { label: 'Go to B', colour: 'Purple', navigate: 'b' },
        { label: 'Hello', speech: 'Hello there', arasaacId: 6522 },
        { label: 'Bus times', url: 'https://example.org/bus' },
      ],
    },
    { key: 'b', name: 'B', tiles: [{ label: 'Back', navigate: 'a' }] },
  ],
});

describe('board packs', () => {
  // Runs in CI on every PR, so a broken pack can't be merged.
  it.each(packFiles)('%s is a valid pack', (file) => {
    const json = JSON.parse(fs.readFileSync(`${packDir}/${file}`, 'utf8'));
    const pack = validatePack(json);
    expect(file).toBe(`${pack.id}.${pack.locale}.json`);
  });

  it('reports every problem in a broken pack', () => {
    const bad = {
      ...tiny(),
      homeBoard: 'zzz',
      boards: [
        {
          key: 'a',
          name: '',
          tiles: [
            { label: 'x', colour: 'Tartan' },
            { label: 'y', navigate: 'nowhere' },
            { label: 'z', url: 'javascript:alert(1)' },
          ],
        },
      ],
    };
    expect(() => validatePack(bad)).toThrow(
      /name must be text[\s\S]*colour must be one of[\s\S]*url must be an https link[\s\S]*homeBoard "zzz"[\s\S]*missing board "nowhere"/,
    );
    expect(() => validatePack(null)).toThrow('not an object');
    expect(() => validatePack({ ...tiny(), format: 2 })).toThrow('format must be 1');
  });

  it('installs boards with folders, pictures and links wired up', async () => {
    const { store } = await makeStore();
    const user = await store.createUser({ displayName: 'Sam', role: 'communicator' });
    const { boardIds, homeBoardId } = await installPack(store, user.id, tiny(), 5);
    expect(boardIds[0]).toBe(homeBoardId);
    expect((await store.getBoard(homeBoardId))!).toMatchObject({ columns: 3, sortOrder: 5 });

    const [folder, hello, link] = await store.listSymbols(homeBoardId);
    expect(folder).toMatchObject({ action: 'navigate', targetBoardId: boardIds[1] });
    expect(hello).toMatchObject({
      speechText: 'Hello there',
      imageSource: 'arasaac',
      imageRef: '6522',
    });
    expect(link).toMatchObject({ action: 'open_url', targetUrl: 'https://example.org/bus' });
    const [back] = await store.listSymbols(boardIds[1]!);
    expect(back).toMatchObject({ action: 'navigate', targetBoardId: homeBoardId });
  });

  it('fetches packs over https only, and validates them', async () => {
    const ok = (body: string) =>
      (async () => ({ ok: true, status: 200, text: async () => body })) as unknown as typeof fetch;
    await expect(
      fetchPack('https://x.test/tiny.json', ok(JSON.stringify(tiny()))),
    ).resolves.toMatchObject({
      id: 'tiny',
    });
    await expect(fetchPack('http://x.test/tiny.json', ok('{}'))).rejects.toThrow('https');
    await expect(fetchPack('https://x.test/p.json', ok('{"format":1}'))).rejects.toThrow(
      'Invalid board pack',
    );
    await expect(fetchPack('https://x.test/p.json', ok(' '.repeat(300 * 1024)))).rejects.toThrow(
      'too large',
    );
    const missing = (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    await expect(fetchPack('https://x.test/p.json', missing)).rejects.toThrow('404');
  });

  describe('pack library', () => {
    const entry = {
      id: 'tiny',
      locale: 'en-GB',
      version: '1.0.0',
      title: 'Tiny',
      path: 'packs/tiny.en-GB.json',
    };
    const site = (files: Record<string, unknown>) =>
      (async (url: string) => {
        const body = files[url];
        return body === undefined
          ? { ok: false, status: 404 }
          : { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }) as unknown as typeof fetch;

    it('lists packs and drops entries with unsafe paths', () => {
      const list = validatePackIndex({
        format: 1,
        packs: [
          entry,
          { ...entry, path: '../secrets.json' },
          { ...entry, path: 'https://evil.test/x.json' },
          'junk',
        ],
      });
      expect(list).toEqual([entry]);
      expect(() => validatePackIndex({ format: 2, packs: [] })).toThrow('format');
    });

    it('fetches the list and a listed pack from the base URL', async () => {
      const f = site({
        'https://c.test/index.json': { format: 1, packs: [entry] },
        'https://c.test/packs/tiny.en-GB.json': tiny(),
      });
      const [first] = await fetchPackIndex('https://c.test', f);
      expect(first).toEqual(entry);
      await expect(fetchListedPack(first!, 'https://c.test', f)).resolves.toMatchObject({
        id: 'tiny',
      });
    });

    it('refuses a pack that is not the one the list described', async () => {
      const f = site({ 'https://c.test/packs/tiny.en-GB.json': { ...tiny(), id: 'other' } });
      await expect(fetchListedPack(entry, 'https://c.test', f)).rejects.toThrow('does not match');
    });
  });
});
