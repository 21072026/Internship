import { Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { strings } from '../lib/i18n';
import { REACTIONS, type ThreadMessage } from '../lib/messages';
import { useAppTheme } from '../lib/theme';

/**
 * What a long press on a message offers (#2775): the web's five reactions, and
 * the phone's share sheet for the text, which is where "copy" lives. Tapping
 * the reaction already given takes it back — the server's own toggle.
 */
export function MessageActions({
  message,
  onClose,
  onReact,
}: {
  message: ThreadMessage | null;
  onClose: () => void;
  onReact: (messageId: string, emoji: string) => void;
}) {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const t = strings();
  if (!message) return null;
  const mine = message.reactions?.find((r) => r.mine)?.emoji;

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t.close} accessibilityRole="button" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.row}>
          {REACTIONS.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`${t.react} ${emoji}`}
              accessibilityState={{ selected: emoji === mine }}
              onPress={() => {
                onReact(message.id, emoji);
                onClose();
              }}
              style={[styles.emoji, emoji === mine && { backgroundColor: c.subtle }]}
            >
              <Text style={styles.emojiText}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
        {!!message.body && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              Share.share({ message: message.body }).catch(() => {});
            }}
            style={[styles.action, { borderTopColor: c.border }]}
          >
            <Text style={{ color: c.text, fontSize: 16 }}>{t.share}</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { paddingTop: 12, paddingHorizontal: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8 },
  emoji: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 26 },
  action: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
});
