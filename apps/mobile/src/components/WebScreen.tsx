import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { SessionLostError } from '../lib/api';
import { openBytes, openDownload } from '../lib/attachmentDevice';
import { restoreSession } from '../lib/authClient';
import { useSession } from '../lib/session';
import { strings } from '../lib/i18n';
import { NAV_HOOK_JS, parseOpenMessage, type NativeRoute } from '../lib/nativeRoutes';
import { openNative } from '../lib/openNative';
import { FILE_HOOK_JS, isPrintMessage, parsePageFile } from '../lib/pageFiles';
import { isSameOrigin } from '../lib/products';
import { useAppTheme } from '../lib/theme';
import { afterCrash, decideLoad, downloadPath, isGatewayError, resumableUrl } from '../lib/webLoad';
import { AFTER_LOAD_JS, parsePageMeta, pageTitle, type PageMeta } from '../lib/webMeta';

/**
 * The hybrid half of the app (#2775): a page of the chosen product's web app,
 * signed in through the same OS cookie jar the native screens use. Used for
 * every surface that is not native yet, and for the long tail (admin, pipeline
 * board, analytics) that stays on the web on purpose.
 *
 * Rules:
 *  - it never leaves the product's origin — any other URL goes to the system
 *    browser, because this view carries the product's session
 *    (lib/webLoad.ts); a frame inside a page, such as the video call, is part
 *    of that page and stays;
 *  - a load that fails, a server that is restarting (502/503/504) or a web view
 *    the phone killed to free memory comes back to the page the person was on;
 *  - it notices a lost session (the page lands on /auth/signin) and hands
 *    control back to the native sign-in instead of showing the web form;
 *  - the page knows it is inside the app (the User-Agent marker; see
 *    lib/webMeta.ts): it drops its own top bar and drawer, and tells the app
 *    its title and colours, which `onMeta` hands to the native header;
 *  - a way into messages or notifications opens the NATIVE screen, however the
 *    page took it — a link, a "send message" button, a redirect
 *    (lib/nativeRoutes.ts). The web view steps back to where it was, or, when
 *    it has nothing to step back to and `replaceable` says it is a screen of
 *    its own, gives its place to the native one.
 */
export function WebScreen({
  path,
  onMeta,
  replaceable = false,
}: {
  path: string;
  onMeta?: (meta: PageMeta) => void;
  replaceable?: boolean;
}) {
  const { origin, product, sessionEnded } = useSession();
  const { c } = useAppTheme();
  const t = strings();
  // react-native-webview 14 declares `WebView<P = undefined>` and types its
  // props as `WebViewProps & P`, so a bare `WebView` has `never` props and the
  // ref alone fails the whole element. `object` adds nothing to the props.
  const ref = useRef<WebView<object>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const canGoBackRef = useRef(false);
  const loadedRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const renewing = useRef(false);
  const renewed = useRef(false);

  // What the web view shows: a new `key` builds a new one, at `uri`.
  const [view, setView] = useState({ key: 0, uri: `${origin}${path}` });
  const lastUrl = useRef<string | null>(null);
  const lastCrash = useRef<number | null>(null);

  const rebuild = useCallback(
    (url: string | null) => {
      loadedRef.current = false;
      canGoBackRef.current = false;
      setCanGoBack(false);
      setFailed(false);
      setView((v) => ({ key: v.key + 1, uri: url ?? `${origin}${path}` }));
    },
    [origin, path],
  );

  // One file at a time: a second tap while the first is on its way does nothing.
  const opening = useRef(false);
  const openFile = useCallback(
    async (open: () => Promise<boolean>) => {
      if (opening.current) return;
      opening.current = true;
      try {
        if (!(await open())) Alert.alert(t.noViewer);
      } catch (e) {
        if (e instanceof SessionLostError) sessionEnded();
        else Alert.alert(t.openFailed);
      } finally {
        opening.current = false;
      }
    },
    [t, sessionEnded],
  );
  const onDownload = (url: string) => {
    const file = origin ? downloadPath(url, origin) : null;
    if (origin && file) void openFile(() => openDownload(origin, file));
  };

  // The phone kills a background web view to free memory. Left alone it is a
  // white page (iOS) or a dead one (Android) until the app is restarted.
  const onProcessGone = useCallback(() => {
    const now = Date.now();
    const next = afterCrash(lastCrash.current, now);
    lastCrash.current = now;
    if (next === 'rebuild') rebuild(lastUrl.current);
    else setFailed(true);
  }, [rebuild]);

  // Android's back button walks the page history before leaving the screen —
  // only while this screen is the one on display: a tab's web view stays
  // mounted behind the other tabs and the screens pushed over it.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!canGoBack) return false;
        ref.current?.goBack();
        return true;
      });
      return () => sub.remove();
    }, [canGoBack]),
  );

  const onNav = useCallback(
    (nav: WebViewNavigation) => {
      setCanGoBack(nav.canGoBack);
      canGoBackRef.current = nav.canGoBack;
      if (origin) lastUrl.current = resumableUrl(nav.url, origin) ?? lastUrl.current;
      if (origin && isSameOrigin(nav.url, origin) && new URL(nav.url).pathname.startsWith('/auth/signin')) {
        // The page found no session. Usually the site has already tried the
        // remembered device itself (/auth/resume), but a page can also get here
        // while that is merely unavailable, so ask once before giving up. The
        // native sign-in owns the real end of a session, not the web form.
        if (renewing.current) return;
        renewing.current = true;
        void restoreSession(origin).then((s) => {
          if (s.status === 'signed-in' && !renewed.current) {
            // Once per screen: a page that still asks for a sign-in although
            // the session is live must not reload forever.
            renewed.current = true;
            renewing.current = false;
            rebuild(lastUrl.current);
          } else if (s.status === 'unreachable') {
            renewing.current = false;
            setFailed(true);
          } else sessionEnded();
        });
      }
    },
    [origin, rebuild, sessionEnded],
  );

  // A way into a native screen: open it there, and leave nothing of it in the
  // web view. `shown` says the web view already displays that path (the page
  // loaded at it); otherwise the web view never left the page it was on —
  // unless it had not shown anything yet, which is the same as having nothing
  // to step back to.
  const handOver = useCallback(
    (route: NativeRoute, shown: boolean) => {
      const blank = shown ? !canGoBackRef.current : !loadedRef.current;
      if (!blank) {
        if (shown) ref.current?.goBack();
        openNative(route);
      } else if (replaceable) {
        openNative(route, { replace: true });
      } else {
        // A tab's own page (it never starts at a native path): go home.
        openNative(route);
        if (shown) ref.current?.injectJavaScript(`location.replace(${JSON.stringify(`${origin}${path}`)}); true;`);
      }
    },
    [origin, path, replaceable],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const open = parseOpenMessage(e.nativeEvent.data);
      if (open) {
        handOver(open.route, open.load);
        return;
      }
      if (isPrintMessage(e.nativeEvent.data)) {
        const url = e.nativeEvent.url;
        if (!origin || !isSameOrigin(url, origin)) return;
        Alert.alert(t.printInBrowser, undefined, [
          { text: t.cancel, style: 'cancel' },
          { text: t.openBrowser, onPress: () => void Linking.openURL(url).catch(() => {}) },
        ]);
        return;
      }
      const file = parsePageFile(e.nativeEvent.data);
      if (file) {
        // Only from a page of the product: a file is shown under the app's name.
        if (!origin || !isSameOrigin(e.nativeEvent.url, origin)) return;
        void openFile(async () => {
          if (file === 'failed') throw new Error('page file');
          return openBytes(file.bytes, file.name, file.type);
        });
        return;
      }
      const meta = parsePageMeta(e.nativeEvent.data);
      if (meta && onMeta) onMeta({ ...meta, title: pageTitle(meta.title, product?.name ?? '') });
    },
    [onMeta, product, handOver, origin, openFile, t],
  );

  if (!origin) return null;

  if (failed) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg }]}>
        <Text style={{ color: c.muted, textAlign: 'center' }}>{t.offline}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => rebuild(lastUrl.current)}
          style={[styles.retry, { backgroundColor: product?.color ?? '#1D4ED8' }]}
        >
          <Text style={styles.retryText}>{t.retry}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <WebView
      key={view.key}
      ref={ref}
      source={{ uri: view.uri }}
      style={{ backgroundColor: c.bg }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled={false}
      // How the site knows it is inside the app (src/lib/embeddedApp.ts on the
      // server): it renders <html data-embedded-app> and drops its own chrome.
      applicationNameForUserAgent="InternCRMApp/1"
      injectedJavaScriptBeforeContentLoaded={NAV_HOOK_JS + FILE_HOOK_JS}
      injectedJavaScript={AFTER_LOAD_JS}
      onMessage={onMessage}
      pullToRefreshEnabled
      startInLoadingState
      renderLoading={() => (
        <View style={[styles.center, { backgroundColor: c.bg }]}>
          <ActivityIndicator />
        </View>
      )}
      onNavigationStateChange={onNav}
      // Every address is judged by decideLoad(); the library's own whitelist
      // would open or refuse some of them before we are asked.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(req) => {
        const decision = decideLoad(req.url, req.isTopFrame, origin);
        // A full load of a native path (location.href = …, a server redirect):
        // never let the web view render it.
        if (decision.kind === 'native') handOver(decision.route, false);
        // No app for it on this phone (a tablet has no dialler): nothing opens.
        if (decision.kind === 'external') Linking.openURL(req.url).catch(() => {});
        return decision.kind === 'load';
      }}
      onLoadEnd={() => {
        loadedRef.current = true;
      }}
      onError={() => setFailed(true)}
      onHttpError={(e) => {
        if (isGatewayError(e.nativeEvent.statusCode)) setFailed(true);
      }}
      onContentProcessDidTerminate={onProcessGone}
      onRenderProcessGone={onProcessGone}
      // The video call runs inside the page: picture in the page rather than in
      // the iOS full-screen player, sound without a tap, and one permission
      // question (the phone's own) instead of one per call.
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
      // iOS only: there a file would replace the page, with no way to keep it.
      // Android's download manager already takes it out of the web view.
      onFileDownload={(e) => onDownload(e.nativeEvent.downloadUrl)}
      setSupportMultipleWindows={false}
      allowsBackForwardNavigationGestures
    />
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  retry: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  retryText: { color: '#fff', fontWeight: '600' },
});
