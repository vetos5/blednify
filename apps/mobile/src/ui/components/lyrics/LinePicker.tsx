import { useRef } from 'react';
import { Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';

import { MAX_SHARED_LINES, pickLine, type LineRange } from '@/core/lyrics-pure';
import { Icon } from '@/ui/components/Icon';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { haptics } from '@/ui/haptics';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { t } from '@/i18n';

/** The song's lines with up to six neighbours picked, to be put on a card. */
export function LinePicker({ lines, range, onChange }: { lines: readonly string[]; range: LineRange | null; onChange: (r: LineRange | null) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const scroll = useRef<ScrollViewInstance>(null);
  /** Opens at the picked line (or the one being sung), once. */
  const placed = useRef(false);

  return (
    <ScrollView ref={scroll} style={styles.flex} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {lines.map((line, i) => {
        const picked = !!range && i >= range.from && i <= range.to;
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: picked }}
            aria-checked={picked}
            onLayout={(e) => {
              if (placed.current || i !== (range?.from ?? 0)) return;
              placed.current = true;
              scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 120), animated: false });
            }}
            onPress={() => {
              haptics.select();
              onChange(pickLine(range, i));
            }}
            style={[styles.row, picked && styles.picked]}>
            <Text style={[styles.text, !picked && styles.dim]}>{line}</Text>
            <View style={[styles.mark, picked && styles.markOn]}>{picked ? <Icon name="checkmark" size={14} color={colors.black} /> : null}</View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function PickerBar({ range, onCancel, onShare }: { range: LineRange | null; onCancel: () => void; onShare: () => void }) {
  const styles = useStyles();
  const count = range ? range.to - range.from + 1 : 0;
  return (
    <View style={styles.bar}>
      <Text variant="caption" color="rgba(255,255,255,0.75)" style={styles.count} accessibilityLiveRegion="polite">
        {count ? t('{count} of {max} lines', { count, max: MAX_SHARED_LINES }) : t('Tap up to {max} lines to share', { max: MAX_SHARED_LINES })}
      </Text>
      <View style={styles.buttons}>
        <View style={styles.button}>
          <PrimaryButton label={t('Cancel')} variant="surface" onPress={onCancel} />
        </View>
        <View style={styles.button}>
          <PrimaryButton label={t('Next')} icon="share-outline" disabled={!count} onPress={onShare} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingVertical: space.md, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md },
  picked: { backgroundColor: 'rgba(255,255,255,0.16)' },
  text: { flex: 1, color: colors.white, fontSize: 19, lineHeight: 25, fontWeight: '700', letterSpacing: -0.2 },
  dim: { opacity: 0.55 },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  markOn: { backgroundColor: colors.white, borderColor: colors.white },
  bar: { gap: space.sm },
  count: { textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: space.md },
  button: { flex: 1 },
}));
