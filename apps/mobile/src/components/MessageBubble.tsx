import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '../lib/i18n';
import { bodyParts, isImage, type Attachment, type ThreadMessage } from '../lib/messages';
import { openNative } from '../lib/openNative';
import { useAppTheme, type Palette } from '../lib/theme';
import { decideLoad } from '../lib/webLoad';

/** One message of the native thread (#2775): text with tappable links, pictures, files, reactions. */
export function MessageBubble({
  message,
  mine,
  sender,
  time,
  origin,
  tint,
  onAct,
}: {
  message: ThreadMessage;
  mine: boolean;
  sender: string | null;
  time: string;
  origin: string | null;
  tint: string;
  /** Long press: reactions and sharing. */
  onAct: () => void;
}) {
  const { c } = useAppTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const t = strings();
  const onColor = mine && styles.mineText;

  // A link to the product stays in the app; anything else is the phone's.
  const openLink = (url: string) => {
    const decision = origin ? decideLoad(url, true, origin) : { kind: 'external' as const };
    if (decision.kind === 'native') openNative(decision.route);
    else if (decision.kind === 'load') {
      const u = new URL(url);
      router.push({ pathname: '/web', params: { path: `${u.pathname}${u.search}` } });
    } else if (decision.kind === 'external') Linking.openURL(url).catch(() => {});
  };

  const openAttachment = (a: Attachment) =>
    router.push({ pathname: '/web', params: { path: `/api/messages/attachments/${a.id}`, title: a.filename } });

  return (
    <View style={mine ? styles.right : styles.left}>
      <Pressable
        onLongPress={message.deleted ? undefined : onAct}
        // Not one element for a screen reader: the links and files inside must
        // stay reachable. Its way to the long press is the action on the time.
        accessible={false}
        style={[styles.bubble, mine ? [styles.mine, { backgroundColor: tint }] : styles.theirs]}
      >
        {!!sender && <Text style={styles.sender}>{sender}</Text>}
        {message.deleted ? (
          <Text style={[styles.deleted, onColor]}>{t.deletedMessage}</Text>
        ) : (
          <>
            {!!message.body && (
              <Text style={[styles.body, onColor]}>
                {bodyParts(message.body).map((p, i) =>
                  p.url ? (
                    <Text key={i} accessibilityRole="link" style={styles.link} onPress={() => openLink(p.url!)}>
                      {p.text}
                    </Text>
                  ) : (
                    p.text
                  ),
                )}
              </Text>
            )}
            {message.attachments.map((a) =>
              isImage(a) && origin ? (
                <Pressable
                  key={a.id}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={a.altText || a.filename}
                  onPress={() => openAttachment(a)}
                  onLongPress={onAct}
                >
                  {/* Same cookie jar as every other request, so the route's own access check applies. */}
                  <Image source={{ uri: `${origin}/api/messages/attachments/${a.id}` }} style={styles.image} resizeMode="cover" />
                </Pressable>
              ) : (
                <Pressable
                  key={a.id}
                  accessibilityRole="link"
                  onPress={() => openAttachment(a)}
                  onLongPress={onAct}
                  style={styles.attachment}
                >
                  <Ionicons name="attach" size={16} color={mine ? '#fff' : c.muted} />
                  <Text style={[styles.attachmentText, onColor]} numberOfLines={1}>
                    {a.filename}
                  </Text>
                </Pressable>
              ),
            )}
          </>
        )}
        <Text
          style={[styles.time, mine && styles.mineTime]}
          accessibilityActions={message.deleted ? undefined : [{ name: 'longpress', label: t.react }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'longpress') onAct();
          }}
        >
          {time}
          {message.editedAt && !message.deleted ? ` · ${t.edited}` : ''}
        </Text>
      </Pressable>
      {!message.deleted && !!message.reactions?.length && (
        <Pressable accessibilityRole="button" onPress={onAct} style={styles.reactions}>
          {message.reactions.map((r) => (
            <Text key={r.emoji} style={[styles.reaction, r.mine && { borderColor: tint }]}>
              {r.emoji}
              {r.count > 1 ? ` ${r.count}` : ''}
            </Text>
          ))}
        </Pressable>
      )}
    </View>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    left: { alignItems: 'flex-start' },
    right: { alignItems: 'flex-end' },
    bubble: { maxWidth: '82%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
    mine: { borderBottomRightRadius: 4 },
    theirs: { backgroundColor: c.subtle, borderBottomLeftRadius: 4 },
    sender: { fontSize: 12, fontWeight: '700', color: c.muted },
    body: { fontSize: 15, color: c.text },
    link: { textDecorationLine: 'underline' },
    mineText: { color: '#fff' },
    deleted: { fontSize: 14, fontStyle: 'italic', color: c.muted },
    image: { width: 220, height: 160, borderRadius: 10, backgroundColor: c.border },
    attachment: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
    attachmentText: { fontSize: 14, color: c.text, textDecorationLine: 'underline', flexShrink: 1 },
    time: { fontSize: 11, color: c.muted, alignSelf: 'flex-end' },
    mineTime: { color: 'rgba(255,255,255,0.8)' },
    reactions: { flexDirection: 'row', gap: 4, marginTop: 2 },
    reaction: {
      fontSize: 13,
      color: c.text,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.bg,
      overflow: 'hidden',
    },
  });
