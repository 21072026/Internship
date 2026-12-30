import type { ErrorBoundaryProps } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

/**
 * A screen threw while rendering. Without this the installed app closes; with it
 * the person can start the screen again. It uses no provider of ours (no session,
 * no brand): the error may have come from one of them.
 */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const { c } = useAppTheme();
  const t = strings();
  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {t.crashTitle}
      </Text>
      <Text style={[styles.body, { color: c.muted }]}>{t.crashBody}</Text>
      {__DEV__ && <Text style={[styles.body, { color: c.danger }]}>{error.message}</Text>}
      <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.button}>
        <Text style={styles.buttonText}>{t.retry}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, textAlign: 'center', maxWidth: 360 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 24, borderRadius: 10, marginTop: 8, backgroundColor: '#1D4ED8' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
