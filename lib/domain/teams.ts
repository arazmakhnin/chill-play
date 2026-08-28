import type { Team } from './types';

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
