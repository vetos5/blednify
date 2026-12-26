import { Platform } from 'react-native';

import { cardEdge, makeStyles, radius, silverEdge, space } from '@/ui/theme';

/** Styles shared by every section of the Settings screen (cards, inputs, result lines, rows). */
export const useSettingsStyles = makeStyles((colors) => ({
  page: { flex: 1, backgroundColor: colors.bg },
  pageContent: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.lg },
  flex: { flex: 1 },
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
    overflow: 'hidden',
  },
  sectionHead: { flexDirection: 'row', paddingHorizontal: space.lg, paddingTop: space.lg },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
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
    ...silverEdge(colors),
  },
  addressFields: { gap: space.sm },
  fieldHead: { gap: space.xs },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.surface2, ...cardEdge(colors) },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 16 },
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
