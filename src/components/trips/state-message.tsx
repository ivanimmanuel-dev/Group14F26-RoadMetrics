import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { MinTouchTarget, Palette, Radius } from '@/constants/palette';

export function LoadingMessage({ label }: { label: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={Palette.teal} />
      <Text style={styles.body}>{label}</Text>
    </View>
  );
}

type StateMessageProps = {
  title: string;
  message: string;
  isError?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
};

export function StateMessage({ title, message, isError, actionLabel, onAction, actionDisabled }: StateMessageProps) {
  return (
    <View accessibilityRole={isError ? 'alert' : undefined} style={[styles.card, isError && styles.errorCard]}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.body}>{message}</Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          disabled={actionDisabled}
          onPress={onAction}
          style={[styles.button, actionDisabled && styles.disabled]}>
          <Text style={styles.buttonText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', gap: 12, paddingVertical: 32 },
  card: { backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 20, gap: 10 },
  errorCard: { backgroundColor: Palette.dangerSoft },
  title: { fontSize: 18, fontWeight: '700', color: Palette.text },
  body: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary },
  button: {
    minHeight: MinTouchTarget,
    borderRadius: Radius.control,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  buttonText: { color: Palette.navyText, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
