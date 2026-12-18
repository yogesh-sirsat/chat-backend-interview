import { applicationDefault, cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { Env } from './env';

export function createFirestoreClient(env: Env): Firestore {
  if (getApps().length === 0) {
    if (env.FIRESTORE_EMULATOR_HOST) {
      // Ensure the Admin SDK sees FIRESTORE_EMULATOR_HOST before Firestore initialization.
      process.env.FIRESTORE_EMULATOR_HOST = env.FIRESTORE_EMULATOR_HOST;
      initializeApp({
        projectId: env.FIREBASE_PROJECT_ID ?? 'chat-backend-dev',
      });
    } else if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
      initializeApp({
        credential: cert(parsed),
        projectId: env.FIREBASE_PROJECT_ID ?? parsed.projectId,
      });
    } else {
      initializeApp({
        credential: applicationDefault(),
        ...(env.FIREBASE_PROJECT_ID ? { projectId: env.FIREBASE_PROJECT_ID } : {}),
      });
    }
  }

  return getFirestore();
}
