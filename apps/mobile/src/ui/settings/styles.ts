import { Platform, StyleSheet } from 'react-native';

import { makeStyles, radius, space } from '@/ui/theme';

/** Styles shared by every section of the Settings screen (cards, inputs, result lines, rows). */
export const useSettingsStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg },
  sectionBody: { padding: space.lg, gap: space.md },
  input: {
    // Grows with the system font size (a fixed 48 clipped the masked token at the largest sizes).
    minHeight: 48,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: space.lg,
    color: colors.text,
    fontSize: Platform.OS === 'web' ? 16 : 15,
    fontWeight: '500',
  },
  result: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  buttons: { flexDirection: 'row', gap: space.md },
  adminLinks: { marginHorizontal: -space.lg, marginBottom: -space.lg },
  choiceRow: { gap: space.sm },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowAppIcon: { width: 40, height: 40, borderRadius: 12 },
  rowIcon: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
  about: { alignItems: 'center', gap: space.xs, paddingVertical: space.xl },
  centerText: { textAlign: 'center', marginTop: space.sm },
}));
