import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useBrand } from '../lib/brand';
import { strings } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

/** What a list shows instead of rows: still loading, nothing there, or the load failed (with a way to ask again). */
export function ListState({ loading, failed, empty, onRetry }: { loading: boolean; failed: boolean; empty: string; onRetry: () => void }) {
  const { c } = useAppTheme();
  const { accent } = useBrand();
  const t = strings();
  if (loading) {
    return (
      <View style={styles.root}>
        <ActivityIndicator />
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <Text style={[styles.text, { color: c.muted }]}>{failed ? t.offline : empty}</Text>
      {failed && (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
          <Text style={[styles.retryText, { color: accent }]}>{t.retry}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Rows are on screen but the last refresh failed: they may be old, and a tap asks again. */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  const { c } = useAppTheme();
  const { accent } = useBrand();
  const t = strings();
  return (
    <Pressable accessibilityRole="button" onPress={onRetry} style={[styles.notice, { backgroundColor: c.highlight }]}>
      <Text style={[styles.noticeText, { color: c.text }]}>{t.offline}</Text>
      <Text style={[styles.retryText, { color: accent }]}>{t.retry}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  text: { textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  retryText: { fontWeight: '600' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 8 },
  noticeText: { flex: 1, fontSize: 13 },
});
