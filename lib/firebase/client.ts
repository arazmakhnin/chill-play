import { getApp, getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { firebaseConfig, isFirebaseConfigured } from './config';

const app = isFirebaseConfigured ? (getApps().length ? getApp() : initializeApp(firebaseConfig)) : undefined;
export const firebaseAuth = app ? getAuth(app) : undefined;
export const firestore = app ? getFirestore(app) : undefined;

let emulatorConnected = false;
if (typeof window !== 'undefined' && app && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === 'true' && !emulatorConnected) {
  connectAuthEmulator(firebaseAuth!, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(firestore!, '127.0.0.1', 8080);
  emulatorConnected = true;
}
