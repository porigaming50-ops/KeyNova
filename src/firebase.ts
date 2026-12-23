import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';

function cleanValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let val = raw.trim();
  if (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function isPlaceholderValue(val: string): boolean {
  if (!val) return true;
  const lower = val.toLowerCase();
  if (
    lower.startsWith('missing') ||
    lower.startsWith('my_') ||
    lower.startsWith('your_') ||
    lower.startsWith('your-') ||
    lower.startsWith('replace') ||
    lower.startsWith('placeholder') ||
    lower.startsWith('example') ||
    lower.startsWith('todo') ||
    lower.startsWith('changeme') ||
    lower.includes('example.com') ||
    val.startsWith('<') ||
    val.endsWith('>') ||
    val === 'undefined' ||
    val === 'null'
  ) {
    return true;
  }
  return false;
}

function pickValidEnv(
  envVal: unknown,
  fallbackVal: string | undefined,
  validator?: (v: string) => boolean
): string {
  const candidate = cleanValue(envVal);
  if (candidate && !isPlaceholderValue(candidate) && (!validator || validator(candidate))) {
    return candidate;
  }
  return cleanValue(fallbackVal);
}

const isValidFirebaseApiKey = (v: string) => /^AIza[0-9A-Za-z_-]{30,}$/.test(v);
const isValidAuthDomain = (v: string) => v.includes('.') && !/\s/.test(v);
const isValidProjectId = (v: string) => /^[a-z][a-z0-9-]{4,61}$/.test(v);
const isValidAppId = (v: string) => /^1:\d+:web:[0-9a-fA-F]+$/.test(v);
const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export const ADMIN_EMAIL = pickValidEnv(
  import.meta.env.VITE_ADMIN_EMAIL,
  'porigaming50@gmail.com',
  isValidEmail
).toLowerCase();

const apiKey = pickValidEnv(
  import.meta.env.VITE_FIREBASE_API_KEY,
  firebaseAppletConfig.apiKey,
  isValidFirebaseApiKey
);
const authDomain = pickValidEnv(
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  firebaseAppletConfig.authDomain,
  isValidAuthDomain
);
const projectId = pickValidEnv(
  import.meta.env.VITE_FIREBASE_PROJECT_ID,
  firebaseAppletConfig.projectId,
  isValidProjectId
);
const storageBucket = pickValidEnv(
  import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  firebaseAppletConfig.storageBucket
);
const messagingSenderId = pickValidEnv(
  import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  firebaseAppletConfig.messagingSenderId,
  (v) => /^\d+$/.test(v)
);
const appId = pickValidEnv(
  import.meta.env.VITE_FIREBASE_APP_ID,
  firebaseAppletConfig.appId,
  isValidAppId
);
const firestoreDatabaseId = pickValidEnv(
  import.meta.env.VITE_FIREBASE_DATABASE_ID,
  firebaseAppletConfig.firestoreDatabaseId
);

export const isFirebaseConfigured = Boolean(apiKey && authDomain && projectId && appId);

const firebaseConfig = {
  apiKey,
  authDomain,
  projectId,
  storageBucket: storageBucket || undefined,
  messagingSenderId: messagingSenderId || undefined,
  appId,
};

const app = initializeApp(firebaseConfig);
const dbId =
  firestoreDatabaseId && firestoreDatabaseId !== '(default)' ? firestoreDatabaseId : undefined;

function createFastFirestore(): Firestore {
  try {
    return dbId
      ? initializeFirestore(
          app,
          { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) },
          dbId
        )
      : initializeFirestore(app, {
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        });
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

export const db = createFastFirestore();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!isFirebaseConfigured) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

if (isFirebaseConfigured) {
  void testConnection();
}
