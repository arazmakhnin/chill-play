import { browserLocalPersistence, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, onSnapshot, runTransaction, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import type { AdminIdentity, Match, Participant, Team, Tournament, TournamentBundle } from '../domain/types';
import { firebaseAuth, firestore } from './client';

function requireFirebase() {
  if (!firebaseAuth || !firestore) throw new Error('Firebase не настроен');
  return { auth: firebaseAuth, db: firestore };
}

function adminEmail(login: string) {
  return `${login.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')}@chill-play.invalid`;
}

export async function loginWithPin(login: string, pin: string): Promise<AdminIdentity> {
  const { auth, db } = requireFirebase();
  await setPersistence(auth, browserLocalPersistence);
  const credential = await signInWithEmailAndPassword(auth, adminEmail(login), pin);
  const adminSnapshot = await getDoc(doc(db, 'admins', credential.user.uid));
  if (!adminSnapshot.exists() || adminSnapshot.data().active !== true) {
    await signOut(auth);
    throw new Error('У этого аккаунта нет доступа администратора');
  }
  return { uid: credential.user.uid, displayName: adminSnapshot.data().displayName ?? login };
}

export async function logoutAdmin() {
  const { auth } = requireFirebase();
  await signOut(auth);
}

export function watchAdmin(callback: (admin?: AdminIdentity) => void) {
  const { auth, db } = requireFirebase();
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (!user) return callback(undefined);
    const snapshot = await getDoc(doc(db, 'admins', user.uid));
    callback(snapshot.exists() && snapshot.data().active === true
      ? { uid: user.uid, displayName: snapshot.data().displayName ?? 'Администратор' }
      : undefined);
  });
}

export function subscribeToTournament(tournamentId: string, callback: (bundle: TournamentBundle) => void, onError: (error: Error) => void) {
  const { db } = requireFirebase();
  let tournament: Tournament | undefined;
  let participants: Participant[] = [];
  let teams: Team[] = [];
  let matches: Match[] = [];
  const emit = () => tournament && callback({ tournament, participants, teams, matches });
  const failure = (error: Error) => onError(error);
  const unsubs = [
    onSnapshot(doc(db, 'tournaments', tournamentId), (snapshot) => { if (snapshot.exists()) tournament = { id: snapshot.id, ...snapshot.data() } as Tournament; emit(); }, failure),
    onSnapshot(collection(db, 'tournaments', tournamentId, 'participants'), (snapshot) => { participants = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Participant)); emit(); }, failure),
    onSnapshot(collection(db, 'tournaments', tournamentId, 'teams'), (snapshot) => { teams = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Team)); emit(); }, failure),
    onSnapshot(collection(db, 'tournaments', tournamentId, 'matches'), (snapshot) => { matches = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Match)).sort((a, b) => a.order - b.order); emit(); }, failure),
  ];
  return () => unsubs.forEach((unsubscribe) => unsubscribe());
}

export async function saveParticipant(tournamentId: string, participant: Participant) {
  const { db } = requireFirebase();
  await setDoc(doc(db, 'tournaments', tournamentId, 'participants', participant.id), participant);
}

export async function saveTeam(tournamentId: string, team: Team) {
  const { db } = requireFirebase();
  await setDoc(doc(db, 'tournaments', tournamentId, 'teams', team.id), team);
}

export async function createTeamWithParticipants(tournamentId: string, participants: [Participant, Participant], team: Team, actor: AdminIdentity) {
  const { db } = requireFirebase();
  const batch = writeBatch(db);
  participants.forEach((participant) => batch.set(doc(db, 'tournaments', tournamentId, 'participants', participant.id), participant));
  batch.set(doc(db, 'tournaments', tournamentId, 'teams', team.id), team);
  batch.set(doc(collection(db, 'tournaments', tournamentId, 'auditLog')), {
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'team.created',
    createdAt: serverTimestamp(),
    payload: { teamId: team.id, displayName: team.displayName },
  });
  await batch.commit();
}

export async function archiveTeam(tournamentId: string, team: Team, actor: AdminIdentity) {
  const { db } = requireFirebase();
  const matches = await getDocs(collection(db, 'tournaments', tournamentId, 'matches'));
  const batch = writeBatch(db);
  batch.set(doc(db, 'tournaments', tournamentId, 'teams', team.id), { active: false }, { merge: true });
  team.participantIds.forEach((participantId) => {
    batch.set(doc(db, 'tournaments', tournamentId, 'participants', participantId), { active: false }, { merge: true });
  });
  matches.docs.forEach((matchSnapshot) => {
    const match = matchSnapshot.data() as Match;
    if (match.status !== 'completed' && (match.teamAId === team.id || match.teamBId === team.id)) {
      batch.set(matchSnapshot.ref, { status: 'cancelled', revision: (match.revision ?? 0) + 1 }, { merge: true });
    }
  });
  batch.set(doc(collection(db, 'tournaments', tournamentId, 'auditLog')), {
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'team.archived',
    createdAt: serverTimestamp(),
    payload: { teamId: team.id, displayName: team.displayName },
  });
  await batch.commit();
}

export async function replaceSchedule(tournamentId: string, matches: Match[], actor: AdminIdentity) {
  const { db } = requireFirebase();
  const batch = writeBatch(db);
  const existing = await getDocs(collection(db, 'tournaments', tournamentId, 'matches'));
  const nextIds = new Set(matches.map((match) => match.id));
  existing.docs.filter((item) => !nextIds.has(item.id)).forEach((item) => batch.delete(item.ref));
  matches.forEach((match) => batch.set(doc(db, 'tournaments', tournamentId, 'matches', match.id), match));
  batch.set(doc(collection(db, 'tournaments', tournamentId, 'auditLog')), {
    actorUid: actor.uid, actorName: actor.displayName, action: 'schedule.generated', createdAt: serverTimestamp(), payload: { matches: matches.length },
  });
  await batch.commit();
}

export async function saveMatch(tournamentId: string, nextMatch: Match, expectedRevision: number, actor: AdminIdentity, action: string) {
  const { db } = requireFirebase();
  const matchRef = doc(db, 'tournaments', tournamentId, 'matches', nextMatch.id);
  const auditRef = doc(collection(db, 'tournaments', tournamentId, 'auditLog'));
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(matchRef);
    if (!current.exists()) throw new Error('Матч не найден');
    if ((current.data().revision ?? 0) !== expectedRevision) throw new Error('Счёт уже изменён другим администратором. Обновите страницу.');
    transaction.set(matchRef, { ...nextMatch, revision: expectedRevision + 1 });
    transaction.set(auditRef, { actorUid: actor.uid, actorName: actor.displayName, action, createdAt: serverTimestamp(), payload: { matchId: nextMatch.id, score: nextMatch.score } });
  });
}

export async function importTournament(bundle: TournamentBundle, actor: AdminIdentity) {
  const { db } = requireFirebase();
  const batch = writeBatch(db);
  const { tournament } = bundle;
  batch.set(doc(db, 'tournaments', tournament.id), { ...tournament, updatedAt: new Date().toISOString() });
  bundle.participants.forEach((item) => batch.set(doc(db, 'tournaments', tournament.id, 'participants', item.id), item));
  bundle.teams.forEach((item) => batch.set(doc(db, 'tournaments', tournament.id, 'teams', item.id), item));
  bundle.matches.forEach((item) => batch.set(doc(db, 'tournaments', tournament.id, 'matches', item.id), item));
  batch.set(doc(collection(db, 'tournaments', tournament.id, 'auditLog')), { actorUid: actor.uid, actorName: actor.displayName, action: 'tournament.imported', createdAt: serverTimestamp() });
  await batch.commit();
}
