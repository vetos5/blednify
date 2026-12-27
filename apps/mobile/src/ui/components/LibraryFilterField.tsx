import { TextInput, View } from 'react-native';
import { useGutter, useIsWide } from '@/ui/layout';
import { makeStyles, radius, silverEdge, space, useColors } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';
import { Icon } from './Icon';
import { IconButton } from './IconButton';

export const FILTER_FROM = 12;

/** "Find in …" box above a long list; filters as you type. */
export function FilterField({ value, onChange, placeholder, flush }: { value: string; onChange: (v: string) => void; placeholder: string; flush?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const wide = useIsWide();
  const gutter = useGutter();
  return (
    <View collapsable={!isTv} style={[styles.filter, { marginHorizontal: flush ? space.xs + 2 : wide ? gutter : space.lg }]}>
      <Icon name="search" size={18} color={colors.textTertiary} />
      <TextInput
        disableFullscreenUI
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        style={styles.filterInput}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel={placeholder}
      />
      {value ? <IconButton icon="close" label="Clear" size={18} diameter={32} onPress={() => onChange('')} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingLeft: space.md,
    paddingRight: space.xs,
    marginBottom: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    ...silverEdge(colors),
  },
  gridTools: { paddingBottom: space.sm },
  gridToolsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs + 2, paddingBottom: space.sm },
  filterInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: space.sm },
}));
