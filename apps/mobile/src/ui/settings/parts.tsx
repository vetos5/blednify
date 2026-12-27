import { SearchTarget, SettingsTargetScroll } from './SearchTarget';
import { setting as settingText, type SettingId } from './registry-pure';
import type { ReactNode } from 'react';
import { Platform, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/ui/components/Backdrop';
import { Icon, type IconName } from '@/ui/components/Icon';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { MetalCard } from '@/ui/components/SilverWindow';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { haptics } from '@/ui/haptics';
import { noWidow } from '@/ui/text';
import { useSurfaceFinish } from '@/ui/chrome';
import { useReadableColumn } from '@/ui/layout';
import { space, useColors } from '@/ui/theme';
import { forDevice } from '@/ui/tv/tv';
import { useSettingsStyles } from './styles';

/** A Settings page: the header and a scrolling column of cards. */
export function SettingsScroll({ title, children }: { title: string; children: ReactNode }) {
  const styles = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const readable = useReadableColumn();
  return (
    <View style={styles.page}>
      <Backdrop />
      <ScreenHeader title={title} />
      <SettingsTargetScroll contentContainerStyle={[styles.pageContent, readable, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        {children}
      </SettingsTargetScroll>
    </View>
  );
}

/** A rounded surface that groups rows. */
export function SettingsCard({ children }: { children: ReactNode }) {
  const styles = useSettingsStyles();
  const finish = useSurfaceFinish();
  if (useColors().silver) return <MetalCard>{children}</MetalCard>;
  return <View style={[styles.card, finish]}>{children}</View>;
}

/** A card with a padded body and a heading (icon + upper-case title); without one where the page's own title says it. */
export function Section({ setting, icon, children, anchor = true }: { setting?: SettingId; anchor?: boolean; icon?: IconName; children: ReactNode }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  return (
    <SettingsCard>
      {/* The search mark hugs the title: around the whole head the card would clip all but its bottom edge. */}
      {setting ? (
        <View style={styles.sectionHead}>
          <SearchTarget id={anchor ? setting : undefined}>
            <View style={styles.sectionTitle}>
              {icon ? <Icon name={icon} size={18} color={colors.accentText} /> : null}
              <Text variant="micro">{settingText(setting).title.toUpperCase()}</Text>
            </View>
          </SearchTarget>
        </View>
      ) : null}
      <View style={styles.sectionBody}>{children}</View>
    </SettingsCard>
  );
}

export function ToggleRow({ setting, caption = forDevice(settingText(setting).caption), value, onChange }: { setting: SettingId; caption?: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <SearchTarget id={setting}>
      <SwitchRow title={settingText(setting).title} caption={caption} value={value} onChange={onChange} />
    </SearchTarget>
  );
}

/** A switch with its title and caption: a row of a sheet, or (as ToggleRow) a setting the search finds. */
export function SwitchRow({ title, caption, value, onChange }: { title: string; caption: string; value: boolean; onChange(v: boolean): void }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption">{noWidow(caption)}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        onValueChange={(v) => {
          // The change first: turning vibration off is silent, turning it on is felt.
          onChange(v);
          haptics.select();
        }}
        trackColor={{ false: colors.surface3, true: colors.accent }}
        thumbColor={colors.white}
        // react-native-web ignores thumbColor while on and falls back to a teal Material thumb.
        {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.white } as object) : null)}
        ios_backgroundColor={colors.surface3}
      />
    </View>
  );
}

/** A setting that isn't available here, and why (instead of a control that does nothing). */
export function NoteRow({ title, caption }: { title: string; caption: string }) {
  const styles = useSettingsStyles();
  return (
    <View style={styles.choiceRow}>
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="caption">{noWidow(caption)}</Text>
    </View>
  );
}

/** A title, a row of mutually exclusive choices, and a line saying what they do. */
export function ChoiceRow<T extends string>({
  setting,
  caption = settingText(setting).caption,
  options,
  value,
  onChange,
}: {
  setting: SettingId;
  caption?: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(v: T): void;
}) {
  const styles = useSettingsStyles();
  const { title } = settingText(setting);
  return (
    <SearchTarget id={setting}>
      <View style={styles.choiceRow}>
        <Text variant="bodyStrong">{title}</Text>
        <Segmented label={title} options={options} value={value} onChange={onChange} />
        <Text variant="caption">{noWidow(caption)}</Text>
      </View>
    </SearchTarget>
  );
}

export function RowIcon({ name, color }: { name: IconName; color?: string }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  return (
    <View style={styles.rowIcon}>
      <Icon name={name} size={20} color={color ?? colors.text} />
    </View>
  );
}

export type TestResult = { ok: boolean; message: string } | null;

/** The green / red status line under a form. */
export function ResultLine({ result }: { result: NonNullable<TestResult> }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  return (
    <View style={styles.result}>
      <Icon name={result.ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={result.ok ? colors.success : colors.danger} />
      <Text variant="caption" color={result.ok ? colors.success : colors.danger} style={styles.flex}>
        {noWidow(result.message)}
      </Text>
    </View>
  );
}
