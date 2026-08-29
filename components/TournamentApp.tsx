'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Ban, CalendarDays, Check, CheckCircle2, CircleUserRound, Clock3, Download, LogOut, Minus, Play, Plus, Radio, RefreshCcw, Settings2, Trash2, Trophy, Upload, UsersRound, WifiOff, X } from 'lucide-react';
import { calculateStandings } from '../lib/domain/standings';
import { recalculatePlannedTimes, reschedulePlannedTimes, scheduledStartIso } from '../lib/domain/schedule';
import { changeGames, resultGames, winnerFromScore } from '../lib/domain/scoring';
import { teamLetter } from '../lib/domain/teams';
import type { Match, Team, TournamentBundle } from '../lib/domain/types';
import { tournamentBundleSchema } from '../lib/schemas';
import { useTournament } from '../lib/useTournament';

type View = 'home' | 'matches' | 'standings' | 'admin';
const formatTime = (value?: string) => value ? new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Belgrade' }).format(new Date(value)) : '—';
const formatTimeInput = (value: string, timeZone: string) => new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(value));
const teamById = (teams: Team[], id: string) => teams.find((team) => team.id === id);

export function TournamentApp() {
  const data = useTournament();
  const { bundle } = data;
  const [view, setView] = useState<View>('home');
  const [loginOpen, setLoginOpen] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [online, setOnline] = useState(true);
  const [toast, setToast] = useState<string>();
  const previousLive = useRef<string | undefined>(undefined);
  const standings = useMemo(() => calculateStandings(bundle.teams.filter((team) => team.active !== false), bundle.matches), [bundle]);
  const displayMatches = useMemo(() => recalculatePlannedTimes(bundle.matches, bundle.tournament.matchDurationMinutes, bundle.tournament.turnaroundMinutes), [bundle.matches, bundle.tournament.matchDurationMinutes, bundle.tournament.turnaroundMinutes]);
  const publicBundle = useMemo(() => ({ ...bundle, matches: displayMatches }), [bundle, displayMatches]);
  const liveMatch = displayMatches.find((match) => match.status === 'live');
  const nextMatch = displayMatches.find((match) => match.status === 'next') ?? displayMatches.find((match) => match.status === 'scheduled');
  const visibleView = view === 'admin' && !data.admin ? 'home' : view;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update(); window.addEventListener('online', update); window.addEventListener('offline', update);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => { if (liveMatch && previousLive.current && previousLive.current !== liveMatch.id) setToast('Начался новый матч'); previousLive.current = liveMatch?.id; }, [liveMatch]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(undefined), 3200); return () => window.clearTimeout(timer); }, [toast]);

  const openAdmin = async () => {
    if (data.admin) {
      setView('admin');
      return;
    }
    try {
      setCheckingAdmin(true);
      const identity = await data.refreshAdmin();
      if (identity) setView('admin');
      else setLoginOpen(true);
    } catch {
      setToast('Не удалось проверить сессию. Проверьте интернет.');
    } finally {
      setCheckingAdmin(false);
    }
  };

  if (data.loading) return <LoadingScreen />;
  return <main className="min-h-screen bg-page pb-24 text-ink print:pb-0">
    <header className="sticky top-0 z-20 border-b border-line/80 bg-page/92 backdrop-blur-xl print:static"><div className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-4 sm:px-8"><button className="text-left" onClick={() => setView('home')}><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Теннисный турнир</p><h1 className="mt-0.5 text-xl font-semibold tracking-[-0.035em]">{bundle.tournament.name}</h1></button><div className="flex items-center gap-2">{!online && <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-700"><WifiOff size={13} /> Offline</span>}{data.isDemo && <span className="hidden rounded-full bg-stone-soft px-2.5 py-1.5 text-xs font-semibold text-muted sm:block">Демо</span>}<button aria-label="Администрирование" disabled={checkingAdmin} className={`icon-button disabled:cursor-wait disabled:opacity-60 ${data.admin ? 'border-accent-border bg-accent-soft text-accent-strong' : ''}`} onClick={() => void openAdmin()}>{checkingAdmin ? <RefreshCcw className="animate-spin" size={18} /> : data.admin ? <Settings2 size={18} /> : <CircleUserRound size={19} />}</button></div></div></header>
    {data.error && <div className="mx-auto mt-4 max-w-5xl px-4 sm:px-8"><Notice tone="error">{data.error}</Notice></div>}
    {visibleView === 'home' && <HomeView bundle={publicBundle} standings={standings} liveMatch={liveMatch} nextMatch={nextMatch} onShowStandings={() => setView('standings')} />}
    {visibleView === 'matches' && <MatchesView bundle={publicBundle} />}
    {visibleView === 'standings' && <StandingsView bundle={bundle} standings={standings} />}
    {visibleView === 'admin' && data.admin && <AdminView data={data} notify={setToast} />}
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl print:hidden"><div className="mx-auto grid max-w-md grid-cols-3"><NavButton active={visibleView === 'home'} label="Главная" icon={<Trophy size={18} />} onClick={() => setView('home')} /><NavButton active={visibleView === 'matches'} label="Матчи" icon={<CalendarDays size={18} />} onClick={() => setView('matches')} /><NavButton active={visibleView === 'standings'} label="Таблица" icon={<UsersRound size={18} />} onClick={() => setView('standings')} /></div></nav>
    {loginOpen && <LoginModal isDemo={data.isDemo} onClose={() => setLoginOpen(false)} onLogin={async (login, pin) => { await data.login(login, pin); setLoginOpen(false); setView('admin'); }} />}
    {toast && <div role="status" className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-xl"><Check size={16} />{toast}</div>}
  </main>;
}

function LoadingScreen() { return <main className="grid min-h-screen place-items-center bg-page"><div className="text-center"><span className="mx-auto block h-9 w-9 animate-spin rounded-full border-2 border-accent-soft border-t-accent" /><p className="mt-4 text-sm text-muted">Загружаем турнир…</p></div></main>; }

function HomeView({ bundle, standings, liveMatch, nextMatch, onShowStandings }: { bundle: TournamentBundle; standings: ReturnType<typeof calculateStandings>; liveMatch?: Match; nextMatch?: Match; onShowStandings: () => void }) {
  const completed = bundle.matches.filter((match) => match.status === 'completed').length;
  return <div className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-5 sm:px-8 lg:grid-cols-[1.2fr_0.8fr]">{liveMatch ? <LiveCard match={liveMatch} teams={bundle.teams} progress={`${completed + 1} из ${bundle.matches.length}`} /> : <EmptyLive nextMatch={nextMatch} />}{nextMatch && <NextCard match={nextMatch} teams={bundle.teams} />}<section className="card lg:col-span-2"><div className="flex items-end justify-between"><div><p className="eyebrow">После {completed} матчей</p><h2 className="section-title">Турнирная таблица</h2></div><button className="text-sm font-semibold text-accent-strong" onClick={onShowStandings}>Полностью</button></div><StandingsRows standings={standings.slice(0, 5)} teams={bundle.teams} compact /></section></div>;
}

function LiveCard({ match, teams, progress }: { match: Match; teams: Team[]; progress: string }) {
  const teamA = teamById(teams, match.teamAId)!; const teamB = teamById(teams, match.teamBId)!;
  const hasTiebreak = match.score.forcedTiebreak || match.score.tiebreakA !== undefined || match.score.tiebreakB !== undefined;
  return <section className="live-card overflow-hidden rounded-[28px] border border-accent-border bg-white shadow-card"><div className="flex items-center justify-between border-b border-accent-border px-5 py-4 sm:px-7"><div className="flex items-center gap-2"><span className="live-dot h-2.5 w-2.5 rounded-full bg-accent" /><span className="text-xs font-bold uppercase tracking-[0.13em] text-accent-strong">Матч идёт</span></div><span className="text-xs font-medium text-muted">Матч {progress}</span></div><div className="px-5 py-7 sm:px-8 sm:py-9"><p className="text-center text-xs font-medium text-muted">Один сет · до 6 геймов</p><div className="mt-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3"><TeamBadge team={teamA} teams={teams} /><div className="score"><span>{match.score.gamesA}</span><span className="score-separator" aria-hidden="true">:</span><span>{match.score.gamesB}</span></div><TeamBadge team={teamB} teams={teams} /></div>{hasTiebreak && <p className="mt-4 text-center text-xs font-semibold text-muted">{match.score.forcedTiebreak ? 'Тай-брейк по времени' : 'Тай-брейк'} {match.score.tiebreakA ?? '—'}:{match.score.tiebreakB ?? '—'}</p>}</div></section>;
}

function EmptyLive({ nextMatch }: { nextMatch?: Match }) { return <section className="card flex min-h-64 flex-col items-center justify-center text-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent-strong"><Trophy size={24} /></span><h2 className="mt-4 text-xl font-semibold">Сейчас матч не идёт</h2><p className="mt-2 max-w-xs text-sm text-muted">{nextMatch ? 'Следующая пара уже готовится к выходу на корт.' : 'Все матчи турнира завершены.'}</p></section>; }
function TeamLetterBadge({ team, teams, large = false }: { team: Team; teams: Team[]; large?: boolean }) { return <span className={`grid shrink-0 place-items-center rounded-full bg-accent-soft font-bold text-accent-strong ${large ? 'h-14 w-14 text-lg' : 'h-7 w-7 text-xs'}`}>{teamLetter(team, teams)}</span>; }
function TeamIdentity({ teamId, teams, align = 'left', truncate = false }: { teamId: string; teams: Team[]; align?: 'left' | 'center' | 'right'; truncate?: boolean }) { const team = teamById(teams, teamId); if (!team) return null; return <span className={`flex min-w-0 items-center gap-2 ${align === 'center' ? 'justify-center text-center' : align === 'right' ? 'justify-end text-right' : ''}`}><TeamLetterBadge team={team} teams={teams} /><span className={`font-medium ${truncate ? 'truncate' : ''}`}>{team.displayName}</span></span>; }
function TeamBadge({ team, teams }: { team: Team; teams: Team[] }) { return <div className="min-w-0 text-center"><span className="flex justify-center"><TeamLetterBadge team={team} teams={teams} large /></span><h3 className="mt-3 text-[15px] font-semibold leading-tight sm:text-lg">{team.displayName}</h3></div>; }
function NextCard({ match, teams }: { match: Match; teams: Team[] }) { return <section className="card"><div className="flex items-center justify-between gap-4"><div><p className="eyebrow text-accent-strong">Следующий матч</p><h2 className="mt-1 text-lg font-semibold">Ориентировочно в {formatTime(match.plannedStart)}</h2></div><span className="shrink-0 rounded-xl bg-accent-soft px-3 py-2 text-sm font-semibold text-accent-strong">№ {match.order}</span></div><div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl bg-stone-soft px-4 py-4"><TeamIdentity teamId={match.teamAId} teams={teams} /><span className="text-xs font-bold text-muted">VS</span><TeamIdentity teamId={match.teamBId} teams={teams} align="right" /></div></section>; }

function MatchesView({ bundle }: { bundle: TournamentBundle }) { return <section className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8"><div><h2 className="page-title">Расписание и результаты</h2><p className="mt-2 text-sm text-muted">Время ориентировочное и сдвигается по ходу турнира.</p></div><div className="mt-6 space-y-3">{bundle.matches.map((match) => <MatchRow key={match.id} match={match} teams={bundle.teams} />)}</div></section>; }
function MatchRow({ match, teams }: { match: Match; teams: Team[] }) {
  const visualStatus = match.status === 'completed' ? 'completed' : match.status === 'live' ? 'live' : match.status === 'cancelled' ? 'cancelled' : 'upcoming';
  const status = {
    completed: { label: 'Прошёл', icon: <CheckCircle2 size={13} /> },
    live: { label: 'Сейчас', icon: <Radio size={13} /> },
    upcoming: { label: 'Будет', icon: <Clock3 size={13} /> },
    cancelled: { label: 'Отменён', icon: <Ban size={13} /> },
  }[visualStatus];
  const showScore = match.status === 'completed' || match.status === 'live';
  const hasTiebreak = match.score.forcedTiebreak || match.score.tiebreakA !== undefined || match.score.tiebreakB !== undefined;
  const games = match.status === 'completed' ? resultGames(match.score) : match.score;
  const scoreLabel = `${games.gamesA}:${games.gamesB}${hasTiebreak ? ` · ТБ ${match.score.tiebreakA ?? '—'}:${match.score.tiebreakB ?? '—'}` : ''}`;
  return <article className={`match-card match-card--${visualStatus}`}><div className="flex items-center justify-between gap-3 text-xs"><span className="match-status">{status.icon}{status.label}</span><span className="font-semibold text-muted">Матч № {match.order}</span><time className="ml-auto text-muted">{formatTime(match.plannedStart)}</time></div><div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3"><TeamIdentity teamId={match.teamAId} teams={teams} /><span className={`match-score match-score--${visualStatus}`}>{showScore ? scoreLabel : 'VS'}</span><TeamIdentity teamId={match.teamBId} teams={teams} align="right" /></div></article>;
}

function StandingsView({ bundle, standings }: { bundle: TournamentBundle; standings: ReturnType<typeof calculateStandings> }) { const needsTiebreak = standings.some((row) => row.requiresTiebreak); return <section className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8"><div><p className="eyebrow">Круговой турнир</p><h2 className="page-title">Турнирная таблица</h2></div>{needsTiebreak && <Notice>Для окончательного распределения отмеченных мест нужен дополнительный тай-брейк до 5 очков.</Notice>}<div className="card mt-6 overflow-x-auto"><div className="min-w-[560px]"><div className="grid grid-cols-[38px_1fr_repeat(5,54px)] gap-2 border-b border-line pb-3 text-center text-[10px] font-bold uppercase text-muted"><span>№</span><span className="text-left">Пара</span><span>И</span><span>В</span><span>П</span><span>Геймы</span><span>±</span></div><StandingsRows standings={standings} teams={bundle.teams} /></div></div><p className="mt-4 text-xs leading-relaxed text-muted">При равенстве двух пар учитывается состоявшаяся личная встреча; пока её не было — разница геймов, затем количество выигранных геймов. Для трёх и более пар сначала применяются эти два показателя; если остаются две пары, учитывается их личная встреча.</p></section>; }
function StandingsRows({ standings, teams, compact = false }: { standings: ReturnType<typeof calculateStandings>; teams: Team[]; compact?: boolean }) { if (compact) return <div className="mt-4 divide-y divide-line">{standings.map((row) => <div key={row.teamId} className="grid grid-cols-[28px_1fr_auto_auto] items-center gap-3 py-3.5 text-sm"><span className="font-semibold text-muted">{row.place}{row.requiresTiebreak ? '*' : ''}</span><TeamIdentity teamId={row.teamId} teams={teams} /><span className="text-muted">{row.wins}–{row.losses}</span><span className="w-8 text-right font-semibold text-accent-strong">{row.gameDifference > 0 ? '+' : ''}{row.gameDifference}</span></div>)}</div>; return <div className="divide-y divide-line">{standings.map((row) => <div key={row.teamId} className="grid grid-cols-[38px_1fr_repeat(5,54px)] items-center gap-2 py-3.5 text-center text-sm"><span className="font-semibold text-muted">{row.place}{row.requiresTiebreak ? '*' : ''}</span><TeamIdentity teamId={row.teamId} teams={teams} /><span>{row.played}</span><span className="font-semibold">{row.wins}</span><span>{row.losses}</span><span className="text-xs text-muted">{row.gamesWon}:{row.gamesLost}</span><span className="font-semibold text-accent-strong">{row.gameDifference > 0 ? '+' : ''}{row.gameDifference}</span></div>)}</div>; }

function AdminView({ data, notify }: { data: ReturnType<typeof useTournament>; notify: (message: string) => void }) {
  const { bundle } = data; const live = bundle.matches.find((match) => match.status === 'live'); const next = bundle.matches.find((match) => match.status === 'next') ?? bundle.matches.find((match) => match.status === 'scheduled');
  const [error, setError] = useState<string>(); const [pairError, setPairError] = useState<string>(); const [addingPair, setAddingPair] = useState(false); const [pair, setPair] = useState<[string, string]>(['', '']);
  const activeTeams = bundle.teams.filter((team) => team.active !== false);
  const act = async (operation: () => Promise<unknown>, message: string) => { try { setError(undefined); await operation(); notify(message); return true; } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить изменение'); return false; } };
  const startMatch = (match: Match) => act(() => data.mutateMatch(match.id, (current) => ({ ...current, status: 'live', actualStart: new Date().toISOString() }), 'match.started'), 'Матч начат');
  const finishMatch = async (match: Match) => { await act(async () => { await data.mutateMatch(match.id, (current) => ({ ...current, status: 'completed', actualEnd: new Date().toISOString(), winnerTeamId: winnerFromScore(current.score, current.teamAId, current.teamBId) }), 'match.completed'); if (next && next.id !== match.id) await data.mutateMatch(next.id, (current) => ({ ...current, status: 'next' }), 'match.called'); }, 'Результат сохранён'); };
  const moveMatch = (matchId: string, direction: -1 | 1) => {
    const sorted = [...bundle.matches].sort((a, b) => a.order - b.order);
    const index = sorted.findIndex((match) => match.id === matchId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= sorted.length) return;
    [sorted[index], sorted[target]] = [sorted[target], sorted[index]];
    const reordered = sorted.map((match, itemIndex) => ({ ...match, order: itemIndex + 1, plannedStartLocked: undefined }));
    const recalculated = recalculatePlannedTimes(reordered, bundle.tournament.matchDurationMinutes, bundle.tournament.turnaroundMinutes);
    act(() => data.saveSchedule(recalculated), 'Порядок матчей изменён');
  };
  const saveNextTime = (match: Match, time: string) => {
    const plannedStart = scheduledStartIso(bundle.tournament.date, time, bundle.tournament.timezone);
    const matches = reschedulePlannedTimes(bundle.matches, match.id, plannedStart, bundle.tournament.matchDurationMinutes, bundle.tournament.turnaroundMinutes);
    return act(() => data.saveSchedule(matches), 'Время и следующие матчи обновлены');
  };
  const exportData = () => { const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${bundle.tournament.id}-${bundle.tournament.date}.json`; link.click(); URL.revokeObjectURL(url); };
  const importData = async (file?: File) => { if (!file) return; try { const parsed = tournamentBundleSchema.parse(JSON.parse(await file.text())); await act(() => data.restore(parsed), 'Турнир восстановлен'); } catch { setError('Файл не похож на корректный экспорт Chill & Play.'); } };
  return <section className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8"><div className="flex items-center justify-between"><div><p className="eyebrow">Вы вошли как {data.admin?.displayName}</p><h2 className="page-title">Управление турниром</h2></div><button className="icon-button" aria-label="Выйти" onClick={data.logout}><LogOut size={18} /></button></div>{data.isDemo && <Notice>Демо-режим: изменения хранятся только на этом устройстве. PIN: <strong>12345678</strong>.</Notice>}{error && <Notice tone="error">{error}</Notice>}<div className="mt-5 space-y-5">
    <section className="card"><p className="eyebrow">{live ? 'Текущий матч' : 'Следующий матч'}</p>{live ? <ScoreEditor key={`${live.id}-${live.revision}`} match={live} teams={bundle.teams} onChange={(nextScore) => act(() => data.mutateMatch(live.id, (match) => ({ ...match, score: nextScore }), 'score.changed'), 'Счёт обновлён')} onFinish={() => finishMatch(live)} /> : next ? <div className="mt-4"><MatchRow match={next} teams={bundle.teams} /><MatchTimeEditor key={`${next.id}-${next.plannedStart}`} match={next} timeZone={bundle.tournament.timezone} onSave={(time) => saveNextTime(next, time)} /><button className="primary-button mt-4 w-full" onClick={() => startMatch(next)}><Play size={17} /> Начать матч</button></div> : <p className="mt-3 text-sm text-muted">Все матчи завершены.</p>}{live && next && <div className="mt-6 border-t border-line pt-5"><p className="eyebrow">Следующий матч</p><div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm"><TeamIdentity teamId={next.teamAId} teams={bundle.teams} /><span className="text-muted">—</span><TeamIdentity teamId={next.teamBId} teams={bundle.teams} align="right" /></div><MatchTimeEditor key={`${next.id}-${next.plannedStart}`} match={next} timeZone={bundle.tournament.timezone} onSave={(time) => saveNextTime(next, time)} /></div>}</section>
    <section className="card"><div className="flex items-center justify-between"><div><p className="eyebrow">Состав</p><h3 className="section-title">Участники и пары</h3></div><span className="rounded-full bg-stone-soft px-3 py-1 text-xs font-semibold text-muted">{activeTeams.length} пар</span></div><form className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={async (event) => { event.preventDefault(); try { setAddingPair(true); setPairError(undefined); await data.addTeam(pair[0], pair[1]); setPair(['', '']); notify('Пара добавлена'); } catch (cause) { setPairError(cause instanceof Error ? cause.message : 'Не удалось добавить пару'); } finally { setAddingPair(false); } }}><input className="field" value={pair[0]} onChange={(event) => setPair([event.target.value, pair[1]])} placeholder="Первый игрок" aria-label="Первый игрок" disabled={addingPair} /><input className="field" value={pair[1]} onChange={(event) => setPair([pair[0], event.target.value])} placeholder="Второй игрок" aria-label="Второй игрок" disabled={addingPair} /><button className="primary-button disabled:cursor-not-allowed disabled:opacity-50" type="submit" disabled={addingPair}><Plus size={16} /> {addingPair ? 'Добавляем…' : 'Добавить'}</button></form>{pairError && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{pairError}</p>}<div className="mt-4 divide-y divide-line">{activeTeams.map((team) => <div key={team.id} className="flex items-center gap-3 py-3 text-sm"><span className="grid h-7 w-7 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent-strong">{teamLetter(team, bundle.teams)}</span><span className="min-w-0 flex-1 font-medium">{team.displayName}</span><button className="icon-button h-8 w-8 border-transparent bg-transparent text-muted hover:border-red-100 hover:bg-red-50 hover:text-red-600" aria-label={`Удалить пару ${team.displayName}`} onClick={() => { if (window.confirm(`Удалить пару «${team.displayName}»? Её будущие матчи будут отменены.`)) void act(() => data.removeTeam(team.id), 'Пара удалена'); }}><Trash2 size={15} /></button></div>)}</div></section>
    <section className="card"><p className="eyebrow">Расписание</p><h3 className="section-title">{bundle.matches.length} матчей</h3><p className="mt-2 text-sm text-muted">Генерация создаст новый полный круг в фиксированном порядке. Стрелками можно менять очередь вручную.</p><button className="secondary-button mt-4" onClick={() => act(data.regenerateSchedule, 'Расписание создано')}><RefreshCcw size={16} /> Сгенерировать заново</button><div className="mt-4 max-h-80 divide-y divide-line overflow-y-auto">{[...bundle.matches].sort((a, b) => a.order - b.order).map((match, index) => <div key={match.id} className="grid grid-cols-[28px_1fr_auto] items-center gap-2 py-2.5 text-xs"><span className="font-semibold text-muted">{match.order}</span><div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-2"><TeamIdentity teamId={match.teamAId} teams={bundle.teams} truncate /><span className="text-muted">—</span><TeamIdentity teamId={match.teamBId} teams={bundle.teams} align="right" truncate /></div><div className="flex gap-1"><button className="mini-button" disabled={index === 0} onClick={() => moveMatch(match.id, -1)} aria-label="Поднять матч">↑</button><button className="mini-button" disabled={index === bundle.matches.length - 1} onClick={() => moveMatch(match.id, 1)} aria-label="Опустить матч">↓</button></div></div>)}</div></section>
    <section className="card"><p className="eyebrow">Резервная копия</p><h3 className="section-title">Экспорт и восстановление</h3><div className="mt-4 flex flex-wrap gap-2"><button className="secondary-button" onClick={exportData}><Download size={16} /> Скачать JSON</button><label className="secondary-button cursor-pointer"><Upload size={16} /> Восстановить<input type="file" accept="application/json" className="sr-only" onChange={(event) => importData(event.target.files?.[0])} /></label>{data.isDemo && <button className="secondary-button" onClick={data.resetDemo}><RefreshCcw size={16} /> Сбросить демо</button>}</div></section>
  </div></section>;
}

function MatchTimeEditor({ match, timeZone, onSave }: { match: Match; timeZone: string; onSave: (time: string) => Promise<unknown> }) {
  const [time, setTime] = useState(() => formatTimeInput(match.plannedStart, timeZone));
  const [busy, setBusy] = useState(false);
  return <form className="mt-4" onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { await onSave(time); } finally { setBusy(false); } }}><div className="flex items-end gap-2"><label className="min-w-0 flex-1"><span className="field-label">Время начала</span><input type="time" required className="field mt-1.5 w-full" value={time} onChange={(event) => setTime(event.target.value)} /></label><button className="secondary-button min-h-11" type="submit" disabled={busy}><Clock3 size={16} /> {busy ? 'Сохраняем…' : 'Сохранить'}</button></div><p className="mt-2 text-xs text-muted">Все более поздние матчи сдвинутся вместе с ним.</p></form>;
}

function ScoreEditor({ match, teams, onChange, onFinish }: { match: Match; teams: Team[]; onChange: (score: Match['score']) => void; onFinish: () => void }) {
  const [working, setWorking] = useState(match.score);
  const update = (side: 'A' | 'B', delta: 1 | -1) => { const next = changeGames(working, side, delta); if (next === working) return; setWorking(next); onChange(next); };
  const regularTiebreak = working.gamesA === 5 && working.gamesB === 5;
  const forcedTiebreak = working.forcedTiebreak === true;
  const needsTie = regularTiebreak || forcedTiebreak;
  const canForceTiebreak = working.gamesA === working.gamesB && working.gamesA < 5;
  const hasTiebreakScore = working.tiebreakA !== undefined || working.tiebreakB !== undefined;
  const setScore = (next: Match['score']) => { setWorking(next); onChange(next); };
  const forceTiebreak = () => setScore({ ...working, forcedTiebreak: true });
  const resetTiebreak = () => setScore({ gamesA: working.gamesA, gamesB: working.gamesB });
  const updateTiebreak = (side: 'A' | 'B', value: string) => {
    const field = side === 'A' ? 'tiebreakA' : 'tiebreakB';
    const numericValue = Number(value);
    const points = value === '' || !Number.isFinite(numericValue) ? undefined : Math.max(0, Math.min(5, Math.trunc(numericValue)));
    const next = { ...working, [field]: points };
    setScore(next);
  };
  const gamesLocked = forcedTiebreak || hasTiebreakScore;
  return <div className="mt-5"><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3"><ScoreSide teamId={match.teamAId} teams={teams} score={working.gamesA} disabled={gamesLocked} onMinus={() => update('A', -1)} onPlus={() => update('A', 1)} /><span className="text-xl text-line-strong">:</span><ScoreSide teamId={match.teamBId} teams={teams} score={working.gamesB} disabled={gamesLocked} onMinus={() => update('B', -1)} onPlus={() => update('B', 1)} /></div>{!needsTie && <div className="mt-4"><button className="secondary-button w-full disabled:cursor-not-allowed disabled:opacity-40" type="button" disabled={!canForceTiebreak} onClick={forceTiebreak}><Clock3 size={16} /> Принудительно начать тай-брейк</button>{!canForceTiebreak && <p className="mt-2 text-center text-xs text-muted">По времени тай-брейк можно начать только при равном счёте по геймам.</p>}</div>}{needsTie && <div className="mt-4 rounded-2xl bg-stone-soft p-4"><p className="mb-1 text-center text-xs font-semibold text-muted">{forcedTiebreak ? 'Тай-брейк по времени до 5 очков' : 'Тай-брейк до 5 очков'}</p><p className="mb-3 text-center text-xs text-muted">При 4:4 следующее очко решающее</p><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3"><input type="number" min="0" max="5" step="1" className="field text-center" inputMode="numeric" value={working.tiebreakA ?? ''} onChange={(event) => updateTiebreak('A', event.target.value)} /><span>:</span><input type="number" min="0" max="5" step="1" className="field text-center" inputMode="numeric" value={working.tiebreakB ?? ''} onChange={(event) => updateTiebreak('B', event.target.value)} /></div>{(forcedTiebreak || hasTiebreakScore) && <button className="secondary-button mt-3 w-full" type="button" onClick={resetTiebreak}><X size={16} /> {forcedTiebreak ? 'Отменить принудительный тай-брейк' : 'Исправить счёт по геймам'}</button>}</div>}<button className="primary-button mt-5 w-full" onClick={onFinish}><Check size={17} /> Завершить и сохранить</button></div>;
}
function ScoreSide({ teamId, teams, score, disabled = false, onMinus, onPlus }: { teamId: string; teams: Team[]; score: number; disabled?: boolean; onMinus: () => void; onPlus: () => void }) { const name = teamById(teams, teamId)?.displayName ?? ''; return <div className="text-center"><div className="min-h-10 text-sm leading-tight"><TeamIdentity teamId={teamId} teams={teams} align="center" /></div><div className="mt-3 flex items-center justify-center gap-2"><button className="score-button disabled:cursor-not-allowed disabled:opacity-40" disabled={disabled} onClick={onMinus} aria-label={`Уменьшить счёт ${name}`}><Minus size={18} /></button><strong className="w-10 text-4xl tabular-nums">{score}</strong><button className="score-button bg-accent-soft text-accent-strong disabled:cursor-not-allowed disabled:opacity-40" disabled={disabled} onClick={onPlus} aria-label={`Увеличить счёт ${name}`}><Plus size={18} /></button></div></div>; }

function LoginModal({ isDemo, onClose, onLogin }: { isDemo: boolean; onClose: () => void; onLogin: (login: string, pin: string) => Promise<unknown> }) {
  const [login, setLogin] = useState(isDemo ? 'admin' : ''); const [pin, setPin] = useState(isDemo ? '12345678' : ''); const [error, setError] = useState<string>(); const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); try { setBusy(true); setError(undefined); await onLogin(login, pin); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось войти'); } finally { setBusy(false); } };
  return <div className="fixed inset-0 z-50 grid place-items-end bg-ink/25 p-0 backdrop-blur-sm sm:place-items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby="login-title" className="w-full rounded-t-[28px] bg-white p-6 shadow-2xl sm:max-w-sm sm:rounded-[28px]"><div className="flex items-start justify-between"><h2 id="login-title" className="section-title">Вход администратора</h2><button className="icon-button" aria-label="Закрыть" onClick={onClose}><X size={18} /></button></div><form className="mt-6 space-y-3" onSubmit={submit}><label className="block"><span className="field-label">Логин</span><input autoFocus autoComplete="username" className="field mt-1.5 w-full" value={login} onChange={(event) => setLogin(event.target.value)} /></label><label className="block"><span className="field-label">8-значный PIN</span><input type="password" inputMode="numeric" autoComplete="current-password" maxLength={8} className="field mt-1.5 w-full tracking-[0.25em]" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /></label>{error && <p className="text-sm font-medium text-red-600">{error}</p>}<button disabled={busy || login.length < 2 || pin.length !== 8} className="primary-button w-full disabled:cursor-not-allowed disabled:opacity-50" type="submit">{busy ? 'Входим…' : 'Войти'}</button>{isDemo && <p className="text-center text-xs text-muted">Демо-доступ уже заполнен.</p>}</form></section></div>;
}

function NavButton({ active, label, icon, onClick }: { active: boolean; label: string; icon: React.ReactNode; onClick: () => void }) { return <button className={`flex flex-col items-center rounded-xl px-2 py-1.5 text-[11px] font-semibold ${active ? 'text-accent-strong' : 'text-muted'}`} onClick={onClick}>{icon}<span className="mt-1">{label}</span></button>; }
function Notice({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'error' }) { return <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${tone === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-accent-border bg-accent-soft text-accent-strong'}`}>{children}</div>; }
