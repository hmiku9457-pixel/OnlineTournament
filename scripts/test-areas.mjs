import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Coarse, overlapping selections. Full regression always uses Vitest discovery.
export const areas = {
  rules: /^(bracket|breakStages|finalPlacements|group|knockout|participantProgress|phaseReview|playerRest|postCreationQualification|prestartPhase|recommendationQualification|roundRobin|rules|runtimeKnockout|scoreSportSwiss|seeded|sportDisciplines|standings|swiss|turnover|withdrawal)/i,
  participants: /^(creation.*|drawAction|eventRoster|groupQualification|knockoutWithdrawal|participant|playerRest|prestartRoster|seeded|sportDisciplines|swissPlayer|uxFinalize|withdrawal)/i,
  results: /^(approvalResult|bracketSet|directorApproval|flowResult|localDirector|localModeRound|matchPresentation|matchVisual|onlineMatchCalls|playerGame|playerReport|playerCalls|resultCorrection|roundRobinHistory|runtimeAdministration|score|setEntry|shortSet|sportScoring|standings|swiss.*(Cutoff|History|Standings|Qualification)|tournamentControlOperations|turnover|uxFinalize|withdrawalScoring|finalStandings)/i,
  events: /^(control|director|event|localDirector|multiDayDirector|pauseStart|sidebar|tableLocks|technicalSlot|tournamentControl|tournamentHall|tournamentPause|tournamentPlanned|venue|workspaceTournament)/i,
  storage: /^(creationDraft|creationRevision|eventBackup|eventMembership|eventTestCopy|localDirectorIntegrity|localModeRound|participantIdentity|remoteTournamentStorage|technicalSlotStorage|tournamentBackup|tournamentStorage|workspace)/i,
  online: /^(online|playerCalls|playerReport|publicMatch|remoteTournamentStorage|workspace|eventBackup)/i,
  presentation: /^(approvalResult|bracketViewport|breakStart|calendar|clockTime|controlOverview|drawAction|finalStandings|fixedBreak|flowResult|groupLabels|inlinePhaseBreak|matchPresentation|matchVisual|onlineMatchViews|playingDayPause|projectionLayout|publicMatch|recommendationSettings|roundRobinMatrix|setEntry|sidebar|swiss.*(Modal|RoundCard|Ui|PlayerHistory)|tournamentControlHelp|tournamentDashboard|tournamentHall|tournamentPauseBanner|tournamentPlanned|venue|withdrawalTiming)/i,
  creation: /^(breakStages|breakStart|calendar|clock|creation|drawAction|fixedBreak|inlinePhase|linkedCreation|playingDay|playingDays|postCreation|prestart|recommendation|seededDraw|tournamentCreation|tournamentPlanning|tableLocks|venue)/i,
};

export function discoverTests(root, directory = join(root, 'tests')) {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const file = join(directory, entry.name);
      return entry.isDirectory() ? discoverTests(root, file)
        : /\.test\.tsx?$/.test(entry.name) ? [relative(root, file).split(sep).join('/')] : [];
    }).sort();
}

export function selectTests(files, names) {
  for (const name of names) {
    if (!Object.hasOwn(areas, name) && name !== 'unclassified')
      throw Error('Unknown area: ' + name + '. Run npm run test:areas.');
  }
  return files.filter(file => {
    const basename = file.split('/').at(-1);
    return names.some(name => name === 'unclassified'
      ? !Object.values(areas).some(pattern => pattern.test(basename))
      : areas[name].test(basename));
  });
}
