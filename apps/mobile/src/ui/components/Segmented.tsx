import { Pressable, StyleSheet, View } from 'react-native';

import { haptics } from '../haptics';
import { makeStyles, radius, space, useColors } from '../theme';
import { Text } from './Text';

/**
 * A row of mutually exclusive options in one rounded track; the picked one is filled with the accent.
 * For a choice that changes the form below it (not for a toggle, and not for filters: those are Chips).
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers. */
  label: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.track}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected, checked: selected }}
            onPress={() => {
              if (selected) return;
              haptics.select();
              onChange(o.value);
            }}
            style={[styles.segment, selected && styles.selected]}>
            <Text variant="caption" color={selected ? colors.onAccent : colors.textSecondary} style={styles.label}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  track: {
    flexDirection: 'row',
    padding: 3,
    gap: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    paddingVertical: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
  },
  selected: { backgroundColor: colors.accent },
  // Wraps instead of truncating if the system font is larger than the track expects.
  label: { textAlign: 'center', fontWeight: '600' },
}));
