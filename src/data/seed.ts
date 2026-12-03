import type { Store } from './store';
import type { Pictogram } from '../lib/arasaac';
import starterPack from '../../assets/packs/starter.en-GB.json';
import { installPack, validatePack } from './packs';

/**
 * First run: create a communicator with the bundled starter pack (Home,
 * Food and drink, Feelings) so the device is useful straight away. The pack
 * lives in `assets/packs` as shareable JSON. Does nothing if any user
 * already exists. Returns the new board ids, home board first.
 */
export async function ensureStarterContent(store: Store): Promise<string[]> {
  if ((await store.listUsers()).length > 0) return [];
  const user = await store.createUser({ displayName: 'Me', role: 'communicator' });
  const { boardIds, homeBoardId } = await installPack(store, user.id, validatePack(starterPack));
  await store.setHomeBoard(user.id, homeBoardId);
  await store.setActiveUser(user.id);
  return boardIds;
}

/**
 * Give every picture-less symbol on the boards the best-matching ARASAAC
 * pictogram for its label. Best effort: offline or unmatched symbols are left
 * as they are. Returns how many symbols got a picture.
 */
export async function fillMissingPictures(
  store: Store,
  boardIds: string[],
  lookup: (label: string) => Promise<Pictogram | null>,
  onPicture?: (id: number) => void,
): Promise<number> {
  let filled = 0;
  for (const boardId of boardIds) {
    for (const s of await store.listSymbols(boardId)) {
      if (s.imageSource !== 'none') continue;
      const hit = await lookup(s.label);
      if (!hit) continue;
      await store.updateSymbol(s.id, { imageSource: 'arasaac', imageRef: String(hit.id) });
      onPicture?.(hit.id);
      filled++;
    }
  }
  return filled;
}
