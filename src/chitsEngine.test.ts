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
import {getConfig, STRICT_PLAYER_COUNT} from './constants';

const FIVE_PLAYERS = ['player-1', 'player-2', 'player-3', 'player-4', 'player-5'];

function createFivePlayerPlayingState(
  activePlayerIds: string[] = FIVE_PLAYERS,
  roundId = 'round-test-5p',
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

test('strict 5-player configuration enforces minPlayers=5, maxPlayers=5, activePlayersCount=5, totalChitsCount=5', () => {
  assert.equal(STRICT_PLAYER_COUNT, 5);
  assert.equal(getConfig('minPlayers'), 5);
  assert.equal(getConfig('maxPlayers'), 5);
  assert.equal(getConfig('activePlayersCount'), 5);
  assert.equal(getConfig('totalChitsCount'), 5);
  assert.equal(ALL_ROLES.length, 5);
});

test('advances activePlayerIndex and turnNumber on valid 5-player PICK_CHIT and CONFIRM_CHIT while masking roles', () => {
  const deck = createHostSecretDeck('r1', FIVE_PLAYERS.length, () => 0);
  let state = createFivePlayerPlayingState(FIVE_PLAYERS, 'r1');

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
  // Strict private secrecy: public revealedRole remains null during CHIT_DRAW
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

test('strictly rejects out-of-turn actions from non-active players in a 5-player room without mutating state', () => {
  const deck = createHostSecretDeck('r2', FIVE_PLAYERS.length, () => 0);
  const state = createFivePlayerPlayingState(FIVE_PLAYERS, 'r2');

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
    'player-3',
    {type: 'CONFIRM_CHIT', payload: {}},
    deck,
    false,
  );
  assert.equal(rejectedConfirm.stateChanged, false);
  assert.deepEqual(rejectedConfirm.nextState, state);
});

test('transitions to DEDUCTION after all 5 players confirm, reveals only Police, and scores Rule A (Police Correct)', () => {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const deck: HostSecretDeck = {
    roundId: 'r-rule-a',
    chitRoles: {},
    policeTurnSlot: 0,
    nonPoliceQueue: ['DONGA', 'RAJA', 'RANI', 'MANTRI'],
  };
  let state = createFivePlayerPlayingState(players, 'r-rule-a');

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
  assert.equal(state.activePlayerIds[state.activePlayerIndex], 'p1');
  assert.equal(state.chits[0].revealedRole, 'POLICE');
  assert.equal(state.chits[1].revealedRole, null);
  assert.equal(state.chits[2].revealedRole, null);
  assert.equal(state.chits[3].revealedRole, null);
  assert.equal(state.chits[4].revealedRole, null);

  const badGuess = reduceChitsAction(
    state,
    'p2',
    {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 1}},
    deck,
    false,
  );
  assert.equal(badGuess.stateChanged, false);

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
  assert.deepEqual(state.roundResult?.playerPointsAwarded, {
    p1: 5,
    p2: 0,
    p3: 3,
    p4: 3,
    p5: 3,
  });
  assert.deepEqual(state.lcTotals, {
    p1: 5,
    p2: 0,
    p3: 3,
    p4: 3,
    p5: 3,
  });
  assert.equal(state.roundResult?.roundWinnerId, 'p1');

  const revealedRoles = state.chits.map((c) => c.revealedRole);
  for (const role of ALL_ROLES) {
    assert.equal(revealedRoles.includes(role), true);
  }

  const secondGuess = reduceChitsAction(
    state,
    'p1',
    {type: 'SUBMIT_GUESS', payload: {suspectChitIndex: 2}},
    deck,
    true,
  );
  assert.equal(secondGuess.stateChanged, false);
});

test('scores Rule B accurately when Police guesses wrong (Police 0, Donga +5, all Royals +3 including wrongly accused)', () => {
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
  const summary = calculateRoundResult(
    'r-rule-b',
    chits,
    roles,
    2,
    ['p1', 'p2', 'p3', 'p4', 'p5'],
  );
  assert.equal(summary.policeCorrect, false);
  assert.deepEqual(summary.playerPointsAwarded, {
    p1: 0,
    p2: 5,
    p3: 3,
    p4: 3,
    p5: 3,
  });
  assert.equal(summary.roundWinnerId, 'p2');
});
