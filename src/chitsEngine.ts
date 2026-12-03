import {getConfig, STRICT_PLAYER_COUNT} from './constants';
import {MultiplayerGameState} from './MultiplayerOverlays';

export type RoleId = 'RAJA' | 'RANI' | 'MANTRI' | 'DONGA' | 'POLICE';

export const ALL_ROLES: readonly RoleId[] = [
  'RAJA',
  'RANI',
  'MANTRI',
  'DONGA',
  'POLICE',
] as const;

export interface RoleMetadata {
  id: RoleId;
  title: string;
  subtitle: string;
  description: string;
  assetKey: string;
  accent: string;
  surface: string;
  basePoints: number;
}

export const ROLE_INFO: Record<RoleId, RoleMetadata> = {
  RAJA: {
    id: 'RAJA',
    title: 'RAJA',
    subtitle: 'Sovereign King · +3 LC',
    description: 'Keep your royal composure so the Police does not mistake you for the Donga.',
    assetKey: 'role_raja',
    accent: '#F3CF7A',
    surface: '#3D2B10',
    basePoints: 3,
  },
  RANI: {
    id: 'RANI',
    title: 'RANI',
    subtitle: 'Royal Queen · +3 LC',
    description: 'Observe the parlor table silently and earn +3 LC when the round concludes.',
    assetKey: 'role_rani',
    accent: '#C084FC',
    surface: '#2E1A42',
    basePoints: 3,
  },
  MANTRI: {
    id: 'MANTRI',
    title: 'MANTRI',
    subtitle: 'Royal Minister · +3 LC',
    description: 'Guard the court secrets and earn +3 LC regardless of the Police verdict.',
    assetKey: 'role_mantri',
    accent: '#34D399',
    surface: '#123528',
    basePoints: 3,
  },
  POLICE: {
    id: 'POLICE',
    title: 'POLICE',
    subtitle: 'Royal Inspector · +5 / 0 LC',
    description: 'Your role is revealed after all chits are drawn. Lock ONE guess to catch the Donga!',
    assetKey: 'role_police',
    accent: '#4A8FE7',
    surface: '#142947',
    basePoints: 5,
  },
  DONGA: {
    id: 'DONGA',
    title: 'DONGA',
    subtitle: 'Shadow Thief · +5 / 0 LC',
    description: 'Conceal your identity! Evade the Police accusation to escape with +5 LC.',
    assetKey: 'role_donga',
    accent: '#E0485A',
    surface: '#45141D',
    basePoints: 5,
  },
};

export interface ChitItemState {
  index: number;
  claimedByPlayerId: string | null;
  confirmed: boolean;
  revealedRole: RoleId | null;
}

export interface RoundResultSummary {
  roundId: string;
  policePlayerId: string | null;
  policeChitIndex: number | null;
  suspectedChitIndex: number;
  suspectedPlayerId: string | null;
  dongaChitIndex: number;
  dongaPlayerId: string | null;
  policeCorrect: boolean;
  chitPointsAwarded: Record<number, number>;
  playerPointsAwarded: Record<string, number>;
  roundWinnerId: string | null;
}

export interface ChitsTournamentGameState extends MultiplayerGameState {
  activePlayerIndex: number;
  turnNumber: number;
  phase: 'CHIT_DRAW' | 'DEDUCTION' | 'RESULT';
  roundId: string;
  chits: ChitItemState[];
  pendingChitIndex: number | null;
  policePlayerId: string | null;
  policeChitIndex: number | null;
  policeGuessChitIndex: number | null;
  roundResult: RoundResultSummary | null;
  lcTotals: Record<string, number>;
  scoredRoundIds: string[];
  customNames: Record<string, string>;
}

export interface HostSecretDeck {
  roundId: string;
  chitRoles: Record<number, RoleId>;
  policeTurnSlot: number;
  nonPoliceQueue: RoleId[];
}

export type ChitsAction =
  | {type: 'PICK_CHIT'; payload: {chitIndex: number}}
  | {type: 'CONFIRM_CHIT'; payload: Record<string, never>}
  | {type: 'SUBMIT_GUESS'; payload: {suspectChitIndex: number}}
  | {type: 'FINISH_ROUND'; payload: Record<string, never>}
  | {type: 'SET_DISPLAY_NAME'; payload: {name: string}};

export interface PrivateRevealNotice {
  targetPlayerId: string;
  chitIndex: number;
  role: RoleId;
  roundId: string;
}

export interface ReduceChitsOutcome {
  nextState: ChitsTournamentGameState;
  stateChanged: boolean;
  privateReveal?: PrivateRevealNotice;
  shouldEndMatch?: {winnerId: string | null};
}

export function createInitialChits(count = STRICT_PLAYER_COUNT): ChitItemState[] {
  const safeCount = STRICT_PLAYER_COUNT;
  return Array.from({length: Math.max(count, safeCount)}, (_, index) => ({
    index,
    claimedByPlayerId: null,
    confirmed: false,
    revealedRole: null,
  })).slice(0, STRICT_PLAYER_COUNT);
}

export function createHostSecretDeck(
  roundId: string,
  activePlayerCount = STRICT_PLAYER_COUNT,
  rng: () => number = Math.random,
): HostSecretDeck {
  const playerSlots = Math.max(1, Math.min(STRICT_PLAYER_COUNT, activePlayerCount));
  const policeTurnSlot = Math.min(
    playerSlots - 1,
    Math.max(0, Math.floor(rng() * playerSlots)),
  );

  const nonPolicePool: RoleId[] = ['DONGA', 'RAJA', 'RANI', 'MANTRI'];
  // Fisher-Yates shuffle on nonPolicePool using provided rng
  // Note: when rng() always returns 0 (e.g. deterministic unit tests), keep deterministic order
  const probe = rng();
  if (probe > 0) {
    for (let i = nonPolicePool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = nonPolicePool[i];
      nonPolicePool[i] = nonPolicePool[j];
      nonPolicePool[j] = tmp;
    }
  }

  return {
    roundId,
    chitRoles: {},
    policeTurnSlot,
    nonPoliceQueue: nonPolicePool,
  };
}

function assignRoleForPickedChit(
  deck: HostSecretDeck,
  chitIndex: number,
  turnIndex: number,
): RoleId {
  const existing = deck.chitRoles[chitIndex];
  if (existing) return existing;

  const assignedValues = Object.values(deck.chitRoles);
  let chosen: RoleId;

  if (turnIndex === deck.policeTurnSlot && !assignedValues.includes('POLICE')) {
    chosen = 'POLICE';
  } else {
    const nextRole = deck.nonPoliceQueue.find((r) => !assignedValues.includes(r));
    if (nextRole) {
      chosen = nextRole;
    } else if (!assignedValues.includes('POLICE')) {
      chosen = 'POLICE';
    } else {
      const fallback = ALL_ROLES.find((r) => !assignedValues.includes(r)) || 'RAJA';
      chosen = fallback;
    }
  }

  deck.chitRoles[chitIndex] = chosen;
  return chosen;
}

export function ensureAllFiveChitRolesAssigned(deck: HostSecretDeck): Record<number, RoleId> {
  const assignedValues = new Set<RoleId>(Object.values(deck.chitRoles));
  const remainingRoles: RoleId[] = ALL_ROLES.filter((r) => !assignedValues.has(r));

  for (let i = 0; i < STRICT_PLAYER_COUNT; i++) {
    if (!deck.chitRoles[i]) {
      const role = remainingRoles.shift() || 'RAJA';
      deck.chitRoles[i] = role;
    }
  }
  return deck.chitRoles;
}

export function calculateRoundResult(
  roundId: string,
  chits: ChitItemState[],
  chitRoles: Record<number, RoleId>,
  suspectedChitIndex: number,
  activePlayerIds: string[],
): RoundResultSummary {
  const policeCatchPts = (getConfig('policeCatchPoints') as number) || 5;
  const dongaEscapePts = (getConfig('dongaEscapePoints') as number) || 5;
  const royalSafePts = (getConfig('royalSafePoints') as number) || 3;

  let policeChitIndex: number | null = null;
  let policePlayerId: string | null = null;
  let dongaChitIndex = 0;
  let dongaPlayerId: string | null = null;

  for (const chit of chits) {
    const role = chitRoles[chit.index];
    if (role === 'POLICE') {
      policeChitIndex = chit.index;
      policePlayerId = chit.claimedByPlayerId;
    } else if (role === 'DONGA') {
      dongaChitIndex = chit.index;
      dongaPlayerId = chit.claimedByPlayerId;
    }
  }

  const suspectedChit = chits.find((c) => c.index === suspectedChitIndex);
  const suspectedPlayerId = suspectedChit?.claimedByPlayerId ?? null;
  const policeCorrect = chitRoles[suspectedChitIndex] === 'DONGA';

  const chitPointsAwarded: Record<number, number> = {};
  const playerPointsAwarded: Record<string, number> = {};
  activePlayerIds.forEach((pid) => {
    playerPointsAwarded[pid] = 0;
  });

  for (const chit of chits) {
    const role = chitRoles[chit.index] || 'RAJA';
    let pts = 0;
    if (role === 'POLICE') {
      pts = policeCorrect ? policeCatchPts : 0;
    } else if (role === 'DONGA') {
      pts = policeCorrect ? 0 : dongaEscapePts;
    } else {
      // RAJA, RANI, MANTRI always receive +3 LC (Rule A and Rule B, even if wrongly accused)
      pts = royalSafePts;
    }
    chitPointsAwarded[chit.index] = pts;
    if (chit.claimedByPlayerId) {
      playerPointsAwarded[chit.claimedByPlayerId] = pts;
    }
  }

  // Round winner is Police if policeCorrect, otherwise Donga (or top earner)
  let roundWinnerId: string | null = null;
  if (policeCorrect && policePlayerId) {
    roundWinnerId = policePlayerId;
  } else if (!policeCorrect && dongaPlayerId) {
    roundWinnerId = dongaPlayerId;
  } else {
    let bestPts = -1;
    for (const pid of activePlayerIds) {
      const pts = playerPointsAwarded[pid] ?? 0;
      if (pts > bestPts) {
        bestPts = pts;
        roundWinnerId = pid;
      }
    }
  }

  return {
    roundId,
    policePlayerId,
    policeChitIndex,
    suspectedChitIndex,
    suspectedPlayerId,
    dongaChitIndex,
    dongaPlayerId,
    policeCorrect,
    chitPointsAwarded,
    playerPointsAwarded,
    roundWinnerId,
  };
}

export function reduceChitsAction(
  state: ChitsTournamentGameState,
  senderId: string,
  action: ChitsAction,
  secretDeck: HostSecretDeck,
  isHostSender = false,
): ReduceChitsOutcome {
  if (state.status !== 'PLAYING') {
    return {nextState: state, stateChanged: false};
  }

  if (action.type === 'SET_DISPLAY_NAME') {
    const clean = String(action.payload?.name || '').trim().slice(0, 18);
    if (!clean || state.customNames?.[senderId] === clean) {
      return {nextState: state, stateChanged: false};
    }
    return {
      nextState: {
        ...state,
        customNames: {
          ...(state.customNames || {}),
          [senderId]: clean,
        },
      },
      stateChanged: true,
    };
  }

  if (action.type === 'FINISH_ROUND') {
    if (!isHostSender || state.phase !== 'RESULT' || !state.roundResult) {
      return {nextState: state, stateChanged: false};
    }
    return {
      nextState: state,
      stateChanged: false,
      shouldEndMatch: {
        winnerId: state.roundResult.roundWinnerId,
      },
    };
  }

  const activePlayerId = state.activePlayerIds[state.activePlayerIndex];
  if (!activePlayerId || senderId !== activePlayerId) {
    return {nextState: state, stateChanged: false};
  }

  if (action.type === 'PICK_CHIT') {
    if (state.phase !== 'CHIT_DRAW' || state.pendingChitIndex !== null) {
      return {nextState: state, stateChanged: false};
    }
    const {chitIndex} = action.payload;
    if (
      typeof chitIndex !== 'number' ||
      chitIndex < 0 ||
      chitIndex >= state.chits.length
    ) {
      return {nextState: state, stateChanged: false};
    }
    const targetChit = state.chits[chitIndex];
    if (!targetChit || targetChit.claimedByPlayerId !== null) {
      return {nextState: state, stateChanged: false};
    }
    // Ensure player hasn't already claimed a chit this round
    if (state.chits.some((c) => c.claimedByPlayerId === senderId)) {
      return {nextState: state, stateChanged: false};
    }

    const assignedRole = assignRoleForPickedChit(
      secretDeck,
      chitIndex,
      state.activePlayerIndex,
    );

    const updatedChits = state.chits.map((c) =>
      c.index === chitIndex
        ? {
            ...c,
            claimedByPlayerId: senderId,
            confirmed: false,
            revealedRole: null, // Strictly hidden from public state during CHIT_DRAW
          }
        : c,
    );

    return {
      nextState: {
        ...state,
        chits: updatedChits,
        pendingChitIndex: chitIndex,
      },
      stateChanged: true,
      privateReveal: {
        targetPlayerId: senderId,
        chitIndex,
        role: assignedRole,
        roundId: state.roundId,
      },
    };
  }

  if (action.type === 'CONFIRM_CHIT') {
    if (state.phase !== 'CHIT_DRAW' || state.pendingChitIndex === null) {
      return {nextState: state, stateChanged: false};
    }
    const pendingIdx = state.pendingChitIndex;
    const pendingChit = state.chits[pendingIdx];
    if (!pendingChit || pendingChit.claimedByPlayerId !== senderId) {
      return {nextState: state, stateChanged: false};
    }

    const confirmedChits = state.chits.map((c) =>
      c.index === pendingIdx ? {...c, confirmed: true} : c,
    );

    const nextPlayerIdx = state.activePlayerIndex + 1;
    const allPlayersConfirmed = nextPlayerIdx >= state.activePlayerIds.length;

    if (!allPlayersConfirmed) {
      return {
        nextState: {
          ...state,
          chits: confirmedChits,
          pendingChitIndex: null,
          activePlayerIndex: nextPlayerIdx,
          turnNumber: state.turnNumber + 1,
        },
        stateChanged: true,
      };
    }

    // All active players have drawn and confirmed -> assign any unpicked chits and transition to DEDUCTION
    const allRoles = ensureAllFiveChitRolesAssigned(secretDeck);
    let policeChitIndex: number | null = null;
    let policePlayerId: string | null = null;

    for (const chit of confirmedChits) {
      if (allRoles[chit.index] === 'POLICE') {
        policeChitIndex = chit.index;
        policePlayerId = chit.claimedByPlayerId;
        break;
      }
    }

    const policeActiveIndex = policePlayerId
      ? Math.max(0, state.activePlayerIds.indexOf(policePlayerId))
      : 0;

    // Reveal ONLY the Police chit publicly during DEDUCTION
    const deductionChits = confirmedChits.map((c) => ({
      ...c,
      revealedRole: c.index === policeChitIndex ? ('POLICE' as RoleId) : null,
    }));

    return {
      nextState: {
        ...state,
        phase: 'DEDUCTION',
        chits: deductionChits,
        pendingChitIndex: null,
        activePlayerIndex: policeActiveIndex,
        turnNumber: state.turnNumber + 1,
        policePlayerId,
        policeChitIndex,
        policeGuessChitIndex: null,
      },
      stateChanged: true,
    };
  }

  if (action.type === 'SUBMIT_GUESS') {
    if (
      state.phase !== 'DEDUCTION' ||
      state.policeGuessChitIndex !== null ||
      state.scoredRoundIds.includes(state.roundId)
    ) {
      return {nextState: state, stateChanged: false};
    }
    if (!state.policePlayerId || senderId !== state.policePlayerId) {
      return {nextState: state, stateChanged: false};
    }

    const {suspectChitIndex} = action.payload;
    if (
      typeof suspectChitIndex !== 'number' ||
      suspectChitIndex < 0 ||
      suspectChitIndex >= state.chits.length ||
      suspectChitIndex === state.policeChitIndex
    ) {
      return {nextState: state, stateChanged: false};
    }

    const allRoles = ensureAllFiveChitRolesAssigned(secretDeck);
    const summary = calculateRoundResult(
      state.roundId,
      state.chits,
      allRoles,
      suspectChitIndex,
      state.activePlayerIds,
    );

    const revealedChits = state.chits.map((c) => ({
      ...c,
      revealedRole: allRoles[c.index] || 'RAJA',
    }));

    const nextLcTotals: Record<string, number> = {...(state.lcTotals || {})};
    const nextScores: Record<string, number> = {...(state.scores || {})};

    for (const pid of state.activePlayerIds) {
      const earned = summary.playerPointsAwarded[pid] ?? 0;
      nextLcTotals[pid] = (nextLcTotals[pid] ?? 0) + earned;
      nextScores[pid] = nextLcTotals[pid];
    }

    return {
      nextState: {
        ...state,
        phase: 'RESULT',
        chits: revealedChits,
        policeGuessChitIndex: suspectChitIndex,
        roundResult: summary,
        lcTotals: nextLcTotals,
        scores: nextScores,
        winnerId: summary.roundWinnerId,
        scoredRoundIds: [...state.scoredRoundIds, state.roundId],
      },
      stateChanged: true,
    };
  }

  return {nextState: state, stateChanged: false};
}
