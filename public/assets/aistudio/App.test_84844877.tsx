declare const describe: (name: string, fn: () => void) => void;
declare const it: (name: string, fn: () => void) => void;
declare const expect: (actual: unknown) => {
  toBe: (expected: unknown) => void;
  toEqual: (expected: unknown) => void;
  toBeNull: () => void;
  toContain: (expected: unknown) => void;
};

import {
  ALL_ROLES,
  calculateRoundResult,
  ChitsTournamentGameState,
  createHostSecretDeck,
  createInitialChits,
  HostSecretDeck,
  reduceChitsAction,
  RoleId,
} from './chitsEngine';

function createPlayingState(
  activePlayerIds: string[] = ['player-1', 'player-2', 'player-3'],
  roundId = 'round-test-1',
): ChitsTournamentGameState {
  const lcTotals: Record<string, number> = {};
  const scores: Record<string, number> = {};
  const standings: Record<string, number> = {};
  activePlayerIds.forEach((id) => {
    lcTotals[id] = 0;
    scores[id] = 0;
    standings[id] = 0;
  });

  return {
    status: 'PLAYING',
    tick: 1,
    round: 1,
    maxRounds: 3,
    activePlayerIds,
    queue: [],
    forfeitedPlayerIds: [],
    scores,
    winnerId: null,
    standings,
    tournamentWinnerId: null,
    isForfeit: false,
    forfeiterId: null,
    activePlayerIndex: 0,
    turnNumber: 1,
    phase: 'CHIT_DRAW',
    roundId,
    chits: createInitialChits(5),
    pendingChitIndex: null,
    policePlayerId: null,
    policeChitIndex: null,
    policeGuessChitIndex: null,
    roundResult: null,
    lcTotals,
    scoredRoundIds: [],
    customNames: {},
  };
}

describe('Chits Turn-Based Parlor Engine', () => {
  it('advances activePlayerIndex and turnNumber on valid PICK_CHIT and CONFIRM_CHIT while masking roles', () => {
    const players = ['player-1', 'player-2'];
    const deck = createHostSecretDeck('r1', players.length, () => 0);
    let state = createPlayingState(players, 'r1');

    // Player 1 picks chit 0
    const pick1 = reduceChitsAction(
      state,
      'player-1',
      {type: 'PICK_CHIT', payload: {chitIndex: 0}},
      deck,
      true,
    );
    expect(pick1.stateChanged).toBe(true);
    expect(pick1.nextState.pendingChitIndex).toBe(0);
    expect(pick1.nextState.chits[0].claimedByPlayerId).toBe('player-1');
    // Strict private secrecy: public revealedRole remains null during CHIT_DRAW
    expect(pick1.nextState.chits[0].revealedRole).toBeNull();
    expect(pick1.privateReveal?.targetPlayerId).toBe('player-1');
    expect(pick1.privateReveal?.role).toBe('POLICE');

    // Player 1 confirms chit -> turn advances to Player 2
    state = pick1.nextState;
    const confirm1 = reduceChitsAction(
      state,
      'player-1',
      {type: 'CONFIRM_CHIT', payload: {}},
      deck,
      true,
    );
    expect(confirm1.stateChanged).toBe(true);
    expect(confirm1.nextState.activePlayerIndex).toBe(1);
    expect(confirm1.nextState.turnNumber).toBe(2);
    expect(confirm1.nextState.chits[0].confirmed).toBe(true);
    expect(confirm1.nextState.phase).toBe('CHIT_DRAW');
  });

  it('strictly rejects out-of-turn actions from non-active players without mutating state', () => {
    const players = ['player-1', 'player-2'];
    const deck = createHostSecretDeck('r2', players.length, () => 0);
    const state = createPlayingState(players, 'r2');

    // Player 2 attempts to pick during Player 1's turn
    const rejectedPick = reduceChitsAction(
      state,
      'player-2',
      {type: 'PICK_CHIT', payload: {chitIndex: 2}},
      deck,
      false,
    );
    expect(rejectedPick.stateChanged).toBe(false);
    expect(rejectedPick.nextState).toEqual(state);

    // Player 2 attempts to confirm out of turn
    const rejectedConfirm = reduceChitsAction(
      state,
      'player-2',
      {type: 'CONFIRM_CHIT', payload: {}},
      deck,
      false,
    );
    expect(rejectedConfirm.stateChanged).toBe(false);
    expect(rejectedConfirm.nextState).toEqual(state);
  });

  it('transitions to DEDUCTION revealing only Police, enforces one-shot Police guess, and scores Rule A (Police Correct)', () => {
    const players = ['p1', 'p2', 'p3', 'p4', 'p5'];
    const deck: HostSecretDeck = {
      roundId: 'r-rule-a',
      chitRoles: {},
      policeTurnSlot: 0, // p1 gets POLICE
      nonPoliceQueue: ['DONGA', 'RAJA', 'RANI', 'MANTRI'],
    };
    let state = createPlayingState(players, 'r-rule-a');

    // All 5 players pick and confirm chits 0..4 in turn order
    for (let i = 0; i < players.length; i++) {
      const pid = players[i];
      const pick = reduceChitsAction(
        state,
        pid,
        {type: 'PICK_CHIT', payload: {chitIndex: i}},
        deck,
        i === 0,
      );
      expect(pick.stateChanged).toBe(true);
      state = pick.nextState;

      const confirm = reduceChitsAction(
        state,
        pid,
        {type: 'CONFIRM_CHIT', payload: {}},
        deck,
        i === 0,
      );
      expect(confirm.stateChanged).toBe(true);
      state = confirm.nextState;
    }

    // Now in DEDUCTION: Police (p1) is active and ONLY Police chit is publicly revealed
    expect(state.phase).toBe('DEDUCTION');
    expect(state.policePlayerId).toBe('p1');
    expect(state.activePlayerIds[state.activePlayerIndex]).toBe('p1');
    expect(state.chits[0].revealedRole).toBe('POLICE');
    expect(state.chits[1].revealedRole).toBeNull();
    expect(state.chits[2].revealedRole).toBeNull();

    // Non-police player (p2) cannot submit guess
    const badGuess = reduceChitsAction(
      state,
      'p2',
      {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 1}},
      deck,
      false,
    );
    expect(badGuess.stateChanged).toBe(false);

    // Police guesses chit 1 (actual DONGA -> p2) -> Rule A applies!
    const correctGuess = reduceChitsAction(
      state,
      'p1',
      {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 1}},
      deck,
      true,
    );
    expect(correctGuess.stateChanged).toBe(true);
    state = correctGuess.nextState;
    expect(state.phase).toBe('RESULT');
    expect(state.roundResult?.policeCorrect).toBe(true);
    expect(state.roundResult?.playerPointsAwarded).toEqual({
      p1: 5, // Police +5
      p2: 0, // Donga 0
      p3: 3, // Raja +3
      p4: 3, // Rani +3
      p5: 3, // Mantri +3
    });
    expect(state.lcTotals).toEqual({
      p1: 5,
      p2: 0,
      p3: 3,
      p4: 3,
      p5: 3,
    });
    expect(state.roundResult?.roundWinnerId).toBe('p1');

    // All 5 roles are revealed publicly on RESULT
    const revealedRoles = state.chits.map((c) => c.revealedRole);
    ALL_ROLES.forEach((role) => {
      expect(revealedRoles).toContain(role);
    });

    // Second guess is rejected (one-shot + idempotent round-ID guard)
    const secondGuess = reduceChitsAction(
      state,
      'p1',
      {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 2}},
      deck,
      true,
    );
    expect(secondGuess.stateChanged).toBe(false);

    // Host FINISH_ROUND triggers hostEndMatch winner resolution
    const finishOutcome = reduceChitsAction(
      state,
      'p1',
      {type: 'FINISH_ROUND', payload: {}},
      deck,
      true,
    );
    expect(finishOutcome.shouldEndMatch?.winnerId).toBe('p1');
  });

  it('scores Rule B accurately when Police guesses wrong (Police 0, Donga +5, all Royals +3 including wrongly accused)', () => {
    const chits = createInitialChits(5).map((c, idx) => ({
      ...c,
      claimedByPlayerId: `p${idx + 1}`,
      confirmed: true,
    }));
    const roles: Record<number, RoleId> = {
      0: 'POLICE',
      1: 'DONGA',
      2: 'RAJA',
      3: 'RANI',
      4: 'MANTRI',
    };
    // Police accuses Raja (chit index 2) instead of Donga (chit index 1)
    const summary = calculateRoundResult(
      'r-rule-b',
      chits,
      roles,
      2,
      ['p1', 'p2', 'p3', 'p4', 'p5'],
    );
    expect(summary.policeCorrect).toBe(false);
    expect(summary.playerPointsAwarded).toEqual({
      p1: 0, // Police 0
      p2: 5, // Donga +5
      p3: 3, // Wrongly accused Raja still +3
      p4: 3, // Rani +3
      p5: 3, // Mantri +3
    });
    expect(summary.roundWinnerId).toBe('p2');
  });
});
