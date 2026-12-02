import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BannerId, BannersStore, BannerState, CustomCatalogStore, WishTrackerBackup } from '../types/wish';
import {
  BANNER_ORDER,
  createEmptyBannersStore,
  hasAnyWishOrCatalogData,
  normalizeBannerState,
  normalizeBannersStore,
  normalizeCustomCatalog,
} from './wishCalculator';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error: ', serialized);
  throw new Error(serialized);
}

export function formatCloudSyncError(error: unknown): string {
  let raw = error instanceof Error ? error.message : String(error ?? '');
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      raw = parsed.error;
    }
  } catch {
    // Plain error string
  }

  const lower = raw.toLowerCase();
  if (lower.includes('quota exceeded')) {
    return 'Превышена дневная квота облачной базы (лимит обновится завтра).';
  }
  if (
    lower.includes('exceeds the maximum allowed size') ||
    lower.includes('maximum size') ||
    lower.includes('1048576')
  ) {
    return 'Превышен лимит 1 МБ на документ (удалите часть тяжёлых своих картинок).';
  }
  if (lower.includes('permission') || lower.includes('insufficient permissions')) {
    return 'Нет прав на запись в облако (проверьте вход через Google и правила доступа).';
  }
  if (lower.includes('unauthorized-domain') || lower.includes('auth/unauthorized-domain')) {
    return 'Домен сайта не добавлен в разрешённые домены Firebase Authentication.';
  }
  if (lower.includes('popup-closed-by-user')) {
    return 'Окно входа через Google было закрыто до завершения.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Нет связи с сервером облака. Проверьте интернет-соединение.';
  }
  if (lower.includes('unsupported field value: undefined')) {
    return 'Обнаружены пустые некорректные поля в данных для облака.';
  }

  return raw ? `Ошибка облака: ${raw.slice(0, 140)}` : 'Не удалось синхронизировать с облаком.';
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('the client is offline') || msg.includes('offline') || msg.includes('unavailable')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testFirestoreConnection();

export async function signInWithGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'auth/google');
  }
}

export async function logoutUser(): Promise<void> {
  try {
    await signOut(auth);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'auth/logout');
  }
}

const ensuredProfileUids = new Set<string>();

export async function ensureUserProfileDoc(userId: string): Promise<void> {
  if (ensuredProfileUids.has(userId)) return;
  const path = `users/${userId}`;
  try {
    await setDoc(
      doc(db, 'users', userId),
      {
        uid: userId,
        email: auth.currentUser?.email ?? '',
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    ensuredProfileUids.add(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeBannerPayload(bannerId: BannerId, bannerData: BannerState, updatedAt: string) {
  const rawDrops = Array.isArray(bannerData.drops) ? bannerData.drops.slice(0, 5000) : [];
  return {
    bannerId,
    emptyPulls: Math.max(0, Math.min(1000, Math.round(Number(bannerData.emptyPulls) || 0))),
    drops: stripUndefinedDeep(rawDrops),
    updatedAt,
  };
}

function sanitizeCatalogPayload(customCatalog: CustomCatalogStore, updatedAt: string) {
  const rawItems = Array.isArray(customCatalog.customItems)
    ? customCatalog.customItems.slice(0, 500)
    : [];
  const rawIgnored = Array.isArray(customCatalog.ignoredSyncIds)
    ? customCatalog.ignoredSyncIds.slice(0, 1000).filter((id): id is string => typeof id === 'string')
    : [];

  return {
    customItems: stripUndefinedDeep(rawItems),
    iconOverrides: stripUndefinedDeep(customCatalog.iconOverrides ?? {}),
    itemOverrides: stripUndefinedDeep(customCatalog.itemOverrides ?? {}),
    ignoredSyncIds: rawIgnored,
    updatedAt,
  };
}

export async function saveBannerToFirestore(
  userId: string,
  bannerId: BannerId,
  bannerData: BannerState
): Promise<void> {
  await ensureUserProfileDoc(userId);
  const path = `users/${userId}/banners/${bannerId}`;
  try {
    await setDoc(
      doc(db, `users/${userId}/banners`, bannerId),
      sanitizeBannerPayload(bannerId, bannerData, new Date().toISOString())
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCatalogSettingsToFirestore(
  userId: string,
  customCatalog: CustomCatalogStore
): Promise<void> {
  await ensureUserProfileDoc(userId);
  const path = `users/${userId}/settings/catalog`;
  try {
    await setDoc(
      doc(db, 'users', userId, 'settings', 'catalog'),
      sanitizeCatalogPayload(customCatalog, new Date().toISOString())
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserDataToFirestore(
  userId: string,
  banners: BannersStore,
  customCatalog: CustomCatalogStore
): Promise<void> {
  const batchTime = new Date().toISOString();
  ensuredProfileUids.delete(userId);
  await ensureUserProfileDoc(userId);

  for (const bannerId of BANNER_ORDER) {
    const path = `users/${userId}/banners/${bannerId}`;
    try {
      await setDoc(
        doc(db, `users/${userId}/banners`, bannerId),
        sanitizeBannerPayload(bannerId, banners[bannerId], batchTime)
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  const catalogPath = `users/${userId}/settings/catalog`;
  try {
    await setDoc(
      doc(db, 'users', userId, 'settings', 'catalog'),
      sanitizeCatalogPayload(customCatalog, batchTime)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, catalogPath);
  }
}

export async function loadUserDataFromFirestore(userId: string): Promise<{
  banners: BannersStore | null;
  customCatalog: CustomCatalogStore | null;
}> {
  const bannersStore = createEmptyBannersStore();

  let hasAnyBannerData = false;
  for (const bannerId of BANNER_ORDER) {
    const path = `users/${userId}/banners/${bannerId}`;
    try {
      const snap = await getDoc(doc(db, `users/${userId}/banners`, bannerId));
      if (snap.exists()) {
        bannersStore[bannerId] = normalizeBannerState(snap.data());
        hasAnyBannerData = true;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  const catalogPath = `users/${userId}/settings/catalog`;
  let customCatalog: CustomCatalogStore | null = null;
  try {
    const catalogSnap = await getDoc(doc(db, 'users', userId, 'settings', 'catalog'));
    if (catalogSnap.exists()) {
      customCatalog = normalizeCustomCatalog(catalogSnap.data());
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, catalogPath);
  }

  return {
    banners: hasAnyBannerData ? bannersStore : null,
    customCatalog,
  };
}

export function subscribeToUserCloudData(
  userId: string,
  callbacks: {
    onBannerSnapshot: (
      bannerId: BannerId,
      data: BannerState | null,
      meta: { hasPendingWrites: boolean }
    ) => void;
    onCatalogSnapshot: (
      data: CustomCatalogStore | null,
      meta: { hasPendingWrites: boolean }
    ) => void;
    onInitialSyncReady: (hasAnyCloudData: boolean) => void;
    onError: (error: unknown) => void;
  }
): Unsubscribe {
  const totalDocs = BANNER_ORDER.length + 1;
  const loadedKeys = new Set<string>();
  let anyCloudExists = false;
  let initialFired = false;

  const markLoaded = (key: string, exists: boolean) => {
    if (exists) anyCloudExists = true;
    loadedKeys.add(key);
    if (!initialFired && loadedKeys.size >= totalDocs) {
      initialFired = true;
      callbacks.onInitialSyncReady(anyCloudExists);
    }
  };

  const unsubs: Unsubscribe[] = [];

  for (const bannerId of BANNER_ORDER) {
    const path = `users/${userId}/banners/${bannerId}`;
    const unsub = onSnapshot(
      doc(db, `users/${userId}/banners`, bannerId),
      (snap) => {
        const data: BannerState | null = snap.exists()
          ? normalizeBannerState(snap.data())
          : null;
        callbacks.onBannerSnapshot(bannerId, data, {
          hasPendingWrites: snap.metadata.hasPendingWrites,
        });
        markLoaded(bannerId, snap.exists());
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, path);
        } catch (wrapped) {
          callbacks.onError(wrapped);
        }
      }
    );
    unsubs.push(unsub);
  }

  const catalogPath = `users/${userId}/settings/catalog`;
  const catalogUnsub = onSnapshot(
    doc(db, 'users', userId, 'settings', 'catalog'),
    (snap) => {
      const data: CustomCatalogStore | null = snap.exists()
        ? normalizeCustomCatalog(snap.data())
        : null;
      callbacks.onCatalogSnapshot(data, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
      markLoaded('catalog', snap.exists());
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, catalogPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    }
  );
  unsubs.push(catalogUnsub);

  return () => {
    ensuredProfileUids.delete(userId);
    for (const u of unsubs) u();
  };
}

export const CLOUD_WEEKLY_BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export async function saveCloudBackupToFirestore(
  userId: string,
  banners: BannersStore,
  customCatalog: CustomCatalogStore
): Promise<string> {
  await ensureUserProfileDoc(userId);
  const exportedAt = new Date().toISOString();
  const normalizedBanners = normalizeBannersStore(banners);
  const payload = {
    version: 1,
    exportedAt,
    banners: stripUndefinedDeep(normalizedBanners),
    customCatalog: sanitizeCatalogPayload(customCatalog, exportedAt),
  };
  const path = `users/${userId}/backups/weekly`;
  try {
    await setDoc(doc(db, `users/${userId}/backups`, 'weekly'), payload);
    return exportedAt;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudBackupFromFirestore(
  userId: string
): Promise<{ backup: WishTrackerBackup | null; updatedAt: string | null }> {
  const path = `users/${userId}/backups/weekly`;
  try {
    const snap = await getDoc(doc(db, `users/${userId}/backups`, 'weekly'));
    if (!snap.exists()) return { backup: null, updatedAt: null };
    const data = snap.data();
    const updatedAt = typeof data.exportedAt === 'string' && data.exportedAt ? data.exportedAt : null;
    const backup: WishTrackerBackup = {
      version: 1,
      exportedAt: updatedAt || new Date().toISOString(),
      banners: normalizeBannersStore(data.banners),
      customCatalog: normalizeCustomCatalog(data.customCatalog),
    };
    return {
      backup,
      updatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureWeeklyCloudBackup(
  userId: string,
  banners: BannersStore,
  customCatalog: CustomCatalogStore
): Promise<{ status: 'skipped-empty' | 'fresh' | 'saved'; updatedAt: string | null }> {
  if (!hasAnyWishOrCatalogData(banners, customCatalog)) {
    return { status: 'skipped-empty', updatedAt: null };
  }

  const { updatedAt } = await loadCloudBackupFromFirestore(userId);
  const parsedMs = updatedAt ? Date.parse(updatedAt) : Number.NaN;
  const isFresh =
    Number.isFinite(parsedMs) && Date.now() - parsedMs < CLOUD_WEEKLY_BACKUP_INTERVAL_MS;

  if (isFresh) {
    return { status: 'fresh', updatedAt };
  }

  const savedAt = await saveCloudBackupToFirestore(userId, banners, customCatalog);
  return { status: 'saved', updatedAt: savedAt };
}

