import { StyleSheet } from 'react-native';

import { MinTouchTarget, Palette, Radius } from '@/constants/palette';

export const panelStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  tabBackground: { backgroundColor: Palette.canvas },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, paddingBottom: 28, gap: 18 },
  header: { gap: 5 },
  title: { fontSize: 30, fontWeight: '800', color: Palette.text, letterSpacing: -0.6 },
  section: { fontSize: 19, fontWeight: '700', color: Palette.text },
  body: { fontSize: 14, lineHeight: 20, color: Palette.textSecondary },
  label: { fontSize: 14, fontWeight: '700', color: Palette.text },
  card: { borderWidth: 1, borderColor: Palette.border, borderRadius: 18, padding: 16, gap: 12, backgroundColor: Palette.background },
  input: { minHeight: MinTouchTarget, paddingHorizontal: 12, paddingVertical: 10, borderColor: Palette.border,
    borderWidth: 1, borderRadius: Radius.control, backgroundColor: Palette.surface, color: Palette.text, fontSize: 15 },
  primary: { minHeight: MinTouchTarget, justifyContent: 'center', alignItems: 'center', padding: 12,
    borderRadius: Radius.control, backgroundColor: Palette.navy },
  primaryText: { color: Palette.navyText, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  secondary: { minHeight: MinTouchTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12,
    paddingVertical: 10, borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control },
  secondaryText: { color: Palette.teal, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  link: { color: Palette.teal, fontSize: 14, fontWeight: '700', paddingVertical: 12 },
  disabled: { opacity: 0.5 },
  error: { color: Palette.danger, fontSize: 14, lineHeight: 20 },
  success: { color: Palette.teal, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { alignSelf: 'flex-start', borderRadius: Radius.pill, backgroundColor: Palette.tealSoft, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { color: Palette.teal, fontSize: 12, fontWeight: '700' },
});
