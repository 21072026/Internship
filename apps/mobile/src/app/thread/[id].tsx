import Ionicons from '@expo/vector-icons/Ionicons';
import * as Notifications from 'expo-notifications';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AttachMenu, AttachedFiles } from '../../components/AttachFiles';
import { MessageActions } from '../../components/MessageActions';
import { MessageBubble } from '../../components/MessageBubble';
import { apiGet, apiPost, HttpError, SessionLostError } from '../../lib/api';
import { sendWithFiles } from '../../lib/attachmentDevice';
import { addFiles, type PickedFile, type Refusal } from '../../lib/attachments';
import { deviceLocale, strings } from '../../lib/i18n';
import {
  keepDraft,
  MAX_BODY,
  mergeNewest,
  prependOlder,
  readDraft,
  sendableBody,
  senderName,
  THREAD_POLL_MS,
  threadChanged,
  threadTitle,
  type Thread,
  type ThreadMessage,
} from '../../lib/messages';
import { nativeRouteFor } from '../../lib/nativeRoutes';
import { pushData } from '../../lib/push';
import { setOpenThread } from '../../lib/pushDevice';
import { APP_ENV, useSession } from '../../lib/session';
import { useAppTheme, type Palette } from '../../lib/theme';
import { useUnread } from '../../lib/unread';

// A crash stays on this screen; the rest of the app keeps running.
export { CrashScreen as ErrorBoundary } from '../../components/CrashScreen';

// Native thread (#2775). Reads GET /api/messages?conversationId= — which is
// also what marks the thread read, exactly as opening it on the web does — and
// sends with a JSON POST to /api/messages. While the screen is open and the app
// is in the foreground it asks again every few seconds, and at once when a push
// for this thread arrives (#2775).
export default function ThreadScreen() {
  const { c } = useAppTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { origin, user, product, sessionEnded } = useSession();
  const { refresh: refreshBadges } = useUnread();
  const insets = useSafeAreaInsets();
  const t = strings();
  const [thread, setThread] = useState<Thread | null>(null);
  const [failure, setFailure] = useState<'offline' | 'gone' | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [acting, setActing] = useState<ThreadMessage | null>(null);
  const me = user?.id ?? '';
  const [draft, setDraftState] = useState(() => readDraft(me, id));
  const setDraft = (text: string) => {
    setDraftState(text);
    keepDraft(me, id, text);
  };
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [refused, setRefused] = useState<Refusal | 'unreadable' | null>(null);
  const [attaching, setAttaching] = useState(false);
  const messagesRef = useRef<ThreadMessage[]>([]);
  const loaded = useRef(false);
  const asked = useRef(0);
  const cursor = useRef<string | null>(null);
  const olderBusy = useRef(false);

  // The keyboard pushes the composer up (#2775). The app draws edge to edge, so
  // Android no longer shrinks the window for the keyboard and React Native's own
  // KeyboardAvoidingView does nothing there; this spacer follows the keyboard's
  // real height, frame by frame, on both platforms. The composer already pads
  // itself for the home indicator, which the keyboard covers.
  const keyboard = useReanimatedKeyboardAnimation();
  const keyboardSpacer = useAnimatedStyle(() => ({
    height: Math.max(0, -keyboard.height.value - insets.bottom),
  }));

  // Only the answer to the latest request counts: a slow poll that left before
  // a message was sent must not take that message off the screen again.
  const load = useCallback(async () => {
    if (!origin || !id) return;
    const turn = ++asked.current;
    try {
      const next = await apiGet<Thread>(origin, `/api/messages?conversationId=${encodeURIComponent(id)}`);
      if (turn !== asked.current) return;
      const merged = mergeNewest(messagesRef.current, next.messages, next.hasMore === true);
      // Older pages still on screen keep their own cursor.
      if (merged.length === next.messages.length) cursor.current = next.nextCursor ?? null;
      if (!loaded.current || threadChanged(messagesRef.current, merged)) {
        loaded.current = true;
        messagesRef.current = merged;
        setThread({ ...next, messages: merged });
        refreshBadges();
      }
      setFailure(null);
    } catch (e) {
      if (turn !== asked.current) return;
      if (e instanceof SessionLostError) sessionEnded();
      else setFailure(e instanceof HttpError && (e.status === 403 || e.status === 404) ? 'gone' : 'offline');
    }
  }, [origin, id, sessionEnded, refreshBadges]);

  const loadOlder = async () => {
    const before = cursor.current;
    if (!origin || !id || !before || olderBusy.current) return;
    olderBusy.current = true;
    setLoadingOlder(true);
    try {
      const page = await apiGet<Pick<Thread, 'messages' | 'nextCursor'>>(
        origin,
        `/api/messages?conversationId=${encodeURIComponent(id)}&before=${encodeURIComponent(before)}`,
      );
      if (cursor.current !== before) return;
      cursor.current = page.nextCursor ?? null;
      messagesRef.current = prependOlder(messagesRef.current, page.messages);
      setThread((cur) => cur && { ...cur, messages: messagesRef.current });
    } catch (e) {
      // The next scroll to the top asks again.
      if (e instanceof SessionLostError) sessionEnded();
    } finally {
      olderBusy.current = false;
      setLoadingOlder(false);
    }
  };

  // Polls only while the thread is on display and the app is in the
  // foreground: reading a thread is what marks it read, so one lying under
  // another screen must not ask. A thread that is gone is not asked for again.
  const gone = failure === 'gone';
  useFocusEffect(
    useCallback(() => {
      if (gone) return;
      void load();
      let timer: ReturnType<typeof setInterval> | null = setInterval(load, THREAD_POLL_MS);
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          void load();
          if (!timer) timer = setInterval(load, THREAD_POLL_MS);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      });
      return () => {
        if (timer) clearInterval(timer);
        sub.remove();
      };
    }, [load, gone]),
  );

  // While this thread is on screen a push for it shows no banner (pushDevice.ts)
  // and reloads the thread instead of waiting for the next poll.
  useFocusEffect(
    useCallback(() => {
      setOpenThread(typeof id === 'string' ? id : null);
      return () => setOpenThread(null);
    }, [id]),
  );
  useEffect(() => {
    const host = product?.hosts[APP_ENV] ?? null;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const data = pushData(n.request.content.data);
      const route = nativeRouteFor(data.url);
      if (data.host === host && route?.kind === 'thread' && route.id === id) void load();
    });
    return () => sub.remove();
  }, [product, id, load]);

  const send = async () => {
    const body = sendableBody(draft);
    if (!origin || !id || (!body && files.length === 0) || sending) return;
    setSending(true);
    setSendError(false);
    setRefused(null);
    try {
      if (files.length > 0) {
        await sendWithFiles(origin, id, body ?? '', files);
        setFiles([]);
      } else {
        await apiPost(origin, '/api/messages', { conversationId: id, body });
      }
      // The field stays open while sending; what was typed meanwhile stays.
      if (sendableBody(draftRef.current) === body) setDraft('');
      await load();
    } catch (e) {
      if (e instanceof SessionLostError) sessionEnded();
      else setSendError(true);
    } finally {
      setSending(false);
    }
  };

  const react = async (messageId: string, emoji: string) => {
    if (!origin) return;
    try {
      await apiPost(origin, `/api/messages/${encodeURIComponent(messageId)}/reactions`, { emoji });
      await load();
    } catch (e) {
      if (e instanceof SessionLostError) sessionEnded();
      else setFailure('offline');
    }
  };

  const attach = (picked: PickedFile[]) => {
    const next = addFiles(files, picked);
    setFiles(next.files);
    setRefused(next.refused);
  };
  const canSend = !sending && (!!sendableBody(draft) || files.length > 0);

  const tint = product?.color ?? '#1D4ED8';
  const fmt = new Intl.DateTimeFormat(deviceLocale(), { dateStyle: 'short', timeStyle: 'short' });

  // Opened from the inbox, the row hands its name over; opened from a link in a
  // web page or a notification, the thread names itself once it has loaded.
  const title = typeof name === 'string' && name ? name : thread ? threadTitle(thread, me, t.teamRoom) : '';
  const header = <Stack.Screen options={{ headerShown: true, title }} />;

  if (!thread) {
    return (
      <View style={styles.center}>
        {header}
        {failure === null ? (
          <ActivityIndicator />
        ) : (
          <>
            <Text style={styles.muted}>{failure === 'gone' ? t.threadGone : t.offline}</Text>
            {failure === 'offline' && (
              <Pressable accessibilityRole="button" onPress={() => void load()} style={[styles.retry, { backgroundColor: tint }]}>
                <Text style={styles.retryText}>{t.retry}</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
    );
  }

  // Newest at the bottom: an inverted list keeps the latest message in view.
  const items = [...thread.messages].reverse();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <FlatList
        inverted
        data={items}
        keyExtractor={(m) => m.id}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 12, gap: 8 }}
        ListEmptyComponent={
          <View style={[styles.center, { transform: [{ scaleY: -1 }] }]}>
            <Text style={styles.muted}>{t.emptyThread}</Text>
          </View>
        }
        onEndReached={() => void loadOlder()}
        onEndReachedThreshold={0.5}
        ListFooterComponent={loadingOlder ? <ActivityIndicator style={{ padding: 12 }} /> : undefined}
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            mine={item.senderId === me}
            sender={item.senderId === me ? null : senderName(thread, item.senderId)}
            time={fmt.format(new Date(item.createdAt))}
            origin={origin}
            tint={tint}
            onAct={() => setActing(item)}
          />
        )}
      />
      {failure === 'offline' && (
        <Text style={styles.banner} accessibilityLiveRegion="polite">
          {t.notUpdating}
        </Text>
      )}
      <AttachMenu open={attaching} onClose={() => setAttaching(false)} onPicked={attach} onFailed={() => setRefused('unreadable')} />
      <MessageActions message={acting} onClose={() => setActing(null)} onReact={react} />

      {thread.canPost === false ? (
        <Text style={[styles.readOnly, { paddingBottom: insets.bottom + 12 }]}>{t.readOnlyThread}</Text>
      ) : (
        <View style={[styles.composer, { paddingBottom: insets.bottom + 8 }]}>
          {sendError && <Text style={styles.error}>{t.sendFailed}</Text>}
          {refused && <Text style={styles.error}>{refused === 'unreadable' ? t.openFailed : t.refused[refused]}</Text>}
          <AttachedFiles files={files} disabled={sending} onRemove={(uri) => setFiles((cur) => cur.filter((f) => f.uri !== uri))} />
          <View style={styles.composerRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.attach}
              hitSlop={4}
              disabled={sending}
              onPress={() => {
                Keyboard.dismiss();
                setAttaching(true);
              }}
              style={styles.attachButton}
            >
              <Ionicons name="attach" size={24} color={c.muted} />
            </Pressable>
            <TextInput
              style={styles.input}
              placeholder={t.typeMessage}
              placeholderTextColor={c.faint}
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={MAX_BODY}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.send}
              hitSlop={6}
              onPress={send}
              disabled={!canSend}
              style={[styles.sendButton, { backgroundColor: tint, opacity: canSend ? 1 : 0.5 }]}
            >
              {sending ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={18} color="#fff" />}
            </Pressable>
          </View>
        </View>
      )}
      <Animated.View style={keyboardSpacer} />
    </View>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 10 },
  retryText: { color: '#fff', fontWeight: '700' },
  muted: { color: c.muted, textAlign: 'center' },
  banner: { textAlign: 'center', color: c.muted, fontSize: 13, paddingVertical: 6, backgroundColor: c.subtle },
  readOnly: { textAlign: 'center', color: c.muted, paddingTop: 12, paddingHorizontal: 16 },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
    paddingHorizontal: 10,
    paddingTop: 8,
    backgroundColor: c.bg,
    gap: 4,
  },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: c.inputBorder,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 15,
    color: c.text,
  },
  attachButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  sendButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  error: { color: c.danger, fontSize: 13 },
});
