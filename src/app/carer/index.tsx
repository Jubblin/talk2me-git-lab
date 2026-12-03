import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useFocusedData, useStore } from '../../data/hooks';
import type { UserSettings } from '../../data/settings';
import { ARASAAC_CREDIT } from '../../lib/arasaac';
import { speak, voicesFor, type VoiceOption } from '../../lib/speech';
import { colors, minTarget } from '../../lib/theme';
import { Button, Choice, Field, Muted, Screen, Section } from '../../components/ui';
import { SyncStatus } from '../../components/SyncStatus';
import { useSync } from '../../sync/SyncProvider';

/** Carer hub: who is using the device, their boards, and speech settings. */
export default function CarerHome() {
  const store = useStore();
  const { user, settings, refresh, switchTo } = useActiveUser();
  const sync = useSync();
  const { data, reload } = useFocusedData(
    async (s) => ({
      users: (await s.listUsers()).filter((u) => u.role === 'communicator'),
      boards: user ? await s.listBoards(user.id) : [],
    }),
    [user?.id],
  );
  const [newPerson, setNewPerson] = useState('');
  const [newBoard, setNewBoard] = useState('');
  const [nameDraft, setName] = useState<string | null>(null);
  const name = nameDraft ?? user?.displayName ?? '';
  const [voices, setVoices] = useState<VoiceOption[]>([]);

  useEffect(() => {
    void voicesFor(settings.language).then(setVoices);
  }, [settings.language]);

  const saveSettings = async (patch: Partial<UserSettings>) => {
    if (!user) return;
    await store.updateUser(user.id, { settings: { ...user.settings, ...settings, ...patch } });
    await refresh();
  };

  const addPerson = async () => {
    const displayName = newPerson.trim();
    if (!displayName) return;
    const created = await store.createUser({ displayName, role: 'communicator' });
    const board = await store.createBoard({ ownerUserId: created.id, name: 'Home' });
    await store.setHomeBoard(created.id, board.id);
    setNewPerson('');
    await switchTo(created.id);
    await reload();
  };

  const addBoard = async () => {
    const boardName = newBoard.trim();
    if (!user || !boardName) return;
    const board = await store.createBoard({
      ownerUserId: user.id,
      name: boardName,
      sortOrder: data?.boards.length ?? 0,
    });
    if (!user.homeBoardId) await store.setHomeBoard(user.id, board.id);
    setNewBoard('');
    await refresh();
    router.push({ pathname: '/carer/board/[id]', params: { id: board.id } });
  };

  const backToTalking = () => {
    if (user?.homeBoardId)
      router.dismissTo({ pathname: '/board/[id]', params: { id: user.homeBoardId } });
  };

  return (
    <Screen>
      {sync.mode === 'care' ? (
        <Button
          label="Dashboard"
          variant="primary"
          onPress={() => router.dismissTo('/carer/dashboard')}
        />
      ) : (
        <Button
          label="Back to talking"
          variant="primary"
          onPress={backToTalking}
          disabled={!user?.homeBoardId}
        />
      )}

      <Section title="Account and sync">
        <SyncStatus />
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Button
              label={sync.account ? 'Account' : 'Sign in'}
              onPress={() => router.push('/carer/account')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Carers" onPress={() => router.push('/carer/sharing')} />
          </View>
        </View>
      </Section>

      <Section title="Who is using this device">
        <Choice
          label="Person"
          value={user?.id ?? ''}
          options={(data?.users ?? []).map((u) => ({ value: u.id, label: u.displayName }))}
          onChange={(id) => {
            setName(null);
            void switchTo(id);
          }}
        />
        {user && (
          <View style={styles.inline}>
            <View style={{ flex: 1 }}>
              <Field label="Name" value={name} onChangeText={setName} />
            </View>
            <Button
              label="Save"
              compact
              disabled={!name.trim() || name.trim() === user.displayName}
              onPress={async () => {
                await store.updateUser(user.id, { displayName: name.trim() });
                setName(null);
                await refresh();
                await reload();
              }}
            />
          </View>
        )}
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Field
              label="Add a person"
              placeholder="Their name"
              value={newPerson}
              onChangeText={setNewPerson}
              onSubmitEditing={addPerson}
            />
          </View>
          <Button label="Add" compact onPress={addPerson} disabled={!newPerson.trim()} />
        </View>
      </Section>

      <Section title="Boards">
        {(data?.boards ?? []).map((b) => (
          <View key={b.id} style={styles.boardRow}>
            <Pressable
              style={styles.boardName}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${b.name}`}
              onPress={() => router.push({ pathname: '/carer/board/[id]', params: { id: b.id } })}
            >
              <Text style={styles.boardText}>{b.name}</Text>
              {user?.homeBoardId === b.id && <Text style={styles.badge}>Home board</Text>}
            </Pressable>
            {user?.homeBoardId !== b.id && (
              <Button
                label="Make home"
                compact
                onPress={async () => {
                  if (!user) return;
                  await store.setHomeBoard(user.id, b.id);
                  await refresh();
                }}
              />
            )}
          </View>
        ))}
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Field
              label="New board"
              placeholder="e.g. Outside, School, Music"
              value={newBoard}
              onChangeText={setNewBoard}
              onSubmitEditing={addBoard}
            />
          </View>
          <Button label="Create" compact onPress={addBoard} disabled={!newBoard.trim()} />
        </View>
        <Button label="Add ready-made boards" onPress={() => router.push('/carer/packs')} />
      </Section>

      <Section title="Speech">
        <Choice
          label="Speed"
          value={String(settings.speechRate)}
          options={[
            { value: '0.7', label: 'Slow' },
            { value: '1', label: 'Normal' },
            { value: '1.3', label: 'Fast' },
          ]}
          onChange={(v) => void saveSettings({ speechRate: Number(v) })}
        />
        {voices.length > 0 && (
          <Choice
            label="Voice"
            value={settings.voiceId ?? ''}
            options={[
              { value: '', label: 'Device default' },
              ...voices
                .slice(0, 12)
                .map((v) => ({ value: v.id, label: `${v.name} (${v.language})` })),
            ]}
            onChange={(v) => void saveSettings({ voiceId: v || null })}
          />
        )}
        <Button
          label="Test voice"
          onPress={() => speak(`Hello, my name is ${user?.displayName ?? ''}`, settings)}
        />
      </Section>

      <Section title="Touch">
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Show words under pictures</Text>
          <Switch
            accessibilityLabel="Show words under pictures"
            value={settings.showLabels}
            onValueChange={(v) => void saveSettings({ showLabels: v })}
          />
        </View>
        <Choice
          label="Ignore repeat taps for"
          value={String(settings.tapDelayMs)}
          options={[
            { value: '0', label: 'Off' },
            { value: '400', label: 'Short' },
            { value: '1000', label: '1 second' },
            { value: '2000', label: '2 seconds' },
          ]}
          onChange={(v) => void saveSettings({ tapDelayMs: Number(v) })}
        />
      </Section>

      <Button label="See activity" onPress={() => router.push('/carer/activity')} />

      <Section title="About">
        <Muted>{ARASAAC_CREDIT}</Muted>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  boardName: {
    flex: 1,
    minHeight: minTarget,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
  },
  boardText: { fontSize: 18, fontWeight: '700', color: colors.text },
  badge: { fontSize: 13, fontWeight: '700', color: colors.primary },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: { fontSize: 17, color: colors.text, flex: 1 },
});
