import type { Participant, Team, TournamentBundle } from './types';

export function teamLetterFromIndex(index: number) {
  let value = index + 1;
  let letter = '';
  while (value > 0) {
    value -= 1;
    letter = String.fromCharCode(65 + (value % 26)) + letter;
    value = Math.floor(value / 26);
  }
  return letter;
}

export function teamLetter(team: Team, teams: Team[]) {
  return team.letter ?? teamLetterFromIndex(Math.max(0, teams.findIndex((item) => item.id === team.id)));
}

export function teamDisplayName(team: Team | undefined, teams: Team[]) {
  return team ? `${teamLetter(team, teams)} · ${team.displayName}` : '';
}

export function nextTeamLetter(teams: Team[]) {
  const used = new Set(teams.filter((team) => team.active !== false).map((team) => teamLetter(team, teams)));
  let index = 0;
  while (used.has(teamLetterFromIndex(index))) index += 1;
  return teamLetterFromIndex(index);
}

export function addTeamToBundle(
  current: TournamentBundle,
  firstName: string,
  secondName: string,
  createId: () => string = () => crypto.randomUUID(),
) {
  const names = [firstName.trim(), secondName.trim()] as const;
  if (names.some((name) => name.length < 2)) throw new Error('Введите имена обоих игроков');
  if (names[0].localeCompare(names[1], 'ru', { sensitivity: 'accent' }) === 0) throw new Error('В паре должны быть два разных игрока');

  const activeNames = new Set(current.participants
    .filter((participant) => participant.active)
    .map((participant) => participant.name.toLocaleLowerCase('ru')));
  if (names.some((name) => activeNames.has(name.toLocaleLowerCase('ru')))) throw new Error('Игрок с таким именем уже добавлен');

  const participants: [Participant, Participant] = names.map((name) => ({ id: createId(), name, active: true })) as [Participant, Participant];
  const team: Team = {
    id: createId(),
    participantIds: [participants[0].id, participants[1].id],
    displayName: `${names[0]} · ${names[1]}`,
    letter: nextTeamLetter(current.teams),
    active: true,
  };
  return {
    ...current,
    participants: [...current.participants, ...participants],
    teams: [...current.teams, team],
  };
}
