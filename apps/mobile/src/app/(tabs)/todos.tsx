import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { apiGet, apiPatch, apiPost, SessionLostError } from '../../lib/api';
import { useBrand } from '../../lib/brand';
import { deviceLocale, strings } from '../../lib/i18n';
import { FULL_TODOS_PATH } from '../../lib/nativeRoutes';
import { useSession } from '../../lib/session';
import { useAppTheme, type Palette } from '../../lib/theme';
import { daysUntil, isLate, MAX_TITLE, newTitle, sections, todoTitle, withDone, type Todo, type TodoList } from '../../lib/todos';

// A crash stays on this screen; the rest of the app keeps running.
export { CrashScreen as ErrorBoundary } from '../../components/CrashScreen';

type Row = Todo & { take?: boolean };

// Native to-dos (#2775): the person's own list from GET /api/todos — see it,
// tick it, add a line, take an open project goal. The rest of the web page (the
// team view, dates, the archive) is one tap away in the header.
export default function TodosTab() {
  const { c } = useAppTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { origin, user, sessionEnded } = useSession();
  const t = strings();
  const [list, setList] = useState<TodoList | null>(null);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const asked = useRef(0);
  const { tint, accent } = useBrand();

  const load = useCallback(async () => {
    if (!origin) return;
    const turn = ++asked.current;
    try {
      const next = await apiGet<TodoList>(origin, '/api/todos');
      if (turn !== asked.current) return;
      setList(next);
      setFailed(false);
    } catch (e) {
      if (e instanceof SessionLostError) sessionEnded();
      else if (turn === asked.current) setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [origin, sessionEnded]);

  useFocusEffect(
    useCallback(() => {
      setActionFailed(false);
      void load();
    }, [load]),
  );

  /** A change to one row: shown at once by the caller, undone by `undo` when the server refuses. */
  const change = async (id: string, body: object, undo?: () => void) => {
    if (!origin || busy.has(id)) return;
    // A list asked for before this change would show the old state again.
    asked.current++;
    setBusy((b) => new Set(b).add(id));
    setActionFailed(false);
    try {
      await apiPatch(origin, `/api/project-tasks/${encodeURIComponent(id)}`, body);
    } catch (e) {
      if (e instanceof SessionLostError) return sessionEnded();
      undo?.();
      setActionFailed(true);
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(id);
        return next;
      });
    }
  };

  const toggle = (todo: Todo) => {
    if (busy.has(todo.id)) return;
    const done = !todo.done;
    setList((l) => l && withDone(l, todo.id, done));
    void change(todo.id, { done }, () => setList((l) => l && withDone(l, todo.id, !done)));
  };

  const take = async (todo: Todo) => {
    await change(todo.id, { assigneeId: user?.id });
    await load();
  };

  const add = async () => {
    const text = newTitle(title);
    if (!origin || !text || adding) return;
    setAdding(true);
    setActionFailed(false);
    try {
      await apiPost(origin, '/api/todos', { title: text });
      setTitle('');
      await load();
    } catch (e) {
      if (e instanceof SessionLostError) sessionEnded();
      else setActionFailed(true);
    } finally {
      setAdding(false);
    }
  };

  const header = (
    <Tabs.Screen
      options={{
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.todos.fullView}
            hitSlop={12}
            onPress={() => router.push({ pathname: '/web', params: { path: FULL_TODOS_PATH, title: t.tabs.todos } })}
            style={{ paddingHorizontal: 16 }}
          >
            <Ionicons name="open-outline" size={22} color={accent} />
          </Pressable>
        ),
      }}
    />
  );

  if (!list) {
    return (
      <View style={styles.center}>
        {header}
        {failed ? (
          <>
            <Text style={styles.muted}>{t.offline}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={[styles.button, { backgroundColor: tint }]}>
              <Text style={styles.buttonText}>{t.retry}</Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  }

  const { active, done } = sections(list);
  const data: { key: string; title: string; data: Row[] }[] = [
    { key: 'active', title: '', data: active },
    { key: 'open', title: t.todos.open, data: list.open.map((o) => ({ ...o, take: true })) },
    { key: 'done', title: t.todos.done, data: done },
  ].filter((s) => s.data.length > 0);

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={90} style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <SectionList
        sections={data}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
        ListHeaderComponent={
          failed || actionFailed ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {failed ? t.notCurrent : t.todos.notSaved}
            </Text>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.muted}>{t.todos.empty}</Text>
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text style={styles.section} accessibilityRole="header">
              {section.title}
            </Text>
          ) : null
        }
        renderItem={({ item }) => <TodoRow row={item} styles={styles} tint={accent} busy={busy.has(item.id)} onToggle={() => toggle(item)} onTake={() => void take(item)} />}
      />
      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          placeholder={t.todos.add}
          placeholderTextColor={c.muted}
          accessibilityLabel={t.todos.add}
          value={title}
          onChangeText={setTitle}
          maxLength={MAX_TITLE}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={() => void add()}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.todos.add}
          hitSlop={6}
          disabled={adding || !newTitle(title)}
          onPress={() => void add()}
          style={[styles.addButton, { backgroundColor: tint, opacity: adding || !newTitle(title) ? 0.5 : 1 }]}
        >
          {adding ? <ActivityIndicator color="#fff" /> : <Ionicons name="add" size={24} color="#fff" />}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function TodoRow({
  row,
  styles,
  tint,
  busy,
  onToggle,
  onTake,
}: {
  row: Row;
  styles: ReturnType<typeof makeStyles>;
  tint: string;
  busy: boolean;
  onToggle: () => void;
  onTake: () => void;
}) {
  const { c } = useAppTheme();
  const t = strings();
  const title = todoTitle(row, deviceLocale());
  const late = isLate(row);
  const days = daysUntil(row.dueDate);
  // The stored value is a day in its UTC parts, so it is printed in UTC.
  const due =
    days === null
      ? null
      : days === 0
        ? t.todos.today
        : new Intl.DateTimeFormat(deviceLocale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.dueDate!));
  const meta = [row.project?.name, row.author?.fullName].filter(Boolean).join(' · ');

  const text = (
    <View style={{ flex: 1 }}>
      <Text style={[styles.title, row.done && styles.titleDone]}>{title}</Text>
      {(!!due || !!meta) && (
        <Text style={styles.meta}>
          {!!due && <Text style={late && styles.late}>{late ? t.todos.late.replace('{date}', due) : due}</Text>}
          {!!due && !!meta && ' · '}
          {meta}
        </Text>
      )}
    </View>
  );

  if (row.take) {
    return (
      <View style={styles.row}>
        {text}
        <Pressable accessibilityRole="button" accessibilityLabel={`${t.todos.take}: ${title}`} disabled={busy} onPress={onTake} style={[styles.take, { borderColor: tint }]}>
          <Text style={{ color: c.text, fontWeight: '600' }}>{t.todos.take}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: row.done, disabled: !row.canCheck, busy }}
      disabled={!row.canCheck}
      onPress={onToggle}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={row.done ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={row.done ? tint : c.muted} />
      {text}
    </Pressable>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
    muted: { color: c.muted, textAlign: 'center' },
    error: { color: c.danger, textAlign: 'center', padding: 10 },
    button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 10 },
    buttonText: { color: '#fff', fontWeight: '700' },
    section: { color: c.muted, fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 52,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    title: { color: c.text, fontSize: 16 },
    titleDone: { color: c.muted, textDecorationLine: 'line-through' },
    meta: { color: c.muted, fontSize: 13, marginTop: 2 },
    late: { color: c.danger, fontWeight: '600' },
    take: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
    composer: {
      flexDirection: 'row',
      gap: 8,
      padding: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    input: {
      flex: 1,
      minHeight: 44,
      borderWidth: 1,
      borderColor: c.inputBorder,
      borderRadius: 22,
      paddingHorizontal: 16,
      fontSize: 16,
      color: c.text,
    },
    addButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  });
