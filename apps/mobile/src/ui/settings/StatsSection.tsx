import { SearchTarget } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
import { clearListeningStats, setStatsEnabled, useStatsState } from '@/core';
import { errorMessage } from '@/ui/actions';
import { confirm } from '@/ui/components/ConfirmSheet';
import { ListRow } from '@/ui/components/ListRow';
import { nav } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { RowIcon, Section, ToggleRow } from './parts';
import { t } from '@/i18n';

export function StatsSection() {
  const stats = useStatsState();
  return (
    <Section setting="listening-stats" icon="trending-up">
      <ToggleRow
        setting="keep-listening-stats"
        value={stats.enabled}
        onChange={setStatsEnabled}
      />
      <SearchTarget id="your-stats"><ListRow leading={<RowIcon name="trending-up" />} title={setting('your-stats').title} subtitle={t('Top songs, artists and your Encore')} chevron onPress={nav.stats} /></SearchTarget>
      <SearchTarget id="clear-history">
        <ListRow
          leading={<RowIcon name="trash-outline" />}
          title={setting('clear-history').title}
          subtitle={stats.status === 'error' && stats.error ? stats.error : t('On this device, in the backup and on your other devices')}
          onPress={() =>
            confirm({
              title: t('Clear listening history?'),
              message: t('Your stats start from zero here, in the encrypted backup, and on your other devices when they next sync. Songs, likes and playlists stay.'),
              confirmLabel: t('Clear'),
              destructive: true,
              onConfirm: () =>
                void clearListeningStats().then(
                  () => showToast(t('Listening history cleared'), 'success'),
                  (e) => showToast(errorMessage(e), 'error'),
                ),
            })
          }
        />
      </SearchTarget>
    </Section>
  );
}
