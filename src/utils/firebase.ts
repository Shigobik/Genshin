import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  collection,
  getDocs,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BannerId, BannersStore, CustomCatalogStore } from '../types/wish';
import { BANNER_ORDER } from './wishCalculator';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export type OperationType = 'read' | 'write' | 'delete' | 'list';

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string;
  authInfo: {
    userId: string | null;
    email: string | null;
    emailVerified: boolean | null;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string
): FirestoreErrorInfo {
  const errMessage = error instanceof Error ? error.message : String(error);
  const currentUser = auth.currentUser;
  const authInfo = {
    userId: currentUser?.uid ?? null,
    email: currentUser?.email ?? null,
    emailVerified: currentUser?.emailVerified ?? null,
  };
  console.error(`Firestore Error [${operationType}] at ${path}:`, errMessage, authInfo);
  return {
    error: errMessage,
    operationType,
    path,
    authInfo,
  };
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (err) {
    // If test doc doesn't exist, permission denied or offline still means connection reached server
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('offline') || msg.includes('unavailable')) {
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    throw new Error(handleFirestoreError(error, 'write', 'auth/google').error);
  }
}

export async function logoutUser(): Promise<void> {
  try {
    await signOut(auth);
  } catch (error) {
    handleFirestoreError(error, 'write', 'auth/logout');
  }
}

export async function saveUserDataToFirestore(
  userId: string,
  banners: BannersStore,
  customCatalog: CustomCatalogStore
): Promise<void> {
  const batchTime = new Date().toISOString();
  try {
    // Save user profile doc
    await setDoc(doc(db, 'users', userId), {
      uid: userId,
      email: auth.currentUser?.email ?? '',
      updatedAt: batchTime,
    }, { merge: true });

    // Save each banner
    for (const bannerId of BANNER_ORDER) {
      const bannerData = banners[bannerId];
      await setDoc(doc(db, `users/${userId}/banners`, bannerId), {
        bannerId,
        emptyPulls: bannerData.emptyPulls,
        drops: bannerData.drops,
        updatedAt: batchTime,
      });
    }

    // Save custom catalog overrides / items
    await setDoc(doc(db, 'users', userId, 'settings', 'catalog'), {
      customItems: customCatalog.customItems,
      iconOverrides: customCatalog.iconOverrides,
      itemOverrides: customCatalog.itemOverrides ?? {},
      ignoredSyncIds: customCatalog.ignoredSyncIds ?? [],
      updatedAt: batchTime,
    });
  } catch (error) {
    throw new Error(handleFirestoreError(error, 'write', `users/${userId}`).error);
  }
}

export async function loadUserDataFromFirestore(userId: string): Promise<{
  banners: BannersStore | null;
  customCatalog: CustomCatalogStore | null;
}> {
  try {
    const bannersStore: BannersStore = {
      character: { drops: [], emptyPulls: 0 },
      weapon: { drops: [], emptyPulls: 0 },
      standard: { drops: [], emptyPulls: 0 },
      chronicled: { drops: [], emptyPulls: 0 },
      beginner: { drops: [], emptyPulls: 0 },
    };

    let hasAnyBannerData = false;
    for (const bannerId of BANNER_ORDER) {
      const snap = await getDoc(doc(db, `users/${userId}/banners`, bannerId));
      if (snap.exists()) {
        const data = snap.data();
        bannersStore[bannerId] = {
          drops: Array.isArray(data.drops) ? data.drops : [],
          emptyPulls: Number(data.emptyPulls) || 0,
        };
        hasAnyBannerData = true;
      }
    }

    const catalogSnap = await getDoc(doc(db, 'users', userId, 'settings', 'catalog'));
    let customCatalog: CustomCatalogStore | null = null;
    if (catalogSnap.exists()) {
      const data = catalogSnap.data();
      customCatalog = {
        customItems: Array.isArray(data.customItems) ? data.customItems : [],
        iconOverrides: data.iconOverrides ?? {},
        itemOverrides: data.itemOverrides ?? {},
        ignoredSyncIds: Array.isArray(data.ignoredSyncIds) ? data.ignoredSyncIds : [],
      };
    }

    return {
      banners: hasAnyBannerData ? bannersStore : null,
      customCatalog,
    };
  } catch (error) {
    handleFirestoreError(error, 'read', `users/${userId}`);
    return { banners: null, customCatalog: null };
  }
}
