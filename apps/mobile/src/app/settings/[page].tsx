import { Redirect, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';

import { networkStorageSupported } from '@/core/sources/runtime';
import { NetworkStorageSection } from '@/ui/settings/NetworkStorageSection';
import { useServerKind } from '@/core';
import { LibraryBackupRows } from '@/ui/components/LibraryBackup';
import { AboutSection, StorageCard } from '@/ui/settings/AboutSection';
import { AdminSection } from '@/ui/settings/AdminSection';
import { DiscordSection } from '@/ui/settings/DiscordSection';
import { ListenBrainzSection } from '@/ui/settings/ListenBrainzSection';
import { NavigationSection, useHasNavigationPage } from '@/ui/settings/NavigationSection';
import { SETTINGS_PAGES, settingsPageOf, type SettingsPage } from '@/ui/settings/pages';
import { NoteRow, RowIcon, Section, SettingsCard, SettingsScroll } from '@/ui/settings/parts';
import { DownloadsSection, LyricsSection, PlaybackSection } from '@/ui/settings/PreferenceSections';
import { ServerSection } from '@/ui/settings/ServerSection';
import { SoundSection } from '@/ui/settings/SoundSection';
import { StatsSection } from '@/ui/settings/StatsSection';

/** One page of Settings. Each card is a section component in ui/settings/. */
export default function SettingsPageScreen() {
  const page = settingsPageOf(useLocalSearchParams<{ page?: string }>().page);
  const hasNavigation = useHasNavigationPage();
  if (!page || (page === 'network-storage' && !networkStorageSupported) || (page === 'navigation' && !hasNavigation)) return <Redirect href="/settings" />;
  return <SettingsScroll title={SETTINGS_PAGES[page]}>{PAGES[page]}</SettingsScroll>;
}

const PAGES: Record<SettingsPage, ReactNode> = {
  server: <ServerSection />,
  navigation: <NavigationSection />,
  playback: (
    <>
      <PlaybackSection />
      <LyricsSection />
    </>
  ),
  sound: <SoundSection />,
  downloads: (
    <>
      <StorageCard />
      <DownloadsSection />
    </>
  ),
  'network-storage': <NetworkStorageSection />,
  stats: (
    <>
      <StatsSection />
      <ListenBrainzSection />
      <DiscordSection />
    </>
  ),
  backup: (
    <BlednifyOnly>
      <SettingsCard>
        <LibraryBackupRows icon={(name) => <RowIcon name={name} />} />
      </SettingsCard>
    </BlednifyOnly>
  ),
  admin: (
    <BlednifyOnly>
      <AdminSection />
    </BlednifyOnly>
  ),
  about: <AboutSection />,
};

/** Pages other servers have nothing for; the menu doesn't list them there, but a button or link can still lead here. */
function BlednifyOnly({ children }: { children: ReactNode }) {
  if (useServerKind() === 'blednify') return children;
  return (
    <Section>
      <NoteRow title="Needs a Blednify server" caption="This works with your own Blednify server, not with Navidrome, Subsonic or Jellyfin." />
    </Section>
  );
}
