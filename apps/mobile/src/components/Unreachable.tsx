import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAppTheme } from '../lib/theme';

/**
 * The app could not reach the product's host at launch, so it does not know
 * whether the person is signed in. It says so and offers to try again; it asks
 * by itself when the app comes back to the foreground, which is what happens
 * after somebody turns the network back on in the phone's settings.
 */
export function Unreachable() {
  const { product, retry, clearProduct, canSwitchProduct } = useSession();
  const { c } = useAppTheme();
  const t = strings();

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void retry();
    });
    return () => sub.remove();
  }, [retry]);

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <Ionicons name="cloud-offline-outline" size={44} color={c.muted} />
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {t.unreachableTitle}
      </Text>
      <Text style={[styles.body, { color: c.muted }]}>{t.unreachableBody}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={[styles.button, { backgroundColor: product?.color ?? '#1D4ED8' }]}
      >
        <Text style={styles.buttonText}>{t.retry}</Text>
      </Pressable>
      {canSwitchProduct && (
        <Pressable accessibilityRole="button" onPress={() => void clearProduct()} style={styles.link}>
          <Text style={{ color: c.muted }}>{t.otherProduct}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, textAlign: 'center', maxWidth: 360 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 24, borderRadius: 10, marginTop: 8 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
});
