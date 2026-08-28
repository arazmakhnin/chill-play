'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { demoBundle } from './demo-data';
import { generateRoundRobin } from './domain/schedule';
import type { AdminIdentity, Match, Participant, Team, TournamentBundle } from './domain/types';

const DEMO_KEY = 'chill-play-demo-v1';
const useCloudflare = process.env.NEXT_PUBLIC_USE_CLOUDFLARE === 'true';

interface RemoteState {
  bundle: TournamentBundle;
  version: number;
}

function loadDemo() {
  if (typeof window === 'undefined') return demoBundle;
  try { return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '') as TournamentBundle; } catch { return demoBundle; }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? 'Не удалось связаться с сервером');
  return payload;
}

export function useTournament() {
  const [bundle, setBundle] = useState<TournamentBundle>(demoBundle);
  const [version, setVersion] = useState(useCloudflare ? 0 : 1);
  const [admin, setAdmin] = useState<AdminIdentity>();
  const [loading, setLoading] = useState(useCloudflare);
  const [error, setError] = useState<string>();
  const bundleRef = useRef(bundle);
  const versionRef = useRef(version);
  const adminRef = useRef(admin);
  const isDemo = !useCloudflare;

  const applyState = useCallback((next: RemoteState) => {
    if (next.version <= versionRef.current) return;
    bundleRef.current = next.bundle;
    versionRef.current = next.version;
    setBundle(next.bundle);
    setVersion(next.version);
  }, []);

  const refreshRemote = useCallback(async () => {
    const next = await apiRequest<RemoteState>('/api/tournament');
    applyState(next);
    setError(undefined);
    return next;
  }, [applyState]);

  useEffect(() => {
    if (isDemo) {
      const frame = window.requestAnimationFrame(() => {
        const next = loadDemo();
        bundleRef.current = next;
        setBundle(next);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    let cancelled = false;
    let socket: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    const refreshSilently = () => { if (!cancelled && document.visibilityState === 'visible') void refreshRemote().catch(() => undefined); };
    const stopHeartbeat = () => { if (heartbeatTimer) window.clearInterval(heartbeatTimer); heartbeatTimer = undefined; };
    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${window.location.host}/api/events`);
      socket.onopen = () => {
        refreshSilently();
        stopHeartbeat();
        heartbeatTimer = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping'); }, 25_000);
      };
      socket.onmessage = (event) => {
        if (event.data === 'pong') return;
        try {
          const message = JSON.parse(String(event.data)) as { version?: unknown };
          if (typeof message.version === 'number' && message.version <= versionRef.current) return;
        } catch { /* Unknown events still trigger a safe refresh. */ }
        refreshSilently();
      };
      socket.onerror = () => socket?.close();
      socket.onclose = () => {
        stopHeartbeat();
        if (!cancelled) reconnectTimer = window.setTimeout(connect, 1500);
      };
    };
    const resume = () => {
      if (document.visibilityState !== 'visible') return;
      refreshSilently();
      if (!socket || socket.readyState === WebSocket.CLOSED) connect();
    };

    const initialLoad = window.requestAnimationFrame(() => {
      void Promise.all([
        refreshRemote(),
        apiRequest<{ admin: AdminIdentity | null }>('/api/auth/me').then((result) => {
          const identity = result.admin ?? undefined;
          adminRef.current = identity;
          setAdmin(identity);
        }),
      ]).catch((cause) => setError(cause instanceof Error ? cause.message : 'Не удалось загрузить турнир')).finally(() => setLoading(false));
    });
    connect();
    const fallbackTimer = window.setInterval(refreshSilently, 5_000);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(initialLoad);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(fallbackTimer);
      stopHeartbeat();
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
      socket?.close();
    };
  }, [isDemo, refreshRemote]);

  useEffect(() => {
    if (isDemo && typeof window !== 'undefined') localStorage.setItem(DEMO_KEY, JSON.stringify(bundle));
  }, [bundle, isDemo]);

  const requireAdmin = () => {
    const identity = adminRef.current;
    if (!identity) throw new Error('Нужен вход администратора');
    return identity;
  };

  const persist = useCallback(async (nextBundle: TournamentBundle, action: string) => {
    requireAdmin();
    const updated: TournamentBundle = { ...nextBundle, tournament: { ...nextBundle.tournament, id: bundleRef.current.tournament.id, updatedAt: new Date().toISOString() } };
    if (isDemo) {
      bundleRef.current = updated;
      setBundle(updated);
      return updated;
    }
    try {
      const next = await apiRequest<RemoteState>('/api/tournament', { method: 'PUT', body: JSON.stringify({ bundle: updated, expectedVersion: versionRef.current, action }) });
      applyState(next);
      return next.bundle;
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes('другой администратор')) await refreshRemote().catch(() => undefined);
      throw cause;
    }
  }, [applyState, isDemo, refreshRemote]);

  const login = useCallback(async (loginName: string, pin: string) => {
    if (isDemo) {
      if (loginName.trim().toLowerCase() !== 'admin' || pin !== '12345678') throw new Error('Для демо используйте admin / 12345678');
      const identity = { uid: 'demo-admin', displayName: 'Администратор' };
      adminRef.current = identity;
      setAdmin(identity);
      return identity;
    }
    const result = await apiRequest<{ admin: AdminIdentity }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: loginName, pin }) });
    adminRef.current = result.admin;
    setAdmin(result.admin);
    return result.admin;
  }, [isDemo]);

  const logout = useCallback(async () => {
    if (!isDemo) await apiRequest('/api/auth/logout', { method: 'POST', body: '{}' });
    adminRef.current = undefined;
    setAdmin(undefined);
  }, [isDemo]);

  const mutateMatch = useCallback(async (matchId: string, updater: (match: Match) => Match, action = 'match.updated') => {
    requireAdmin();
    const currentBundle = bundleRef.current;
    const current = currentBundle.matches.find((match) => match.id === matchId);
    if (!current) throw new Error('Матч не найден');
    const updated = { ...updater(current), revision: current.revision + 1 };
    return persist({ ...currentBundle, matches: currentBundle.matches.map((match) => match.id === matchId ? updated : match) }, action);
  }, [persist]);

  const addTeam = useCallback(async (firstName: string, secondName: string) => {
    requireAdmin();
    const current = bundleRef.current;
    const names = [firstName.trim(), secondName.trim()] as const;
    if (names.some((name) => name.length < 2)) throw new Error('Введите имена обоих игроков');
    if (names[0].localeCompare(names[1], 'ru', { sensitivity: 'accent' }) === 0) throw new Error('В паре должны быть два разных игрока');
    const activeNames = new Set(current.participants.filter((item) => item.active).map((item) => item.name.toLocaleLowerCase('ru')));
    if (names.some((name) => activeNames.has(name.toLocaleLowerCase('ru')))) throw new Error('Игрок с таким именем уже добавлен');
    const participants: [Participant, Participant] = names.map((name) => ({ id: crypto.randomUUID(), name, active: true })) as [Participant, Participant];
    const team: Team = { id: crypto.randomUUID(), participantIds: [participants[0].id, participants[1].id], displayName: `${names[0]} · ${names[1]}`, active: true };
    return persist({ ...current, participants: [...current.participants, ...participants], teams: [...current.teams, team] }, 'team.created');
  }, [persist]);

  const removeTeam = useCallback(async (teamId: string) => {
    requireAdmin();
    const current = bundleRef.current;
    const team = current.teams.find((item) => item.id === teamId && item.active !== false);
    if (!team) throw new Error('Пара не найдена');
    const participantIds = new Set(team.participantIds);
    return persist({
      ...current,
      participants: current.participants.map((participant) => participantIds.has(participant.id) ? { ...participant, active: false } : participant),
      teams: current.teams.map((item) => item.id === teamId ? { ...item, active: false } : item),
      matches: current.matches.map((match) => match.status !== 'completed' && (match.teamAId === teamId || match.teamBId === teamId) ? { ...match, status: 'cancelled', revision: match.revision + 1 } : match),
    }, 'team.archived');
  }, [persist]);

  const regenerateSchedule = useCallback(async () => {
    requireAdmin();
    const current = bundleRef.current;
    const activeTeams = current.teams.filter((team) => team.active !== false);
    const currentSignature = current.matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|');
    let matches = generateRoundRobin(activeTeams, current.tournament);
    for (let attempt = 0; attempt < 4 && matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|') === currentSignature; attempt += 1) matches = generateRoundRobin(activeTeams, current.tournament);
    if (matches.length > 1 && matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|') === currentSignature) {
      const plannedTimes = matches.map((match) => match.plannedStart);
      [matches[0], matches[1]] = [matches[1], matches[0]];
      matches = matches.map((match, index) => ({ ...match, id: `match-${index + 1}`, order: index + 1, plannedStart: plannedTimes[index], status: index === 0 ? 'next' : 'scheduled' }));
    }
    return persist({ ...current, matches }, 'schedule.generated');
  }, [persist]);

  const saveSchedule = useCallback(async (matches: Match[]) => persist({ ...bundleRef.current, matches }, 'schedule.reordered'), [persist]);
  const restore = useCallback(async (next: TournamentBundle) => persist({ ...next, tournament: { ...next.tournament, id: bundleRef.current.tournament.id } }, 'tournament.imported'), [persist]);
  const resetDemo = useCallback(() => {
    if (!isDemo) return;
    localStorage.removeItem(DEMO_KEY);
    bundleRef.current = demoBundle;
    setBundle(demoBundle);
  }, [isDemo]);

  return useMemo(() => ({ bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo }), [bundle, admin, loading, error, isDemo, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo]);
}
