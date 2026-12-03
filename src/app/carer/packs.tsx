import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useStore } from '../../data/hooks';
import {
  DEFAULT_PACKS_BASE_URL,
  fetchListedPack,
  fetchPackIndex,
  installPack,
  type PackIndexEntry,
} from '../../data/packs';
import { fillMissingPictures } from '../../data/seed';
import { bestPictogram } from '../../lib/arasaac';
import { cachePictogram } from '../../lib/images';
import { colors } from '../../lib/theme';
import { Button, Muted, Screen, Section } from '../../components/ui';

const baseUrl =
  (Constants.expoConfig?.extra?.packsBaseUrl as string | undefined) ?? DEFAULT_PACKS_BASE_URL;

/**
 * Board packs: ready-made boards from the shared, public pack library.
 * Adding one copies its boards into the current person's boards, which then
 * sync and can be edited like any others.
 */
export default function PacksScreen() {
  const store = useStore();
  const { user, settings, refresh } = useActiveUser();
  const [packs, setPacks] = useState<PackIndexEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    fetchPackIndex(baseUrl)
      .then(setPacks)
      .catch(() =>
        setError("Couldn't reach the pack library. Check the connection and try again."),
      );
  }, []);

  const add = async (entry: PackIndexEntry) => {
    if (!user) return;
    setBusy(entry.path);
    setAdded(null);
    setError(null);
    try {
      const pack = await fetchListedPack(entry, baseUrl);
      const existing = await store.listBoards(user.id);
      const { boardIds } = await installPack(store, user.id, pack, existing.length);
      if (!user.homeBoardId) await store.setHomeBoard(user.id, boardIds[0]!);
      await refresh();
      // Pictures are best effort and can be slow on a poor connection, so
      // they fill in after the boards are added.
      void fillMissingPictures(
        store,
        boardIds,
        (label) => bestPictogram(label, settings.language),
        (id) => void cachePictogram(id),
      )
        .then(refresh)
        .catch(() => undefined);
      setAdded(`Added ${entry.title} to ${user.displayName}'s boards.`);
    } catch {
      setError(`Couldn't add ${entry.title}. Check the connection and try again.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Muted>
        Ready-made boards you can add for {user?.displayName ?? 'this person'}. They are copied into
        their boards, so you can change them afterwards.
      </Muted>
      {error && <Text style={styles.error}>{error}</Text>}
      {added && <Text style={styles.ok}>{added}</Text>}
      {!packs && !error && <Muted>Loading packs…</Muted>}
      {packs?.length === 0 && <Muted>No packs are published yet.</Muted>}
      {packs?.map((p) => (
        <Section key={p.path} title={p.title}>
          {p.description && <Muted>{p.description}</Muted>}
          <Muted>
            {p.locale} · version {p.version}
          </Muted>
          <View>
            <Button
              label={busy === p.path ? 'Adding…' : 'Add these boards'}
              disabled={!user || busy !== null}
              onPress={() => void add(p)}
            />
          </View>
        </Section>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 16, fontWeight: '700', color: colors.danger },
  ok: { fontSize: 16, fontWeight: '700', color: colors.primary },
});
