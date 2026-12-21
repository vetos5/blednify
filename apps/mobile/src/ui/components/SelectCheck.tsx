import { View } from 'react-native';

import { makeStyles, useColors } from '../theme';
import { Icon } from './Icon';

export const SELECT_CHECK_SIZE = 24;

/** The round tick box at the left of a song row in selection mode: an outline, or the accent filled with a check. */
export function SelectCheck({ checked }: { checked: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  // Decorative: the row itself is the checkbox for a screen reader.
  return (
    <View style={[styles.box, checked && styles.checked]} importantForAccessibility="no-hide-descendants" aria-hidden>
      {checked ? <Icon name="checkmark" size={16} color={colors.onAccent} strokeWidth={3} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: {
    width: SELECT_CHECK_SIZE,
    height: SELECT_CHECK_SIZE,
    borderRadius: SELECT_CHECK_SIZE / 2,
    borderWidth: 2,
    borderColor: colors.textTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: { backgroundColor: colors.accent, borderColor: colors.accent },
}));
