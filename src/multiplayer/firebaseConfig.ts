export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function isRealValue(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const trimmed = v.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('MY_')) return false;
  if (trimmed === 'remixed-project-id' || trimmed === 'your-project-id') return false;
  if (trimmed.includes('PLACEHOLDER')) return false;
  return true;
}

function validateConfigShape(raw: Partial<FirebaseWebConfig> | null | undefined): FirebaseWebConfig | null {
  if (!raw) return null;
  if (!isRealValue(raw.apiKey) || !isRealValue(raw.projectId) || !isRealValue(raw.appId)) {
    return null;
  }
  const authDomain = isRealValue(raw.authDomain)
    ? raw.authDomain
    : `${raw.projectId}.firebaseapp.com`;

  return {
    apiKey: raw.apiKey.trim(),
    authDomain,
    databaseURL: isRealValue(raw.databaseURL) ? raw.databaseURL.trim() : undefined,
    projectId: raw.projectId.trim(),
    storageBucket: isRealValue(raw.storageBucket) ? raw.storageBucket.trim() : undefined,
    messagingSenderId: isRealValue(raw.messagingSenderId)
      ? raw.messagingSenderId.trim()
      : undefined,
    appId: raw.appId.trim(),
    firestoreDatabaseId: isRealValue(raw.firestoreDatabaseId)
      ? raw.firestoreDatabaseId.trim()
      : undefined,
  };
}

let cachedConfig: FirebaseWebConfig | null | undefined = undefined;

export function readEnvFirebaseConfig(): FirebaseWebConfig | null {
  const env = import.meta.env as Record<string, string | undefined>;
  return validateConfigShape({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    databaseURL: env.VITE_FIREBASE_DATABASE_URL,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
  });
}

/**
 * Checks VITE_FIREBASE_* environment variables synchronously and optionally fetches
 * /firebase-applet-config.json when hosted alongside the static bundle.
 * Returns null honestly whenever no valid Firebase project credentials exist.
 */
export async function detectFirebaseConfig(): Promise<FirebaseWebConfig | null> {
  if (cachedConfig !== undefined) return cachedConfig;

  const fromEnv = readEnvFirebaseConfig();
  if (fromEnv) {
    cachedConfig = fromEnv;
    return fromEnv;
  }

  try {
    const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as Partial<FirebaseWebConfig>;
      const validated = validateConfigShape(json);
      if (validated) {
        cachedConfig = validated;
        return validated;
      }
    }
  } catch {
    // Expected when firebase-applet-config.json is absent
  }

  cachedConfig = null;
  return null;
}

export function hasSyncFirebaseConfig(): boolean {
  return Boolean(readEnvFirebaseConfig());
}
