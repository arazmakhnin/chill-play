'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { demoBundle } from './demo-data';
import { generateRoundRobin } from './domain/schedule';
import type { AdminIdentity, Match, Participant, Team, TournamentBundle } from './domain/types';
import { isFirebaseConfigured } from './firebase/config';

const DEMO_KEY = 'chill-play-demo-v1';

function loadDemo() {
  if (typeof window === 'undefined') return demoBundle;
  try { return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '') as TournamentBundle; } catch { return demoBundle; }
}

export function useTournament() {
  const [bundle, setBundle] = useState<TournamentBundle>(demoBundle);
  const [admin, setAdmin] = useState<AdminIdentity>();
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [error, setError] = useState<string>();
  const isDemo = !isFirebaseConfigured;

  useEffect(() => {
    if (isDemo) {
      const frame = window.requestAnimationFrame(() => setBundle(loadDemo()));
      return () => window.cancelAnimationFrame(frame);
    }
    let cancelled = false;
    let stopTournament: (() => void) | undefined;
    let stopAdmin: (() => void) | undefined;
    void import('./firebase/repository').then((repository) => {
      if (cancelled) return;
      stopTournament = repository.subscribeToTournament(process.env.NEXT_PUBLIC_TOURNAMENT_ID ?? 'main', (next) => { setBundle(next); setLoading(false); }, (cause) => { setError(cause.message); setLoading(false); });
      stopAdmin = repository.watchAdmin(setAdmin);
    });
    return () => { cancelled = true; stopTournament?.(); stopAdmin?.(); };
  }, [isDemo]);

  useEffect(() => {
    if (isDemo && typeof window !== 'undefined') localStorage.setItem(DEMO_KEY, JSON.stringify(bundle));
  }, [bundle, isDemo]);

  const login = useCallback(async (loginName: string, pin: string) => {
    if (isDemo) {
      if (loginName.trim().toLowerCase() !== 'admin' || pin !== '12345678') throw new Error('Для демо используйте admin / 12345678');
      const identity = { uid: 'demo-admin', displayName: 'Администратор' };
      setAdmin(identity); return identity;
    }
    const { loginWithPin } = await import('./firebase/repository');
    const identity = await loginWithPin(loginName, pin); setAdmin(identity); return identity;
  }, [isDemo]);

  const logout = useCallback(async () => {
    if (!isDemo) { const { logoutAdmin } = await import('./firebase/repository'); await logoutAdmin(); }
    setAdmin(undefined);
  }, [isDemo]);

  const mutateMatch = useCallback(async (matchId: string, updater: (match: Match) => Match, action = 'match.updated') => {
    if (!admin) throw new Error('Нужен вход администратора');
    const current = bundle.matches.find((match) => match.id === matchId);
    if (!current) throw new Error('Матч не найден');
    const updated = updater(current);
    if (isDemo) {
      setBundle((state) => ({ ...state, matches: state.matches.map((match) => match.id === matchId ? { ...updated, revision: current.revision + 1 } : match), tournament: { ...state.tournament, updatedAt: new Date().toISOString() } }));
    } else {
      const { saveMatch } = await import('./firebase/repository');
      await saveMatch(bundle.tournament.id, updated, current.revision, admin, action);
    }
  }, [admin, bundle, isDemo]);

  const addParticipant = useCallback(async (name: string) => {
    if (!admin) throw new Error('Нужен вход администратора');
    const participant: Participant = { id: crypto.randomUUID(), name: name.trim(), active: true };
    if (isDemo) setBundle((state) => ({ ...state, participants: [...state.participants, participant] }));
    else { const { saveParticipant } = await import('./firebase/repository'); await saveParticipant(bundle.tournament.id, participant); }
  }, [admin, bundle.tournament.id, isDemo]);

  const addTeam = useCallback(async (participantA: string, participantB: string) => {
    if (!admin) throw new Error('Нужен вход администратора');
    const first = bundle.participants.find((item) => item.id === participantA);
    const second = bundle.participants.find((item) => item.id === participantB);
    if (!first || !second || first.id === second.id) throw new Error('Выберите двух разных участников');
    if (bundle.teams.some((team) => team.participantIds.includes(first.id) || team.participantIds.includes(second.id))) throw new Error('Один из участников уже состоит в паре');
    const team: Team = { id: crypto.randomUUID(), participantIds: [first.id, second.id], displayName: `${first.name} · ${second.name}` };
    if (isDemo) setBundle((state) => ({ ...state, teams: [...state.teams, team] }));
    else { const { saveTeam } = await import('./firebase/repository'); await saveTeam(bundle.tournament.id, team); }
  }, [admin, bundle, isDemo]);

  const regenerateSchedule = useCallback(async () => {
    if (!admin) throw new Error('Нужен вход администратора');
    const matches = generateRoundRobin(bundle.teams, bundle.tournament);
    if (isDemo) setBundle((state) => ({ ...state, matches }));
    else { const { replaceSchedule } = await import('./firebase/repository'); await replaceSchedule(bundle.tournament.id, matches, admin); }
  }, [admin, bundle, isDemo]);

  const saveSchedule = useCallback(async (matches: Match[]) => {
    if (!admin) throw new Error('Нужен вход администратора');
    if (isDemo) setBundle((state) => ({ ...state, matches }));
    else { const { replaceSchedule } = await import('./firebase/repository'); await replaceSchedule(bundle.tournament.id, matches, admin); }
  }, [admin, bundle.tournament.id, isDemo]);

  const restore = useCallback(async (next: TournamentBundle) => {
    if (!admin) throw new Error('Нужен вход администратора');
    if (isDemo) setBundle(next); else { const { importTournament } = await import('./firebase/repository'); await importTournament(next, admin); }
  }, [admin, isDemo]);

  const resetDemo = useCallback(() => { if (isDemo) { localStorage.removeItem(DEMO_KEY); setBundle(demoBundle); } }, [isDemo]);

  return useMemo(() => ({ bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addParticipant, addTeam, regenerateSchedule, saveSchedule, restore, resetDemo }), [bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addParticipant, addTeam, regenerateSchedule, saveSchedule, restore, resetDemo]);
}
