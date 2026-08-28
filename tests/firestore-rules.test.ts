import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { readFile } from 'node:fs/promises';

let environment: RulesTestEnvironment;

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'chill-play-test',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
});

afterEach(() => environment.clearFirestore());
afterAll(() => environment.cleanup());

async function seed() {
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'tournaments', 'main'), { name: 'Test', visibility: 'public' });
    await setDoc(doc(db, 'tournaments', 'main', 'matches', 'm1'), { revision: 0, score: { gamesA: 0, gamesB: 0 } });
    await setDoc(doc(db, 'admins', 'admin-1'), { active: true, displayName: 'Admin' });
  });
}

describe('Firestore rules', () => {
  it('разрешает публичное чтение и запрещает публичную запись', async () => {
    await seed();
    const publicDb = environment.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(publicDb, 'tournaments', 'main')));
    await assertFails(updateDoc(doc(publicDb, 'tournaments', 'main', 'matches', 'm1'), { revision: 1 }));
  });

  it('разрешает администратору последовательное обновление revision', async () => {
    await seed();
    const adminDb = environment.authenticatedContext('admin-1').firestore();
    await assertSucceeds(updateDoc(doc(adminDb, 'tournaments', 'main', 'matches', 'm1'), { revision: 1, score: { gamesA: 1, gamesB: 0 } }));
    await assertFails(updateDoc(doc(adminDb, 'tournaments', 'main', 'matches', 'm1'), { revision: 3 }));
  });
});
