import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text as RNText, View } from 'react-native';

import type { Palette } from '../theme';
import { radius, space } from '../theme';
import { Icon } from './Icon';
import { t } from '@/i18n';

/**
 * A compact miniature of the app drawn in any palette (not the active one): a title, a now-playing row, a button and a
 * progress bar. Used where a color is being chosen, so the result is visible before it is applied.
 */
export function ThemePreview({ palette: p }: { palette: Palette }) {
  return (
    <View style={[styles.root, { backgroundColor: p.bg, borderColor: p.borderStrong }]}>
      <View style={styles.row}>
        <LinearGradient colors={[p.accent, p.accentDeep]} style={styles.art} />
        <View style={styles.flex}>
          <RNText numberOfLines={1} style={[styles.title, { color: p.accentText }]}>
            {t('Now playing')}
          </RNText>
          <RNText numberOfLines={1} style={[styles.sub, { color: p.textSecondary }]}>
            {t('Your favourite artist')}
          </RNText>
        </View>
        <Icon name="heart" size={18} color={p.accentText} />
      </View>
      <View style={[styles.card, { backgroundColor: p.surface2 }]}>
        <View style={[styles.track, { backgroundColor: p.track }]}>
          <View style={[styles.fill, { backgroundColor: p.accent }]} />
        </View>
        <View style={styles.cardRow}>
          <RNText numberOfLines={1} style={[styles.cardTitle, { color: p.text }]}>
            {t('Up next')}
          </RNText>
          <View style={[styles.button, { backgroundColor: p.accent }]}>
            <Icon name="play" size={12} color={p.onAccent} />
            <RNText style={[styles.buttonText, { color: p.onAccent }]}>{t('Play')}</RNText>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm, overflow: 'hidden' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  art: { width: 36, height: 36, borderRadius: 6 },
  title: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  sub: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  card: { borderRadius: radius.sm, overflow: 'hidden' },
  track: { height: 2 },
  fill: { height: 2, width: '38%' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, paddingLeft: space.md },
  cardTitle: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: space.md, borderRadius: radius.pill },
  buttonText: { fontSize: 13, lineHeight: 16, fontWeight: '700' },
});
