import { clearListeningStats, setStatsEnabled, useStatsState } from '@/core';
import { errorMessage } from '@/ui/actions';
import { confirm } from '@/ui/components/ConfirmSheet';
import { ListRow } from '@/ui/components/ListRow';
import { nav } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { RowIcon, Section, ToggleRow } from './parts';

export function StatsSection() {
  const stats = useStatsState();
  return (
    <Section title="Listening stats" icon="trending-up">
      <ToggleRow
        title="Keep listening stats"
        caption="Counts what you play, per day, for your stats and Encore. Only daily totals are kept, never when each song played. The backup on your server is encrypted with your library key, so the server can’t read it."
        value={stats.enabled}
        onChange={setStatsEnabled}
      />
      <ListRow leading={<RowIcon name="trending-up" />} title="Your stats" subtitle="Top songs, artists and your Encore" chevron onPress={nav.stats} />
      <ListRow
        leading={<RowIcon name="trash-outline" />}
        title="Clear listening history"
        subtitle={stats.status === 'error' && stats.error ? stats.error : 'On this device, in the backup and on your other devices'}
        onPress={() =>
          confirm({
            title: 'Clear listening history?',
            message: 'Your stats start from zero here, in the encrypted backup, and on your other devices when they next sync. Songs, likes and playlists stay.',
            confirmLabel: 'Clear',
            destructive: true,
            onConfirm: () =>
              void clearListeningStats().then(
                () => showToast('Listening history cleared', 'success'),
                (e) => showToast(errorMessage(e), 'error'),
              ),
          })
        }
      />
    </Section>
  );
}
