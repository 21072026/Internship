import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { apiGet, apiPost, SessionLostError } from '../../lib/api';
import { useBrand } from '../../lib/brand';
import { deviceLocale, strings } from '../../lib/i18n';
import { isToday, upcoming, type Meeting, type Rsvp } from '../../lib/meetings';
import { homeShortcuts, menuIcon } from '../../lib/menu';
import { hasMeetings, roleHome } from '../../lib/roleHome';
import { useSession } from '../../lib/session';
import { useAppTheme, type Palette } from '../../lib/theme';
import { isLate, type TodoList } from '../../lib/todos';
import { useMenu } from '../../lib/useMenu';
import { useUnread } from '../../lib/unread';

// A crash stays on this screen; the rest of the app keeps running.
export { CrashScreen as ErrorBoundary } from '../../components/CrashScreen';

type IconName = keyof typeof Ionicons.glyphMap;

// Native home (#2775): what today asks of the person — unread messages, open
// to-dos, the next meetings — and the first entries of their web sidebar.
export default function HomeTab() {
  const { c } = useAppTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { user, origin, sessionEnded } = useSession();
  const { tint, accent } = useBrand();
  const unread = useUnread();
  const { menu, reload: reloadMenu } = useMenu();
  const t = strings();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [todos, setTodos] = useState<{ open: number; late: number } | null>(null);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [answerFailed, setAnswerFailed] = useState(false);
  const firstName = (user?.name ?? '').split(' ')[0] || user?.email || '';
  const withMeetings = hasMeetings(user?.role);

  const load = useCallback(async () => {
    if (!origin) return;
    // Each part stands on its own: one that fails leaves the others alone.
    const results = await Promise.allSettled([
      apiGet<TodoList>(origin, '/api/todos').then((l) => {
        const open = l.todos.filter((x) => !x.done);
        setTodos({ open: open.length, late: open.filter((x) => isLate(x)).length });
      }),
      withMeetings
        ? apiGet<{ meetings: Meeting[] }>(origin, '/api/meetings').then((r) => setMeetings(upcoming(r.meetings, Date.now())))
        : Promise.resolve(),
    ]);
    const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    if (errors.some((e) => e instanceof SessionLostError)) sessionEnded();
    else setStale(errors.length > 0);
    setRefreshing(false);
  }, [origin, withMeetings, sessionEnded]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const answer = async (m: Meeting, response: 'yes' | 'no') => {
    if (!origin || answering) return;
    setAnswering(m.id);
    setAnswerFailed(false);
    try {
      const { rsvp } = await apiPost<{ rsvp: Rsvp }>(origin, '/api/rsvp', { token: m.rsvpToken, response });
      setMeetings((cur) => cur && cur.map((x) => (x.id === m.id ? { ...x, rsvp } : x)));
    } catch (e) {
      if (e instanceof SessionLostError) sessionEnded();
      else setAnswerFailed(true);
    } finally {
      setAnswering(null);
    }
  };

  const open = (path: string, title: string) => router.push({ pathname: '/web', params: { path, title } });
  const now = new Date();
  const time = new Intl.DateTimeFormat(deviceLocale(), { timeStyle: 'short' });
  const full = new Intl.DateTimeFormat(deviceLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const when = (iso: string) => (isToday(iso, now) ? `${t.todos.today}, ${time.format(new Date(iso))}` : full.format(new Date(iso)));

  const counts: { icon: IconName; label: string; value: number | null; note?: string; to: '/messages' | '/todos' | '/notifications' }[] = [
    { icon: 'chatbubbles', label: t.home.unread, value: unread.messages, to: '/messages' },
    {
      icon: 'checkbox',
      label: t.tabs.todos,
      value: todos?.open ?? null,
      note: todos?.late ? t.home.late.replace('{n}', String(todos.late)) : undefined,
      to: '/todos',
    },
    { icon: 'notifications', label: t.notifications, value: unread.notifications, to: '/notifications' },
  ];
  // Until the menu has loaded (or for a role without one) the dashboard is the way in.
  const shortcuts = homeShortcuts(menu ?? [], { href: roleHome(user?.role), label: t.openOnWeb });

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            unread.refresh();
            reloadMenu();
            void load();
          }}
        />
      }
    >
      <Text style={styles.hello} accessibilityRole="header">
        {t.hello.replace('{name}', firstName)}
      </Text>
      {stale && <Text style={styles.muted}>{t.notCurrent}</Text>}

      <View style={styles.counts}>
        {counts.map((x) => (
          <Pressable
            key={x.to}
            accessibilityRole="button"
            accessibilityLabel={[`${x.label}: ${x.value ?? '–'}`, x.note].filter(Boolean).join(', ')}
            onPress={() => router.navigate(x.to)}
            style={({ pressed }) => [styles.count, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Ionicons name={x.icon} size={20} color={accent} />
            <Text style={styles.countValue}>{x.value ?? '–'}</Text>
            <Text style={styles.countLabel} numberOfLines={2}>
              {x.label}
            </Text>
            {!!x.note && <Text style={styles.late}>{x.note}</Text>}
          </Pressable>
        ))}
      </View>

      {withMeetings && meetings !== null && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {t.home.meetings}
          </Text>
          {meetings.length === 0 && <Text style={styles.muted}>{t.home.noMeetings}</Text>}
          {meetings.map((m) => (
            <View key={m.id} style={styles.meeting}>
              <View style={styles.meetingLine}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.meetingWhen}>{when(m.scheduledAt!)}</Text>
                  <Text style={styles.meetingTitle}>{m.title}</Text>
                  {/* The other side of the pair: a mentee's own name tells them nothing. */}
                  {!!m.relation && m.relation.mentee.id !== user?.id && <Text style={styles.muted}>{m.relation.mentee.fullName}</Text>}
                </View>
                {!!m.meetLink && /^https?:/i.test(m.meetLink) && (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`${t.home.join}: ${m.title}`}
                    onPress={() => Linking.openURL(m.meetLink!).catch(() => {})}
                    style={[styles.join, { backgroundColor: tint }]}
                  >
                    <Text style={styles.joinText}>{t.home.join}</Text>
                  </Pressable>
                )}
              </View>
              {!!m.rsvpToken && (
                <View style={styles.answers}>
                  {(['yes', 'no'] as const).map((r) => {
                    const chosen = m.rsvp === (r === 'yes' ? 'ACCEPTED' : 'DECLINED');
                    return (
                      <Pressable
                        key={r}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chosen, disabled: answering !== null }}
                        disabled={answering !== null}
                        onPress={() => void answer(m, r)}
                        style={[styles.answer, chosen && { borderColor: accent }, { opacity: answering === m.id ? 0.5 : 1 }]}
                      >
                        {chosen && <Ionicons name="checkmark" size={16} color={accent} />}
                        <Text style={styles.answerText}>{r === 'yes' ? t.home.attend : t.home.decline}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          ))}
          {answerFailed && (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {t.todos.notSaved}
            </Text>
          )}
        </View>
      )}

      <View style={[styles.section, styles.grid]}>
        {shortcuts.map((s) => (
          <Pressable
            key={s.href}
            accessibilityRole="button"
            onPress={() => open(s.href, s.label)}
            style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Ionicons name={menuIcon(s.key) as IconName} size={24} color={accent} />
            <Text style={styles.tileText}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    body: { padding: 16, gap: 12 },
    hello: { fontSize: 26, fontWeight: '800', color: c.text },
    muted: { color: c.muted, fontSize: 14 },
    error: { color: c.danger },
    counts: { flexDirection: 'row', gap: 10 },
    count: { flex: 1, borderRadius: 14, padding: 12, gap: 2, backgroundColor: c.subtle },
    countValue: { fontSize: 24, fontWeight: '800', color: c.text },
    countLabel: { fontSize: 13, color: c.text },
    late: { fontSize: 12, fontWeight: '700', color: c.danger },
    section: { marginTop: 8, gap: 8 },
    sectionTitle: { fontSize: 17, fontWeight: '700', color: c.text },
    meeting: { borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, gap: 10, backgroundColor: c.card },
    meetingLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    meetingWhen: { fontSize: 13, fontWeight: '700', color: c.muted },
    meetingTitle: { fontSize: 16, fontWeight: '600', color: c.text },
    join: { minHeight: 44, justifyContent: 'center', borderRadius: 10, paddingHorizontal: 18 },
    joinText: { color: '#fff', fontWeight: '700' },
    answers: { flexDirection: 'row', gap: 8 },
    answer: {
      flex: 1,
      minHeight: 44,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
    },
    answerText: { color: c.text, fontWeight: '600' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { width: '48%', borderRadius: 14, padding: 16, gap: 8, backgroundColor: c.subtle },
    tileText: { fontWeight: '600', color: c.text },
  });
