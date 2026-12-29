import { describe, expect, it } from 'vitest';
import type { DemoTournament } from '@/data/demoTournaments';
import { createPrestartPhase, estimatePrestartDuration, hasStartedAnyStage, initialPrestartPhases,
  normalizePrestartPhases, recommendedPrestartGroupCount, getFirstPhaseRecommendationWarning, validatePrestartPhases } from '@/domain/prestartPhasePlanning';

const tournament: DemoTournament = {
  id: 'test', name: 'Turnier', subtitle: '', status: 'READY', visibility: 'PRIVATE',
  sport: 'Tischtennis', discipline: 'SINGLES', participants: 19, tables: 6,
  activeTables: 0, runningMatches: 0, openConfirmations: 0,
  phasesLabel: '', estimatedDuration: '', lastUpdate: '', hasStarted: false,
  stages: [
    { id: 'a', tournamentId: 'test', name: 'Gruppen', type: 'GROUPS', orderIndex: 0,
      bestOf: 1, settings: { entrants: 19, groups: 8 }, advancement: { type: 'top_n', value: 12 } },
    { id: 'b', tournamentId: 'test', name: 'Schweizer', type: 'SWISS', orderIndex: 1,
      bestOf: 1, settings: { entrants: 12, rounds: 7 }, advancement: { type: 'top_n', value: 8 } },
    { id: 'c', tournamentId: 'test', name: 'K.-o.', type: 'KNOCKOUT', orderIndex: 2,
      bestOf: 5, settings: { entrants: 8, roundBestOf: '3,5,5' }, advancement: { type: 'manual', value: 0 } },
  ],
  areas: [], participantNames: Array.from({ length: 19 }, (_, i) => 'Spieler ' + (i + 1)),
};

describe('replan before tournament start', () => {
  it('takes the actual active field and bounds every subsequent qualification', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 7);
    expect(phases.map((phase) => phase.entrantCount)).toEqual([7, 7, 7]);
    expect(phases[0].groupCount).toBe(8); // unsafe group setting is not silently rewritten
    expect(validatePrestartPhases(phases, 7)).toContain(
      'Phase 1: Die Gruppenanzahl muss zwischen 2 und 3 liegen (mindestens zwei pro Gruppe).');
    expect(phases[2].knockoutBestOf.length).toBe(3);
  });

  it('flags too many Swiss rounds and accepts a recommended correction', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 4);
    expect(validatePrestartPhases(phases, 4).some((issue) => issue.includes('Schweizer Runden'))).toBe(true);
    phases[0].groupCount = 2;
    phases[1].swissRounds = 3;
    expect(validatePrestartPhases(phases, 4)).toEqual([]);
  });

  it('enforces two Swiss rounds in the pre-start editor and requires three entrants', () => {
    const swiss = createPrestartPhase('SWISS', 3);
    expect(swiss.swissRounds).toBe(2);
    expect(validatePrestartPhases([swiss], 3)).toEqual([]);
    swiss.swissRounds = 1;
    expect(validatePrestartPhases([swiss], 3)).toContain(
      'Phase 1: Schweizer Runden müssen zwischen 2 und 2 liegen.');
    swiss.swissRounds = 2;
    swiss.entrantCount = 2;
    expect(validatePrestartPhases([swiss], 2)).toContain(
      'Phase 1: Für das Schweizer System sind mindestens 3 Teilnehmer erforderlich.');
  });

  it('recommends groups with the following qualification count', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 19);
    expect(recommendedPrestartGroupCount(phases, 0)).toBe(4);
  });

  it('warns only when the first-phase recommendation actually differs after a roster change', () => {
    const groups = { ...tournament, stages: tournament.stages.map((stage, index) =>
      index === 0 ? { ...stage, settings: { ...stage.settings, groups: 4 } } : stage) };
    expect(getFirstPhaseRecommendationWarning(tournament, 19)).toBeNull(); // Kein Teilnehmerwechsel
    expect(getFirstPhaseRecommendationWarning(groups, 19)).toBeNull(); // Abweichende Wunschplanung allein genügt nicht
    expect(getFirstPhaseRecommendationWarning(groups, 18)).toBeNull();
    expect(getFirstPhaseRecommendationWarning(groups, 7)).toContain('Gruppen empfohlen');
    expect(getFirstPhaseRecommendationWarning(groups, 3)).toContain('mindestens vier');
    expect(getFirstPhaseRecommendationWarning(groups, 1)).toContain('weniger als zwei');

    const swiss = { ...tournament, stages: [
      { ...tournament.stages[1], orderIndex: 0, settings: { entrants: 8, rounds: 3 } },
    ] };
    expect(getFirstPhaseRecommendationWarning(swiss, 7)).toBeNull();
    expect(getFirstPhaseRecommendationWarning(swiss, 4)).toContain('Schweizer Runden empfohlen');

    const knockout = { ...tournament, stages: [
      { ...tournament.stages[2], orderIndex: 0, settings: { entrants: 9, roundBestOf: '3,3,3,3' } },
    ] };
    expect(getFirstPhaseRecommendationWarning(knockout, 8)).toContain('statt 4 Runden');
    expect(getFirstPhaseRecommendationWarning(knockout, 10)).toBeNull();

    const roundRobin = { ...tournament, stages: [
      { ...tournament.stages[0], type: 'ROUND_ROBIN' as const, settings: { entrants: 19 } },
    ] };
    expect(getFirstPhaseRecommendationWarning(roundRobin, 18)).toBeNull();
    expect(getFirstPhaseRecommendationWarning({ ...groups, hasStarted: true }, 7)).toBeNull();
  });

  it('prevents invalid phase ordering and no-player scenarios', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 1);
    expect(validatePrestartPhases(phases, 1)[0]).toContain('Mindestens zwei');
    const valid = normalizePrestartPhases(initialPrestartPhases(tournament), 12);
    valid[0].groupCount = 3;
    valid[1].swissRounds = 5;
    valid.splice(0, 0, createPrestartPhase('BREAK', 12));
    expect(validatePrestartPhases(valid, 12)).toContain('Eine Pause muss zwischen zwei Spielphasen stehen.');
  });

  it('validiert die neue Pausenart mit Uhrzeit getrennt von Minuten und Spieltagsende', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 12);
    phases[0].groupCount = 3;
    phases[1].swissRounds = 5;
    const pause = createPrestartPhase('BREAK', 12);
    pause.breakKind = 'until';
    pause.breakUntil = '14:30';
    phases.splice(1, 0, pause);
    expect(validatePrestartPhases(phases, 12)).toEqual([]);
    pause.breakUntil = '25:99';
    expect(validatePrestartPhases(phases, 12)).toContain('Phase 2: Für „Pause bis“ ist eine gültige Uhrzeit (HH:MM) erforderlich.');
    pause.breakUntil = '14:30';
    expect(validatePrestartPhases(phases, 12)).toEqual([]);
  });

  it('retains explicit continuation dates from stored overnight stages', () => {
    const withOvernight = {
      ...tournament,
      stages: [
        tournament.stages[0],
        {
          ...tournament.stages[1],
          id: 'overnight',
          name: 'Pause',
          type: 'BREAK' as const,
          settings: {
            entrants: 12,
            breakKind: 'overnight',
            nextDayStart: '10:15',
            nextDayDate: '2026-11-07',
          },
        },
        { ...tournament.stages[2], orderIndex: 3 },
      ],
    };
    const drafts = initialPrestartPhases(withOvernight);
    expect(drafts[1].nextDayDate).toBe('2026-11-07');
    expect(drafts[1].nextDayStart).toBe('10:15');
    expect(createPrestartPhase('BREAK', 12).nextDayDate).toBe('');
    drafts[1].nextDayDate = 'not-a-date';
    expect(validatePrestartPhases(drafts, 19).some((error) => error.includes('Fortsetzungsdatum'))).toBe(true);
  });

  it('keeps set duration estimates sport aware and blocks edits after start', () => {
    const phases = normalizePrestartPhases(initialPrestartPhases(tournament), 19);
    expect(estimatePrestartDuration(tournament, phases)).toBeGreaterThan(0);
    expect(hasStartedAnyStage(tournament, [])).toBe(false);
    expect(hasStartedAnyStage(tournament, ['a'])).toBe(true);
    expect(hasStartedAnyStage({ ...tournament, hasStarted: true }, [])).toBe(true);
  });
});

import {phaseChanges} from '@/domain/phaseChanges'
import {changedGroupRecommendationMessage} from '@/domain/tournamentCreation'
it('EP6.2 · only shows actual changes by stage identity and includes consequences',()=>{
 const before=initialPrestartPhases(tournament)
 expect(phaseChanges(before,structuredClone(before))).toEqual([])
 const after=structuredClone(before)
 after[0].groupCount=4
 after[1].entrantCount=10
 after[2].knockoutBestOf[1]=7
 const changes=phaseChanges(before,after)
 expect(changes[0].rows).toEqual([['Gruppenanzahl','8','4']])
 expect(changes[1].rows).toEqual([['Teilnehmer','12','10']])
 expect(changes[2].rows[0][2]).toContain('BO7')
 expect(phaseChanges(before,[after[2],{...after[1],id:'neu'}]).map(c=>c.title).join()).toMatch(/Verschoben.*Hinzugefügt.*Entfernt/)
})
it('EP6.2 · group hint compares current distribution and qualification without changing either',()=>{
 expect(changedGroupRecommendationMessage(19,3,8)).toContain('4 Gruppen')
 expect(changedGroupRecommendationMessage(19,4,8)).toBeNull()
})
