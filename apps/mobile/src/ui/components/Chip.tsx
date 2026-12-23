import { StyleSheet } from 'react-native';

import { haptics } from '../haptics';
import { useChromeLook, useGlassSurface } from '../chrome';
import { gradientFill, makeStyles, metalOf, radius, space, useColors, withAlpha } from '../theme';
import { Icon, type IconName } from './Icon';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

/**
 * `inTrack` is a chip inside a pill track (the Library rail in Glass and Expressive): no fill or edge of its own,
 * and the selection is the track's sliding indicator behind it, so only the label changes.
 */
export function Chip({ label, selected, onPress, icon, inTrack }: { label: string; selected?: boolean; onPress: () => void; icon?: IconName; inTrack?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const glass = useGlassSurface();
  // Over Liquid Glass (iPhone/iPad web) the secondary grey gets lost behind bright artwork.
  const track = useChromeLook() === 'liquid' ? withAlpha(colors.text, 0.74) : colors.textSecondary;
  const fg = inTrack ? (selected ? colors.text : track) : selected ? colors.onAccent : colors.text;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      hitSlop={5}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={inTrack ? [styles.chip, styles.inTrack] : [styles.chip, glass, selected && styles.selected]}>
      {icon ? <Icon name={icon} size={14} color={fg} /> : null}
      <Text variant="caption" color={fg} style={styles.label}>
        {label}
      </Text>
    </PressableScale>
  );
}

const useStyles = makeStyles((colors) => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    height: 34,
    paddingHorizontal: space.md + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  inTrack: { backgroundColor: 'transparent', borderColor: 'transparent' },
  // Silver: the selected chip is lit like an LCD (its own fill has to cover the metal's).
  selected: colors.silver
    ? { backgroundColor: colors.accent, borderColor: metalOf(colors).edge, ...gradientFill([colors.accentDeep, colors.accent]) }
    : { backgroundColor: colors.accent, borderColor: colors.accent },
  label: { fontWeight: '600' },
}));
