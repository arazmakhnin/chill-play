'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { demoBundle } from './demo-data';
import { generateRoundRobin } from './domain/schedule';
import { addTeamToBundle, teamLetter } from './domain/teams';
import type { AdminIdentity, Match, TournamentBundle } from './domain/types';

const DEMO_KEY = 'chill-play-demo-v1';
const useCloudflare = process.env.NEXT_PUBLIC_USE_CLOUDFLARE === 'true';

interface RemoteState {
  bundle: TournamentBundle;
  version: number;
}

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

function loadDemo() {
  if (typeof window === 'undefined') return demoBundle;
  try { return JSON.parse(localStorage.getItem(DEMO_KEY) ?? '') as TournamentBundle; } catch { return demoBundle; }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new ApiError(payload.error ?? 'Не удалось связаться с сервером', response.status);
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
  const adminRefreshRef = useRef<Promise<AdminIdentity | undefined> | undefined>(undefined);
  const isDemo = !useCloudflare;

  const clearAdmin = useCallback(() => {
    adminRef.current = undefined;
    setAdmin(undefined);
  }, []);

  const refreshAdmin = useCallback(() => {
    if (isDemo) return Promise.resolve(adminRef.current);
    if (adminRefreshRef.current) return adminRefreshRef.current;

    const request = apiRequest<{ admin: AdminIdentity | null }>('/api/auth/me')
      .then((result) => {
        const identity = result.admin ?? undefined;
        adminRef.current = identity;
        setAdmin(identity);
        return identity;
      })
      .finally(() => {
        if (adminRefreshRef.current === request) adminRefreshRef.current = undefined;
      });
    adminRefreshRef.current = request;
    return request;
  }, [isDemo]);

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
    let reconnectTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    const refreshSilently = () => { if (!cancelled && document.visibilityState === 'visible') void refreshRemote().catch(() => undefined); };
    const refreshAdminSilently = () => { if (!cancelled && document.visibilityState === 'visible') void refreshAdmin().catch(() => undefined); };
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
      refreshAdminSilently();
      if (!socket || socket.readyState === WebSocket.CLOSED) connect();
    };

    const initialLoad = window.requestAnimationFrame(() => {
      void Promise.all([
        refreshRemote(),
        refreshAdmin().catch(() => undefined),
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
  }, [isDemo, refreshAdmin, refreshRemote]);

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
      if (cause instanceof ApiError && cause.status === 401) clearAdmin();
      if (cause instanceof Error && cause.message.includes('другой администратор')) await refreshRemote().catch(() => undefined);
      throw cause;
    }
  }, [applyState, clearAdmin, isDemo, refreshRemote]);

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
    try {
      if (!isDemo) await apiRequest('/api/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      clearAdmin();
    }
  }, [clearAdmin, isDemo]);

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
    if (isDemo) return persist(addTeamToBundle(bundleRef.current, firstName, secondName), 'team.created');
    try {
      const next = await apiRequest<RemoteState>('/api/teams', { method: 'POST', body: JSON.stringify({ firstName, secondName }) });
      applyState(next);
      return next.bundle;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) clearAdmin();
      throw cause;
    }
  }, [applyState, clearAdmin, isDemo, persist]);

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
    const activeTeams = current.teams
      .filter((team) => team.active !== false)
      .sort((left, right) => teamLetter(left, current.teams).localeCompare(teamLetter(right, current.teams), 'en'));
    const matches = generateRoundRobin(activeTeams, current.tournament);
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

  return useMemo(() => ({ bundle, admin, loading, error, isDemo, refreshAdmin, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo }), [bundle, admin, loading, error, isDemo, refreshAdmin, login, logout, mutateMatch, addTeam, removeTeam, regenerateSchedule, saveSchedule, restore, resetDemo]);
}
