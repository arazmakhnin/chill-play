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

  const addTeam = useCallback(async (firstName: string, secondName: string) => {
    if (!admin) throw new Error('Нужен вход администратора');
    const names = [firstName.trim(), secondName.trim()] as const;
    if (names.some((name) => name.length < 2)) throw new Error('Введите имена обоих игроков');
    if (names[0].localeCompare(names[1], 'ru', { sensitivity: 'accent' }) === 0) throw new Error('В паре должны быть два разных игрока');
    const activeNames = new Set(bundle.participants.filter((item) => item.active).map((item) => item.name.toLocaleLowerCase('ru')));
    if (names.some((name) => activeNames.has(name.toLocaleLowerCase('ru')))) throw new Error('Игрок с таким именем уже добавлен');
    const participants: [Participant, Participant] = names.map((name) => ({ id: crypto.randomUUID(), name, active: true })) as [Participant, Participant];
    const team: Team = { id: crypto.randomUUID(), participantIds: [participants[0].id, participants[1].id], displayName: `${names[0]} · ${names[1]}`, active: true };
    if (isDemo) setBundle((state) => ({ ...state, participants: [...state.participants, ...participants], teams: [...state.teams, team] }));
    else { const { createTeamWithParticipants } = await import('./firebase/repository'); await createTeamWithParticipants(bundle.tournament.id, participants, team, admin); }
  }, [admin, bundle, isDemo]);

  const removeTeam = useCallback(async (teamId: string) => {
    if (!admin) throw new Error('Нужен вход администратора');
    const team = bundle.teams.find((item) => item.id === teamId && item.active !== false);
    if (!team) throw new Error('Пара не найдена');
    if (isDemo) {
      const participantIds = new Set(team.participantIds);
      setBundle((state) => ({
        ...state,
        participants: state.participants.map((participant) => participantIds.has(participant.id) ? { ...participant, active: false } : participant),
        teams: state.teams.map((item) => item.id === teamId ? { ...item, active: false } : item),
        matches: state.matches.map((match) => match.status !== 'completed' && (match.teamAId === teamId || match.teamBId === teamId) ? { ...match, status: 'cancelled', revision: match.revision + 1 } : match),
      }));
    } else {
      const { archiveTeam } = await import('./firebase/repository');
      await archiveTeam(bundle.tournament.id, team, admin);
    }
  }, [admin, bundle, isDemo]);

  const regenerateSchedule = useCallback(async () => {
    if (!admin) throw new Error('Нужен вход администратора');
    const activeTeams = bundle.teams.filter((team) => team.active !== false);
    const currentSignature = bundle.matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|');
    let matches = generateRoundRobin(activeTeams, bundle.tournament);
    for (let attempt = 0; attempt < 4 && matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|') === currentSignature; attempt += 1) {
      matches = generateRoundRobin(activeTeams, bundle.tournament);
    }
    if (matches.length > 1 && matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|') === currentSignature) {
      const plannedTimes = matches.map((match) => match.plannedStart);
      [matches[0], matches[1]] = [matches[1], matches[0]];
      matches = matches.map((match, index) => ({ ...match, id: `match-${index + 1}`, order: index + 1, plannedStart: plannedTimes[index], status: index === 0 ? 'next' : 'scheduled' }));
    }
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

  return useMemo(() => ({ bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo }), [bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo]);
}
