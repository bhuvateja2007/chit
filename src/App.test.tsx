import test from 'node:test';
import assert from 'node:assert/strict';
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
import {STRICT_PLAYER_COUNT} from './constants';

const FIVE_PLAYERS = ['player-1', 'player-2', 'player-3', 'player-4', 'player-5'];

function createPlayingState(
  activePlayerIds: string[] = FIVE_PLAYERS,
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
    chits: createInitialChits(STRICT_PLAYER_COUNT),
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

test('Chits Turn-Based 5-Player Parlor Engine: PICK_CHIT and CONFIRM_CHIT advance turn across 5 players', () => {
  const deck = createHostSecretDeck('r1', FIVE_PLAYERS.length, () => 0);
  let state = createPlayingState(FIVE_PLAYERS, 'r1');

  const pick1 = reduceChitsAction(
    state,
    'player-1',
    {type: 'PICK_CHIT', payload: {chitIndex: 0}},
    deck,
    true,
  );
  assert.equal(pick1.stateChanged, true);
  assert.equal(pick1.nextState.pendingChitIndex, 0);
  assert.equal(pick1.nextState.chits[0].claimedByPlayerId, 'player-1');
  assert.equal(pick1.nextState.chits[0].revealedRole, null);
  assert.equal(pick1.privateReveal?.targetPlayerId, 'player-1');
  assert.equal(pick1.privateReveal?.role, 'POLICE');

  state = pick1.nextState;
  const confirm1 = reduceChitsAction(
    state,
    'player-1',
    {type: 'CONFIRM_CHIT', payload: {}},
    deck,
    true,
  );
  assert.equal(confirm1.stateChanged, true);
  assert.equal(confirm1.nextState.activePlayerIndex, 1);
  assert.equal(confirm1.nextState.turnNumber, 2);
  assert.equal(confirm1.nextState.chits[0].confirmed, true);
  assert.equal(confirm1.nextState.phase, 'CHIT_DRAW');
});

test('Chits Turn-Based 5-Player Parlor Engine: rejects out-of-turn actions in 5-player state', () => {
  const deck = createHostSecretDeck('r2', FIVE_PLAYERS.length, () => 0);
  const state = createPlayingState(FIVE_PLAYERS, 'r2');

  const rejectedPick = reduceChitsAction(
    state,
    'player-2',
    {type: 'PICK_CHIT', payload: {chitIndex: 2}},
    deck,
    false,
  );
  assert.equal(rejectedPick.stateChanged, false);
  assert.deepEqual(rejectedPick.nextState, state);

  const rejectedConfirm = reduceChitsAction(
    state,
    'player-2',
    {type: 'CONFIRM_CHIT', payload: {}},
    deck,
    false,
  );
  assert.equal(rejectedConfirm.stateChanged, false);
  assert.deepEqual(rejectedConfirm.nextState, state);
});

test('Chits Turn-Based 5-Player Parlor Engine: 5-player deduction and Rule A/B scoring', () => {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const deck: HostSecretDeck = {
    roundId: 'r-rule-a',
    chitRoles: {},
    policeTurnSlot: 0,
    nonPoliceQueue: ['DONGA', 'RAJA', 'RANI', 'MANTRI'],
  };
  let state = createPlayingState(players, 'r-rule-a');

  for (let i = 0; i < players.length; i++) {
    const pid = players[i];
    const pick = reduceChitsAction(
      state,
      pid,
      {type: 'PICK_CHIT', payload: {chitIndex: i}},
      deck,
      i === 0,
    );
    assert.equal(pick.stateChanged, true);
    state = pick.nextState;

    const confirm = reduceChitsAction(
      state,
      pid,
      {type: 'CONFIRM_CHIT', payload: {}},
      deck,
      i === 0,
    );
    assert.equal(confirm.stateChanged, true);
    state = confirm.nextState;
  }

  assert.equal(state.phase, 'DEDUCTION');
  assert.equal(state.policePlayerId, 'p1');
  assert.equal(state.chits[0].revealedRole, 'POLICE');
  assert.equal(state.chits[1].revealedRole, null);

  const correctGuess = reduceChitsAction(
    state,
    'p1',
    {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 1}},
    deck,
    true,
  );
  assert.equal(correctGuess.stateChanged, true);
  state = correctGuess.nextState;
  assert.equal(state.phase, 'RESULT');
  assert.equal(state.roundResult?.policeCorrect, true);

  const revealedRoles = state.chits.map((c) => c.revealedRole);
  ALL_ROLES.forEach((role) => {
    assert.equal(revealedRoles.includes(role), true);
  });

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
  const summary = calculateRoundResult('r-rule-b', chits, roles, 2, players);
  assert.equal(summary.policeCorrect, false);
  assert.equal(summary.roundWinnerId, 'p2');
  assert.deepEqual(summary.playerPointsAwarded, {
    p1: 0, // POLICE: 0 LC
    p2: 5, // Actual DONGA: +5 LC
    p3: 3, // Wrongly accused RAJA: +3 LC
    p4: 3, // RANI: +3 LC
    p5: 3, // MANTRI: +3 LC
  });

  const summaryRuleA = calculateRoundResult('r-rule-a-check', chits, roles, 1, players);
  assert.equal(summaryRuleA.policeCorrect, true);
  assert.equal(summaryRuleA.roundWinnerId, 'p1');
  assert.deepEqual(summaryRuleA.playerPointsAwarded, {
    p1: 5, // POLICE: +5 LC
    p2: 0, // Caught DONGA: 0 LC
    p3: 3, // RAJA: +3 LC
    p4: 3, // RANI: +3 LC
    p5: 3, // MANTRI: +3 LC
  });

  const finishRound = reduceChitsAction(
    state,
    'p1',
    {type: 'FINISH_ROUND', payload: {}},
    deck,
    true,
  );
  assert.equal(finishRound.shouldEndMatch?.winnerId, 'p1');
});


