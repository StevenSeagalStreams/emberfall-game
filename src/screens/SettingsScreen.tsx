import { type ReactNode, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { colors, radius, spacing, typography } from '../components/theme';
import { formatDecimal, formatDuration } from '../math/format';
import { gameConfig, useGameStore } from '../store/gameStore';
import { NOTATION_OPTIONS } from '../store/preferences';
import { selectModifiers } from '../store/selectors';

const SAMPLE = '1.23e45';

export function SettingsScreen(): ReactNode {
  const game = useGameStore((store) => store.game);
  const preferences = useGameStore((store) => store.preferences);
  const formatting = useGameStore((store) => store.formatting);
  const setNotation = useGameStore((store) => store.setNotation);
  const exportSaveString = useGameStore((store) => store.exportSaveString);
  const importSaveString = useGameStore((store) => store.importSaveString);
  const hardReset = useGameStore((store) => store.hardReset);

  const [exported, setExported] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');

  const offlineCapMs =
    gameConfig.offline.maxElapsedMs + Math.max(selectModifiers(game).offlineCapBonusMs, 0);

  const confirmImport = (): void => {
    Alert.alert(
      'Replace this run?',
      'Importing overwrites your current save. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Import',
          style: 'destructive',
          onPress: () => {
            const ok = importSaveString(pasted);
            Alert.alert(
              ok ? 'Save imported' : 'Import failed',
              ok
                ? 'Your run has been replaced.'
                : 'That does not look like an Emberfall save. Nothing was changed.',
            );
            if (ok) setPasted('');
          },
        },
      ],
    );
  };

  const confirmReset = (): void => {
    Alert.alert('Erase everything?', 'This deletes your save, including shards.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Erase', style: 'destructive', onPress: () => hardReset() },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.panel}>
        <Text style={styles.heading}>Number format</Text>
        <Text style={styles.body}>{formatDecimal(SAMPLE, formatting)}</Text>
        <View style={styles.row}>
          {NOTATION_OPTIONS.map((option) => (
            <Button
              key={option.value}
              label={option.label}
              tone={option.value === preferences.notation ? 'primary' : 'neutral'}
              onPress={() => {
                setNotation(option.value);
              }}
            />
          ))}
        </View>
      </View>

      <View style={styles.panel}>
        <Text style={styles.heading}>Offline</Text>
        <Text style={styles.body}>
          Time away is credited for up to {formatDuration(offlineCapMs)}. Shard upgrades extend
          this.
        </Text>
      </View>

      <View style={styles.panel}>
        <Text style={styles.heading}>Backup</Text>
        <Text style={styles.body}>
          Export produces a text string you can paste somewhere safe. Anyone with the string can
          load your run — it is encoded, not encrypted.
        </Text>
        <Button
          label="Export save"
          onPress={() => {
            setExported(exportSaveString());
          }}
        />
        {exported !== null ? (
          <TextInput
            style={styles.code}
            value={exported}
            multiline
            editable={false}
            selectTextOnFocus
          />
        ) : null}

        <TextInput
          style={styles.input}
          value={pasted}
          onChangeText={setPasted}
          placeholder="Paste a save string here"
          placeholderTextColor={colors.textFaint}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button label="Import save" onPress={confirmImport} disabled={pasted.trim().length === 0} />
      </View>

      <View style={styles.panel}>
        <Text style={styles.heading}>Danger</Text>
        <Button label="Erase save" tone="neutral" onPress={confirmReset} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heading: { ...typography.heading, color: colors.text },
  body: { ...typography.body, color: colors.textMuted, lineHeight: 20 },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  code: {
    ...typography.label,
    color: colors.textMuted,
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    maxHeight: 120,
  },
  input: {
    ...typography.label,
    color: colors.text,
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    minHeight: 64,
  },
});
