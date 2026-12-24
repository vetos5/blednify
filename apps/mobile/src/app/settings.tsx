import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettings } from '@/core';
import { Backdrop } from '@/ui/components/Backdrop';
import { LibraryBackupRows } from '@/ui/components/LibraryBackup';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { useReadableColumn } from '@/ui/layout';
import { AdminSection } from '@/ui/settings/AdminSection';
import { AboutSection, AppSection } from '@/ui/settings/AboutSection';
import { ListenBrainzSection } from '@/ui/settings/ListenBrainzSection';
import { RowIcon, SettingsCard } from '@/ui/settings/parts';
import { DownloadsSection, LyricsSection, PlaybackSection, VibrationSection } from '@/ui/settings/PreferenceSections';
import { ServerSection } from '@/ui/settings/ServerSection';
import { StatsSection } from '@/ui/settings/StatsSection';
import { makeStyles, space } from '@/ui/theme';

/** The Settings route. Each card is a section component in ui/settings/. */
export default function SettingsScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const readable = useReadableColumn();
  const serverKind = useSettings().serverKind;

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={[styles.content, readable, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        <ServerSection />
        <PlaybackSection />
        <DownloadsSection />
        <StatsSection />
        <ListenBrainzSection />
        <LyricsSection />
        <VibrationSection />
        {serverKind === 'blednify' ? (
          <>
            <AdminSection />
            <SettingsCard>
              <LibraryBackupRows icon={(name) => <RowIcon name={name} />} />
            </SettingsCard>
          </>
        ) : null}
        <AppSection />
        <AboutSection />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.lg },
}));
