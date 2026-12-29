import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { restoreSession, signOut as signOutRemote } from './authClient';
import type { SessionUser } from './authProtocol';
import { launchProduct, originFor, productById, PRODUCTS, type AppEnv, type Product } from './products';
import { clearAttachments } from './attachmentDevice';
import { clearDrafts } from './messages';
import { markFreshSignIn, unregisterPush } from './pushDevice';

// App-wide state (#2775): the chosen product and the signed-in user. The
// session itself lives in the OS cookie jar; this only remembers WHICH product
// it belongs to, so the next launch asks the right host.

const PRODUCT_KEY = 'interncrm.product';

export const APP_ENV: AppEnv = Constants.expoConfig?.extra?.appEnv === 'preview' ? 'preview' : 'production';

// `unreachable`: a product is chosen but its host did not answer, so whether the
// person is signed in is unknown. It shows a retry, never the sign-in form.
type Status = 'loading' | 'no-product' | 'signed-out' | 'signed-in' | 'unreachable';

interface SessionState {
  status: Status;
  product: Product | null;
  origin: string | null;
  user: SessionUser | null;
  chooseProduct: (id: Product['id']) => Promise<void>;
  clearProduct: () => Promise<void>;
  /** False when the build serves one product only: there is nothing to switch to. */
  canSwitchProduct: boolean;
  signedIn: (user: SessionUser) => void;
  /** The person signs out: ends the session AND forgets the remembered device. */
  signOut: () => Promise<void>;
  /**
   * The server said the session is over (SessionLostError). Only the app's own
   * state changes. This is not a sign-out, and nothing is revoked.
   */
  sessionEnded: () => void;
  /** Ask the product's host again after `unreachable`. */
  retry: () => Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

// A build with a single product (no EXPO_PUBLIC_EXTRA_PRODUCTS, products.ts)
// has no choice to offer: it goes straight to that product's sign-in
// (launchProduct in products.ts).
const CAN_SWITCH_PRODUCT = PRODUCTS.length > 1;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [product, setProduct] = useState<Product | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const origin = product ? originFor(product, APP_ENV) : null;

  // Settle the session of a product's host. Only the latest call may answer: a
  // second product picked while the first is still being asked must win.
  const asked = useRef(0);
  const settle = useCallback(async (p: Product) => {
    const turn = ++asked.current;
    setStatus('loading');
    const outcome = await restoreSession(originFor(p, APP_ENV));
    if (turn !== asked.current) return;
    setUser(outcome.status === 'signed-in' ? outcome.user : null);
    setStatus(outcome.status);
  }, []);

  // Launch: the stored product, then a live session, then a remembered device.
  useEffect(() => {
    (async () => {
      // An id this build does not know goes back to the picker (products.ts
      // launchProduct), never silently to the only product's host.
      const { product: stored, forget } = launchProduct(await AsyncStorage.getItem(PRODUCT_KEY).catch(() => null));
      if (forget) await AsyncStorage.removeItem(PRODUCT_KEY).catch(() => {});
      if (!stored) {
        setStatus('no-product');
        return;
      }
      setProduct(stored);
      await settle(stored);
    })();
  }, [settle]);

  // Picking a product reuses whatever that product's host already has: the
  // cookie jar holds each host's session separately, so switching away and back
  // must not cost a sign-in — a live session, else the remembered device.
  const chooseProduct = useCallback(async (id: Product['id']) => {
    const p = productById(id);
    if (!p) return;
    await AsyncStorage.setItem(PRODUCT_KEY, p.id).catch(() => {});
    setProduct(p);
    await settle(p);
  }, [settle]);

  const retry = useCallback(async () => {
    if (product) await settle(product);
  }, [product, settle]);

  // Back to the product picker. Deliberately NOT a sign-out: the session of the
  // product being left stays in the jar for when the person switches back.
  const clearProduct = useCallback(async () => {
    asked.current++;
    await AsyncStorage.removeItem(PRODUCT_KEY).catch(() => {});
    setProduct(null);
    setUser(null);
    setStatus('no-product');
  }, []);

  // An explicit sign-in always (re)registers this phone for push on the
  // product, even one the person revoked on /account earlier (pushDevice.ts).
  const signedIn = useCallback(
    (u: SessionUser) => {
      if (product) markFreshSignIn(product.hosts[APP_ENV]);
      setUser(u);
      setStatus('signed-in');
    },
    [product],
  );

  // The push token goes first, while the session can still authorise it — the
  // remembered device next, then the session (signOutEverywhere()'s order).
  // Only this product's row: the other product keeps notifying.
  const signOut = useCallback(async () => {
    clearDrafts();
    clearAttachments();
    if (origin && product) await unregisterPush(origin, product.hosts[APP_ENV]);
    if (origin) await signOutRemote(origin);
    setUser(null);
    setStatus('signed-out');
  }, [origin, product]);

  const sessionEnded = useCallback(() => {
    setUser(null);
    setStatus('signed-out');
  }, []);

  const value = useMemo(
    () => ({
      status, product, origin, user, chooseProduct, clearProduct, canSwitchProduct: CAN_SWITCH_PRODUCT, signedIn, signOut, sessionEnded, retry,
    }),
    [status, product, origin, user, chooseProduct, clearProduct, signedIn, signOut, sessionEnded, retry],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
