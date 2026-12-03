import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import {createServer as createViteServer} from 'vite';
import {WebSocket, WebSocketServer} from 'ws';
import {GoogleGenAI} from '@google/genai';
import {
  ChitsAction,
  ChitsTournamentGameState,
  createHostSecretDeck,
  createInitialChits,
  HostSecretDeck,
  reduceChitsAction,
  RoleId,
} from './src/chitsEngine';
import {GAME_ID, getConfig, STRICT_PLAYER_COUNT} from './src/constants';
import {RoomPlayerInfo, RoomSummary, SyncEventType} from './src/types';

dotenv.config();

const PORT = 3000;
const ROOM_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours

interface RoomNetworkEvent {
  id: string;
  timestamp: number;
  type: string;
  actorId?: string;
  summary: string;
  isError?: boolean;
}

interface ServerRoomRecord {
  roomCode: string;
  hostPlayerId: string;
  isDevSandbox: boolean;
  sandboxManualStepMode?: boolean;
  createdAt: number;
  updatedAt: number;
  players: RoomPlayerInfo[];
  playerTokens: Map<string, string>;
  gameState: ChitsTournamentGameState;
  secretDeck: HostSecretDeck;
  privateRolesByPlayer: Map<string, {roundId: string; chitIndex: number; role: RoleId}>;
  botTimer: NodeJS.Timeout | null;
  networkEvents: RoomNetworkEvent[];
  stats: {
    reconnections: number;
    failedRequests: number;
    duplicateAttempts: number;
    syncErrors: number;
  };
}

const rooms = new Map<string, ServerRoomRecord>();
const socketMeta = new Map<
  WebSocket,
  {roomCode: string; playerId: string; authenticated: boolean}
>();

// Server-side Developer Mode sessions & one-time cryptographic challenges
const DEV_SESSION_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours
const devSessions = new Map<string, {token: string; createdAt: number; expiresAt: number}>();
const devChallenges = new Map<string, number>();

function isDevEnvironmentAllowed(): boolean {
  if (process.env.CHITS_ALLOW_DEV_CONSOLE === 'false') return false;
  return (
    process.env.NODE_ENV !== 'production' ||
    process.env.CHITS_ALLOW_DEV_CONSOLE === 'true'
  );
}

function recordRoomEvent(
  room: ServerRoomRecord,
  type: string,
  summary: string,
  actorId?: string,
  isError = false,
) {
  room.networkEvents.unshift({
    id: `evt_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    timestamp: Date.now(),
    type,
    actorId,
    summary,
    isError,
  });
  if (room.networkEvents.length > 60) {
    room.networkEvents.length = 60;
  }
}

const ROYAL_BOT_NAMES = [
  'Maharaja Vikram',
  'Begum Noor',
  'Diwan Chanakya',
  'Kotwal Rudra',
  'Senapati Arjun',
];

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  return trimmed.slice(0, 18);
}

function createInitialRoomGameState(
  players: RoomPlayerInfo[],
  maxRounds = 3,
): ChitsTournamentGameState {
  const activePlayerIds = players.map((p) => p.playerId);
  const lcTotals: Record<string, number> = {};
  const scores: Record<string, number> = {};
  const standings: Record<string, number> = {};
  const customNames: Record<string, string> = {};

  players.forEach((p) => {
    lcTotals[p.playerId] = 0;
    scores[p.playerId] = 0;
    standings[p.playerId] = 0;
    customNames[p.playerId] = p.name;
  });

  return {
    status: 'LOBBY',
    tick: 1,
    round: 1,
    maxRounds,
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
    roundId: 'lobby-init',
    chits: createInitialChits(STRICT_PLAYER_COUNT),
    pendingChitIndex: null,
    policePlayerId: null,
    policeChitIndex: null,
    policeGuessChitIndex: null,
    roundResult: null,
    lcTotals,
    scoredRoundIds: [],
    customNames,
  };
}

function toRoomSummary(room: ServerRoomRecord): RoomSummary {
  return {
    roomCode: room.roomCode,
    hostPlayerId: room.hostPlayerId,
    status: room.gameState.status,
    players: room.players.map((p, idx) => ({
      ...p,
      seatIndex: idx,
    })),
    maxPlayers: STRICT_PLAYER_COUNT,
    minPlayers: STRICT_PLAYER_COUNT,
    createdAt: room.createdAt,
  };
}

function sendToRoom(roomCode: string, message: Record<string, unknown>) {
  const serialized = JSON.stringify(message);
  for (const [ws, meta] of socketMeta.entries()) {
    if (
      meta.authenticated &&
      meta.roomCode === roomCode &&
      ws.readyState === WebSocket.OPEN
    ) {
      ws.send(serialized);
    }
  }
}

function sendPrivateToPlayer(
  roomCode: string,
  targetPlayerId: string,
  message: Record<string, unknown>,
) {
  const serialized = JSON.stringify(message);
  for (const [ws, meta] of socketMeta.entries()) {
    if (
      meta.authenticated &&
      meta.roomCode === roomCode &&
      meta.playerId === targetPlayerId &&
      ws.readyState === WebSocket.OPEN
    ) {
      ws.send(serialized);
    }
  }
}

function broadcastRoomSync(room: ServerRoomRecord) {
  room.updatedAt = Date.now();
  sendToRoom(room.roomCode, {
    type: 'ROOM_STATE_UPDATE',
    room: toRoomSummary(room),
    gameState: room.gameState,
  });
}

function scheduleBotTurnIfNeeded(room: ServerRoomRecord) {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.sandboxManualStepMode) return;
  if (room.gameState.status !== 'PLAYING') return;
  if (room.gameState.phase === 'RESULT') return;

  const activePlayerId =
    room.gameState.activePlayerIds[room.gameState.activePlayerIndex];
  if (!activePlayerId) return;
  const playerObj = room.players.find((p) => p.playerId === activePlayerId);
  if (!playerObj?.isBot) return;

  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (room.gameState.status !== 'PLAYING') return;
    const currentActiveId =
      room.gameState.activePlayerIds[room.gameState.activePlayerIndex];
    if (currentActiveId !== activePlayerId) return;

    if (room.gameState.phase === 'CHIT_DRAW') {
      if (room.gameState.pendingChitIndex === null) {
        const available = room.gameState.chits.filter(
          (c) => c.claimedByPlayerId === null,
        );
        if (available.length > 0) {
          const chosen =
            available[Math.floor(Math.random() * available.length)];
          applyAuthoritativeAction(room, activePlayerId, {
            type: 'PICK_CHIT',
            payload: {chitIndex: chosen.index},
          });
        }
      } else {
        applyAuthoritativeAction(room, activePlayerId, {
          type: 'CONFIRM_CHIT',
          payload: {},
        });
      }
    } else if (room.gameState.phase === 'DEDUCTION') {
      const suspectChits = room.gameState.chits.filter(
        (c) => c.index !== room.gameState.policeChitIndex,
      );
      if (suspectChits.length > 0) {
        const suspect =
          suspectChits[Math.floor(Math.random() * suspectChits.length)];
        applyAuthoritativeAction(room, activePlayerId, {
          type: 'SUBMIT_GUESS',
          payload: {suspectChitIndex: suspect.index},
        });
      }
    }
  }, 480);
}

function endMatchToPodium(room: ServerRoomRecord, winnerId: string | null) {
  const gs = room.gameState;
  const nextStandings = {...(gs.standings || {})};
  if (winnerId && winnerId !== 'DRAW') {
    nextStandings[winnerId] = (nextStandings[winnerId] ?? 0) + 1;
  }

  let tournamentWinnerId: string | null = null;
  if (gs.round >= gs.maxRounds) {
    let bestLc = -1;
    let bestWins = -1;
    let leaders: string[] = [];

    for (const pid of gs.activePlayerIds) {
      const lc = gs.lcTotals?.[pid] ?? 0;
      const wins = nextStandings[pid] ?? 0;
      if (lc > bestLc || (lc === bestLc && wins > bestWins)) {
        bestLc = lc;
        bestWins = wins;
        leaders = [pid];
      } else if (lc === bestLc && wins === bestWins) {
        leaders.push(pid);
      }
    }
    tournamentWinnerId =
      leaders.length === 1 ? leaders[0] : leaders.length > 1 ? 'TIE' : null;
  }

  room.gameState = {
    ...gs,
    status: 'PODIUM',
    tick: gs.tick + 1,
    winnerId,
    standings: nextStandings,
    tournamentWinnerId,
  };
  broadcastRoomSync(room);
}

function applyAuthoritativeAction(
  room: ServerRoomRecord,
  senderId: string,
  action: ChitsAction,
) {
  const isHostSender = senderId === room.hostPlayerId;
  const outcome = reduceChitsAction(
    room.gameState,
    senderId,
    action,
    room.secretDeck,
    isHostSender,
  );

  if (outcome.shouldEndMatch) {
    recordRoomEvent(
      room,
      'MATCH_END',
      `Match concluded to PODIUM (winner: ${outcome.shouldEndMatch.winnerId || 'TIE'})`,
      senderId,
    );
    endMatchToPodium(room, outcome.shouldEndMatch.winnerId);
    return;
  }

  if (!outcome.stateChanged) {
    room.stats.duplicateAttempts += 1;
    recordRoomEvent(
      room,
      'REJECTED_ACTION',
      `Ignored out-of-turn or duplicate ${action.type} from ${senderId}`,
      senderId,
      true,
    );
    return;
  }

  room.gameState = {
    ...outcome.nextState,
    tick: room.gameState.tick + 1,
  };

  recordRoomEvent(
    room,
    action.type,
    `Applied ${action.type} (Phase: ${room.gameState.phase}, Turn: ${room.gameState.turnNumber})`,
    senderId,
  );

  if (outcome.privateReveal) {
    const {targetPlayerId, chitIndex, role, roundId} = outcome.privateReveal;
    room.privateRolesByPlayer.set(targetPlayerId, {
      roundId,
      chitIndex,
      role,
    });

    // Strictly private delivery to ONLY the player who picked the chit
    sendPrivateToPlayer(room.roomCode, targetPlayerId, {
      type: SyncEventType.PRIVATE_ROLE_REVEAL,
      gameId: GAME_ID,
      lobbyId: room.roomCode,
      payload: {
        targetPlayerId,
        chitIndex,
        role,
        roundId,
      },
    });
  }

  broadcastRoomSync(room);
  scheduleBotTurnIfNeeded(room);
}

function startNewRoundInRoom(room: ServerRoomRecord, isFirstRound: boolean) {
  if (room.players.length !== STRICT_PLAYER_COUNT) {
    throw new Error(
      `CHITS strictly requires exactly ${STRICT_PLAYER_COUNT} players to start a round (currently ${room.players.length}/${STRICT_PLAYER_COUNT}).`,
    );
  }

  const nextRoundNum = isFirstRound ? 1 : room.gameState.round + 1;
  const roundId = `r${nextRoundNum}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  room.secretDeck = createHostSecretDeck(roundId, STRICT_PLAYER_COUNT);
  room.privateRolesByPlayer.clear();

  const activePlayerIds = room.players.map((p) => p.playerId);
  const lcTotals: Record<string, number> = isFirstRound
    ? {}
    : {...(room.gameState.lcTotals || {})};
  const standings: Record<string, number> = isFirstRound
    ? {}
    : {...(room.gameState.standings || {})};
  const scores: Record<string, number> = isFirstRound
    ? {}
    : {...(room.gameState.scores || {})};
  const customNames: Record<string, string> = {
    ...(room.gameState.customNames || {}),
  };

  room.players.forEach((p) => {
    if (typeof lcTotals[p.playerId] !== 'number') lcTotals[p.playerId] = 0;
    if (typeof standings[p.playerId] !== 'number') standings[p.playerId] = 0;
    if (typeof scores[p.playerId] !== 'number') scores[p.playerId] = 0;
    customNames[p.playerId] = p.name;
  });

  room.gameState = {
    ...room.gameState,
    status: 'PLAYING',
    tick: room.gameState.tick + 1,
    round: nextRoundNum,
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
    scoredRoundIds: isFirstRound ? [] : room.gameState.scoredRoundIds,
    customNames,
  };

  recordRoomEvent(
    room,
    'ROUND_START',
    `Started Round ${nextRoundNum} (${roundId}) with 5 sealed chits`,
    room.hostPlayerId,
  );

  broadcastRoomSync(room);
  scheduleBotTurnIfNeeded(room);
}

// Cleanup expired rooms & dev sessions periodically
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (now - room.updatedAt > ROOM_TTL_MS) {
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
  for (const [token, session] of devSessions.entries()) {
    if (now > session.expiresAt) {
      devSessions.delete(token);
    }
  }
}, 60_000);

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  // =========================================================
  // 1. STRICT 5-PLAYER ROOM CODE & IDENTITY ENDPOINTS
  // =========================================================
  app.post('/api/rooms/create', (req, res) => {
    const displayName = sanitizeDisplayName(req.body?.displayName);
    if (!displayName) {
      res.status(400).json({
        error: 'Please enter a valid non-empty parlor display name.',
      });
      return;
    }

    const requestedPlayerId =
      typeof req.body?.playerId === 'string' && req.body.playerId.trim()
        ? req.body.playerId.trim().slice(0, 48)
        : `p_${crypto.randomBytes(6).toString('hex')}`;
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const roomCode = generateRoomCode();

    const hostPlayer: RoomPlayerInfo = {
      playerId: requestedPlayerId,
      name: displayName,
      isHost: true,
      isBot: false,
      seatIndex: 0,
      connected: true,
    };

    const initialGS = createInitialRoomGameState(
      [hostPlayer],
      (getConfig('tournamentRounds') as number) || 3,
    );
    const room: ServerRoomRecord = {
      roomCode,
      hostPlayerId: requestedPlayerId,
      isDevSandbox: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      players: [hostPlayer],
      playerTokens: new Map([[requestedPlayerId, sessionToken]]),
      gameState: initialGS,
      secretDeck: createHostSecretDeck('init', STRICT_PLAYER_COUNT),
      privateRolesByPlayer: new Map(),
      botTimer: null,
      networkEvents: [],
      stats: {
        reconnections: 0,
        failedRequests: 0,
        duplicateAttempts: 0,
        syncErrors: 0,
      },
    };

    recordRoomEvent(
      room,
      'ROOM_CREATED',
      `Room ${roomCode} created by Host ${displayName}`,
      requestedPlayerId,
    );
    rooms.set(roomCode, room);

    res.json({
      roomCode,
      playerId: requestedPlayerId,
      sessionToken,
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  app.post('/api/rooms/join', (req, res) => {
    const displayName = sanitizeDisplayName(req.body?.displayName);
    if (!displayName) {
      res.status(400).json({
        error: 'Please enter a valid non-empty parlor display name.',
      });
      return;
    }

    const rawCode =
      typeof req.body?.roomCode === 'string'
        ? req.body.roomCode.trim().toUpperCase()
        : '';
    if (!rawCode || !/^[A-Z0-9]{6}$/.test(rawCode)) {
      res.status(404).json({
        error:
          'Invalid or nonexistent room code. Enter an active 6-character parlor code.',
      });
      return;
    }

    const room = rooms.get(rawCode);
    if (!room) {
      res.status(404).json({
        error: `Room "${rawCode}" does not exist or has expired. Verify the exact room code with the host.`,
      });
      return;
    }

    const requestedPlayerId =
      typeof req.body?.playerId === 'string' && req.body.playerId.trim()
        ? req.body.playerId.trim().slice(0, 48)
        : `p_${crypto.randomBytes(6).toString('hex')}`;
    const providedToken =
      typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : '';

    // Check if this player is already seated in the room (reconnection or duplicate join protection)
    const existingPlayer = room.players.find(
      (p) => p.playerId === requestedPlayerId,
    );
    if (existingPlayer) {
      const expectedToken = room.playerTokens.get(requestedPlayerId);
      if (expectedToken && providedToken && expectedToken === providedToken) {
        existingPlayer.name = displayName;
        existingPlayer.connected = true;
        room.gameState.customNames[requestedPlayerId] = displayName;
        room.stats.reconnections += 1;
        recordRoomEvent(
          room,
          'PLAYER_RECONNECTED',
          `${displayName} (${requestedPlayerId}) reconnected`,
          requestedPlayerId,
        );
        broadcastRoomSync(room);
        const myPrivate = room.privateRolesByPlayer.get(requestedPlayerId);
        res.json({
          roomCode: room.roomCode,
          playerId: requestedPlayerId,
          sessionToken: expectedToken,
          room: toRoomSummary(room),
          gameState: room.gameState,
          privateRole:
            myPrivate && myPrivate.roundId === room.gameState.roundId
              ? myPrivate
              : null,
          reconnected: true,
        });
        return;
      }
      room.stats.duplicateAttempts += 1;
      recordRoomEvent(
        room,
        'DUPLICATE_SESSION_REJECTED',
        `Rejected duplicate join for seated playerId ${requestedPlayerId}`,
        requestedPlayerId,
        true,
      );
      res.status(409).json({
        error: 'This player session is already seated in the room.',
      });
      return;
    }

    // If room has bots in LOBBY and a human joins (unless explicitly testing 6th player capacity), replace one bot slot
    const preserveBots = Boolean(req.body?.preserveBots);
    if (
      !preserveBots &&
      room.gameState.status === 'LOBBY' &&
      room.players.length >= STRICT_PLAYER_COUNT
    ) {
      const botIndex = room.players.findIndex((p) => p.isBot);
      if (botIndex !== -1) {
        room.players.splice(botIndex, 1);
      }
    }

    // Enforce strict 5-player capacity (reject 6th player)
    if (room.players.length >= STRICT_PLAYER_COUNT) {
      room.stats.failedRequests += 1;
      recordRoomEvent(
        room,
        'CAPACITY_6TH_PLAYER_REJECTED',
        `Rejected 6th player "${displayName}" — room full (${STRICT_PLAYER_COUNT}/${STRICT_PLAYER_COUNT})`,
        requestedPlayerId,
        true,
      );
      res.status(409).json({
        error: `Room "${rawCode}" is full (${STRICT_PLAYER_COUNT}/${STRICT_PLAYER_COUNT} players). A 6th player cannot join.`,
      });
      return;
    }

    if (room.gameState.status !== 'LOBBY') {
      room.stats.failedRequests += 1;
      res.status(409).json({
        error: `Room "${rawCode}" is already in an active match.`,
      });
      return;
    }

    const sessionToken = crypto.randomBytes(24).toString('hex');
    const newPlayer: RoomPlayerInfo = {
      playerId: requestedPlayerId,
      name: displayName,
      isHost: false,
      isBot: false,
      seatIndex: room.players.length,
      connected: true,
    };

    room.players.push(newPlayer);
    room.playerTokens.set(requestedPlayerId, sessionToken);
    room.gameState.activePlayerIds = room.players.map((p) => p.playerId);
    room.gameState.customNames[requestedPlayerId] = displayName;
    room.gameState.lcTotals[requestedPlayerId] = 0;
    room.gameState.scores = room.gameState.scores || {};
    room.gameState.scores[requestedPlayerId] = 0;
    room.gameState.standings[requestedPlayerId] = 0;

    recordRoomEvent(
      room,
      'PLAYER_JOINED',
      `${displayName} joined seat #${room.players.length} (${room.players.length}/${STRICT_PLAYER_COUNT})`,
      requestedPlayerId,
    );
    broadcastRoomSync(room);

    res.json({
      roomCode: room.roomCode,
      playerId: requestedPlayerId,
      sessionToken,
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  app.get('/api/rooms/:roomCode', (req, res) => {
    const code = String(req.params.roomCode || '')
      .trim()
      .toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found or expired.'});
      return;
    }
    res.json({
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  // Host helper to fill remaining open seats to strictly 5 players with Royal Court Bots
  app.post('/api/rooms/fill-bots', (req, res) => {
    const code = String(req.body?.roomCode || '')
      .trim()
      .toUpperCase();
    const playerId = String(req.body?.playerId || '');
    const token = String(req.body?.sessionToken || '');
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found.'});
      return;
    }
    if (
      playerId !== room.hostPlayerId ||
      room.playerTokens.get(playerId) !== token
    ) {
      res.status(403).json({error: 'Only the room host can manage parlor seats.'});
      return;
    }
    if (room.gameState.status !== 'LOBBY') {
      res.status(409).json({error: 'Can only adjust seats in the Lobby.'});
      return;
    }

    let botCounter = 0;
    while (room.players.length < STRICT_PLAYER_COUNT) {
      const botId = `bot_${room.roomCode}_${Date.now()}_${room.players.length}`;
      const existingNames = new Set(room.players.map((p) => p.name));
      const botName =
        ROYAL_BOT_NAMES.find((n) => !existingNames.has(n)) ||
        `Courtier #${++botCounter}`;
      room.players.push({
        playerId: botId,
        name: botName,
        isHost: false,
        isBot: true,
        seatIndex: room.players.length,
        connected: true,
      });
      room.gameState.customNames[botId] = botName;
      room.gameState.lcTotals[botId] = 0;
      room.gameState.standings[botId] = 0;
      if (room.gameState.scores) room.gameState.scores[botId] = 0;
    }
    room.gameState.activePlayerIds = room.players.map((p) => p.playerId);
    broadcastRoomSync(room);
    res.json({
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  app.post('/api/rooms/clear-bots', (req, res) => {
    const code = String(req.body?.roomCode || '')
      .trim()
      .toUpperCase();
    const playerId = String(req.body?.playerId || '');
    const token = String(req.body?.sessionToken || '');
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found.'});
      return;
    }
    if (
      playerId !== room.hostPlayerId ||
      room.playerTokens.get(playerId) !== token
    ) {
      res.status(403).json({error: 'Only the room host can clear bot seats.'});
      return;
    }
    if (room.gameState.status !== 'LOBBY') {
      res.status(409).json({error: 'Can only adjust seats in the Lobby.'});
      return;
    }

    room.players = room.players
      .filter((p) => !p.isBot)
      .map((p, idx) => ({...p, seatIndex: idx}));
    room.gameState.activePlayerIds = room.players.map((p) => p.playerId);
    broadcastRoomSync(room);
    res.json({
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  // Authenticated private role recovery endpoint (strictly verifies sessionToken of the requester)
  app.post('/api/rooms/my-role', (req, res) => {
    const code = String(req.body?.roomCode || '')
      .trim()
      .toUpperCase();
    const playerId = String(req.body?.playerId || '');
    const token = String(req.body?.sessionToken || '');
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found.'});
      return;
    }
    if (!playerId || room.playerTokens.get(playerId) !== token) {
      res.status(403).json({error: 'Unauthorized session token.'});
      return;
    }
    const secret = room.privateRolesByPlayer.get(playerId);
    if (!secret || secret.roundId !== room.gameState.roundId) {
      res.json({privateRole: null});
      return;
    }
    res.json({privateRole: secret});
  });

  // =========================================================
  // 2. GEMINI DECISION-1 (`gemini-decision-1`) ROYAL ARBITER API
  // =========================================================
  app.post('/api/decisions/analyze-parlor', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in AI Studio Secrets to enable live Gemini Decision-1 evaluation.',
      });
      return;
    }

    try {
      const decisionsAi = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const parlorContext = {
        round: Number(req.body?.round || 1),
        maxRounds: Number(req.body?.maxRounds || 3),
        phase: String(req.body?.phase || 'DEDUCTION'),
        policeName: String(req.body?.policeName || 'Inspector'),
        suspects: Array.isArray(req.body?.suspects) ? req.body.suspects : [],
        parlorNote: String(
          req.body?.parlorNote ||
            'Four sealed chits remain on the velvet table while the Police weighs prior roundLC standings and draw timing.',
        ).slice(0, 600),
      };

      const suspectCriteria: Record<string, string> = {};
      if (Array.isArray(parlorContext.suspects) && parlorContext.suspects.length >= 2) {
        for (const s of parlorContext.suspects.slice(0, 4)) {
          const key = `chit_${Number(s.chitIndex ?? 0) + 1}`;
          suspectCriteria[key] = `Seat ${Number(s.chitIndex ?? 0) + 1} (${String(s.playerName || 'Courtier')}, ${Number(s.lcPoints ?? 0)} LC)`;
        }
      } else {
        suspectCriteria.chit_2 = 'Sealed Suspect Chit #2';
        suspectCriteria.chit_3 = 'Sealed Suspect Chit #3';
        suspectCriteria.chit_4 = 'Sealed Suspect Chit #4';
        suspectCriteria.chit_5 = 'Sealed Suspect Chit #5';
      }

      const rubricCriteria = [
        'Opening draw: minimal behavioral or score signal available yet.',
        'Moderate parlor tension: score differentials narrow down two likely Donga seats.',
        'High-stakes royal deduction: strong behavioral and score signal isolating the Donga.',
        'Masterclass parlor endgame: decisive championship-defining deduction moment.',
      ];

      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: [
          {
            type: 'text',
            text:
              'CHITS 5-Player Royal Parlor Deduction Context:\n' +
              JSON.stringify(parlorContext),
          },
        ],
        questions: {
          deception_detected: {
            type: 'noul',
            instructions:
              'Does the parlor note or round context suggest active bluffing or high-risk Donga deception at the table?',
            criteria: {
              true_description:
                'Players are exhibiting deceptive timing, bluffing claims, or high-stakes point pressure.',
              false_description:
                'Routine calm chit draw with no unusual bluffing or deception signals.',
            },
          },
          recommended_suspect: {
            type: 'choice',
            instructions:
              'Which suspect chit seat warrants the closest Police scrutiny based on the parlor context and LC standings?',
            criteria: suspectCriteria,
          },
          intrigue_rubric: {
            type: 'score',
            instructions:
              'Rate the tactical intrigue and deduction complexity of this parlor round.',
            criteria: rubricCriteria,
          },
        },
      });

      if (!result.answers) {
        res.status(422).json({
          error: 'Gemini Decision-1 returned no answers for this input.',
          promptFeedback: (result as unknown as Record<string, unknown>)
            .prompt_feedback,
        });
        return;
      }

      const deception = result.answers.deception_detected;
      const suspectChoice = result.answers.recommended_suspect;
      const intrigueScore = result.answers.intrigue_rubric;

      res.json({
        model: 'gemini-decision-1',
        deceptionProbability:
          deception?.type === 'noul' ? deception.noul : null,
        deceptionConfidence:
          deception?.type === 'noul' ? deception.confidence : null,
        recommendedSuspect:
          suspectChoice?.type === 'choice' ? suspectChoice.choice : null,
        suspectProbabilities:
          suspectChoice?.type === 'choice' ? suspectChoice.probabilities : null,
        suspectConfidence:
          suspectChoice?.type === 'choice' ? suspectChoice.confidence : null,
        intrigueScore:
          intrigueScore?.type === 'score' ? intrigueScore.score : null,
        intrigueNormalized:
          intrigueScore?.type === 'score'
            ? intrigueScore.score / (rubricCriteria.length - 1)
            : null,
        intrigueConfidence:
          intrigueScore?.type === 'score' ? intrigueScore.confidence : null,
        intrigueLegend:
          intrigueScore?.type === 'score' ? intrigueScore.legend : null,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Gemini Decision-1 request failed.';
      res.status(502).json({
        error: message,
      });
    }
  });

  // =========================================================
  // 2B. PROTECTED DEVELOPER MODE & ISOLATED SANDBOX ENDPOINTS
  // =========================================================
  function verifyDevBearerToken(req: express.Request): boolean {
    if (!isDevEnvironmentAllowed()) return false;
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    if (!token) return false;
    const session = devSessions.get(token);
    if (!session) return false;
    if (Date.now() > session.expiresAt) {
      devSessions.delete(token);
      return false;
    }
    return true;
  }

  function requireDevAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) {
    if (!isDevEnvironmentAllowed()) {
      res.status(403).json({
        error: 'Developer Mode is disabled in this environment.',
      });
      return;
    }
    if (!verifyDevBearerToken(req)) {
      res.status(401).json({
        error: 'Unauthorized: Valid Developer Mode bearer token required.',
      });
      return;
    }
    next();
  }

  app.get('/api/dev/status', (_req, res) => {
    const enabled = isDevEnvironmentAllowed();
    if (!enabled) {
      res.json({
        devEnvironmentEnabled: false,
        requiresCustomPasskey: true,
        challengeNonce: null,
      });
      return;
    }
    const nonce = crypto.randomBytes(16).toString('hex');
    devChallenges.set(nonce, Date.now() + 5 * 60 * 1000);
    const customPass = process.env.CHITS_DEV_PASSKEY;
    const hasCustomPass = Boolean(
      customPass && customPass !== 'MY_CHITS_DEV_PASSKEY',
    );
    res.json({
      devEnvironmentEnabled: true,
      requiresCustomPasskey: hasCustomPass,
      challengeNonce: nonce,
    });
  });

  app.post('/api/dev/authorize', (req, res) => {
    if (!isDevEnvironmentAllowed()) {
      res.status(403).json({
        error: 'Developer Mode is disabled in production.',
      });
      return;
    }

    const providedPasskey =
      typeof req.body?.passkey === 'string' ? req.body.passkey.trim() : '';
    const challengeNonce =
      typeof req.body?.challengeNonce === 'string'
        ? req.body.challengeNonce.trim()
        : '';

    const customPass = process.env.CHITS_DEV_PASSKEY;
    const hasCustomPass = Boolean(
      customPass && customPass !== 'MY_CHITS_DEV_PASSKEY',
    );
    const expectedSecret = hasCustomPass
      ? String(customPass)
      : 'CHITS-ROYAL-PARLOR-DEV-AUTH';

    // Validate challenge nonce if provided or if using default dev handshake
    if (!hasCustomPass) {
      const expiry = devChallenges.get(challengeNonce);
      if (!expiry || Date.now() > expiry) {
        res.status(401).json({
          error: 'Expired or missing developer challenge nonce. Refresh challenge and retry.',
        });
        return;
      }
      devChallenges.delete(challengeNonce);
    }

    const bufA = Buffer.from(providedPasskey);
    const bufB = Buffer.from(expectedSecret);
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      res.status(401).json({
        error: 'Invalid developer authorization passkey.',
      });
      return;
    }

    const devToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const expiresAt = now + DEV_SESSION_TTL_MS;
    devSessions.set(devToken, {token: devToken, createdAt: now, expiresAt});

    res.json({
      authorized: true,
      devToken,
      expiresAt,
      environment: process.env.NODE_ENV || 'development',
    });
  });

  app.post('/api/dev/revoke', (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      devSessions.delete(token);
    }
    res.json({revoked: true});
  });

  app.get('/api/dev/ping', requireDevAuth, (_req, res) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      serverTime: Date.now(),
      activeRoomsCount: rooms.size,
      serverHeapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
      serverRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
    });
  });

  app.get('/api/dev/inspect-room/:roomCode', requireDevAuth, (req, res) => {
    const code = String(req.params.roomCode || '')
      .trim()
      .toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: `Room "${code}" not found.`});
      return;
    }

    // SECURITY GUARANTEE: Secret deck role mappings are ONLY exposed if room.isDevSandbox === true
    const sandboxSecretRoles: RoleId[] | null = room.isDevSandbox
      ? Array.from(
          {length: STRICT_PLAYER_COUNT},
          (_, idx) => room.secretDeck.chitRoles[idx] || null,
        )
      : null;

    const sandboxPlayerRoles: Record<string, RoleId | null> | null =
      room.isDevSandbox ? {} : null;
    if (room.isDevSandbox && sandboxPlayerRoles) {
      for (const chit of room.gameState.chits) {
        if (chit.claimedByPlayerId) {
          sandboxPlayerRoles[chit.claimedByPlayerId] =
            room.secretDeck.chitRoles[chit.index] || null;
        }
      }
    }

    res.json({
      roomCode: room.roomCode,
      isDevSandbox: room.isDevSandbox,
      sandboxManualStepMode: Boolean(room.sandboxManualStepMode),
      hostPlayerId: room.hostPlayerId,
      room: toRoomSummary(room),
      gameState: room.gameState,
      sandboxSecretRoles,
      sandboxPlayerRoles,
      networkEvents: room.networkEvents,
      stats: room.stats,
    });
  });

  app.post('/api/dev/sandbox/create', requireDevAuth, (req, res) => {
    const hostName =
      sanitizeDisplayName(req.body?.displayName) || 'Dev Host Aditya';
    const hostId =
      typeof req.body?.playerId === 'string' && req.body.playerId.trim()
        ? req.body.playerId.trim().slice(0, 48)
        : `dev_host_${crypto.randomBytes(4).toString('hex')}`;
    const populateFive = req.body?.populateFive !== false;

    const sessionToken = crypto.randomBytes(24).toString('hex');
    const roomCode = generateRoomCode();

    const playersList: RoomPlayerInfo[] = [
      {
        playerId: hostId,
        name: hostName,
        isHost: true,
        isBot: false,
        seatIndex: 0,
        connected: true,
      },
    ];

    if (populateFive) {
      for (let i = 1; i < STRICT_PLAYER_COUNT; i++) {
        playersList.push({
          playerId: `dev_p${i + 1}_${roomCode}`,
          name: ROYAL_BOT_NAMES[i - 1] || `Test Player #${i + 1}`,
          isHost: false,
          isBot: true,
          seatIndex: i,
          connected: true,
        });
      }
    }

    const initialGS = createInitialRoomGameState(playersList, 3);
    const room: ServerRoomRecord = {
      roomCode,
      hostPlayerId: hostId,
      isDevSandbox: true,
      sandboxManualStepMode: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      players: playersList,
      playerTokens: new Map([[hostId, sessionToken]]),
      gameState: initialGS,
      secretDeck: createHostSecretDeck('sandbox-init', STRICT_PLAYER_COUNT),
      privateRolesByPlayer: new Map(),
      botTimer: null,
      networkEvents: [],
      stats: {
        reconnections: 0,
        failedRequests: 0,
        duplicateAttempts: 0,
        syncErrors: 0,
      },
    };

    recordRoomEvent(
      room,
      'DEV_SANDBOX_CREATED',
      `Isolated Developer Sandbox Room ${roomCode} created (${playersList.length}/${STRICT_PLAYER_COUNT} seated)`,
      hostId,
    );
    rooms.set(roomCode, room);

    res.json({
      roomCode,
      playerId: hostId,
      sessionToken,
      isDevSandbox: true,
      room: toRoomSummary(room),
      gameState: room.gameState,
    });
  });

  app.post('/api/dev/sandbox/action', requireDevAuth, (req, res) => {
    const code = String(req.body?.roomCode || '')
      .trim()
      .toUpperCase();
    const devAction = String(req.body?.devAction || '');
    const room = rooms.get(code);

    if (!room) {
      res.status(404).json({error: `Room "${code}" not found.`});
      return;
    }

    // Convert room to isolated sandbox ONLY if explicitly requested via CONVERT_TO_SANDBOX by authorized dev
    if (devAction === 'CONVERT_TO_SANDBOX') {
      room.isDevSandbox = true;
      room.sandboxManualStepMode = true;
      recordRoomEvent(
        room,
        'DEV_SANDBOX_ENABLED',
        `Room ${room.roomCode} converted to isolated Developer Sandbox`,
        room.hostPlayerId,
      );
    }

    if (!room.isDevSandbox) {
      res.status(403).json({
        error:
          'Security restriction: Developer testing actions are strictly restricted to isolated Developer Sandbox rooms. Create or convert to a Sandbox Room first.',
      });
      return;
    }

    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    room.sandboxManualStepMode = true;

    try {
      if (devAction === 'RESET_ROOM') {
        room.gameState = createInitialRoomGameState(
          room.players,
          room.gameState.maxRounds,
        );
        room.privateRolesByPlayer.clear();
        recordRoomEvent(
          room,
          'DEV_RESET_ROOM',
          'Sandbox room reset to LOBBY state',
        );
        broadcastRoomSync(room);
      } else if (devAction === 'JOIN_FIVE_TEST_PLAYERS') {
        while (room.players.length < STRICT_PLAYER_COUNT) {
          const idx = room.players.length;
          const pid = `dev_p${idx + 1}_${room.roomCode}_${Date.now().toString(36).slice(-3)}`;
          const name = ROYAL_BOT_NAMES[idx - 1] || `Test Player #${idx + 1}`;
          room.players.push({
            playerId: pid,
            name,
            isHost: false,
            isBot: true,
            seatIndex: idx,
            connected: true,
          });
          room.gameState.customNames[pid] = name;
          room.gameState.lcTotals[pid] = 0;
          room.gameState.standings[pid] = 0;
          if (room.gameState.scores) room.gameState.scores[pid] = 0;
        }
        room.gameState.activePlayerIds = room.players.map((p) => p.playerId);
        recordRoomEvent(
          room,
          'DEV_JOIN_5_PLAYERS',
          `Seated ${room.players.length}/${STRICT_PLAYER_COUNT} test players`,
        );
        broadcastRoomSync(room);
      } else if (devAction === 'START_TEST_ROUND') {
        if (room.players.length < STRICT_PLAYER_COUNT) {
          while (room.players.length < STRICT_PLAYER_COUNT) {
            const idx = room.players.length;
            const pid = `dev_p${idx + 1}_${room.roomCode}`;
            const name = ROYAL_BOT_NAMES[idx - 1] || `Test Player #${idx + 1}`;
            room.players.push({
              playerId: pid,
              name,
              isHost: false,
              isBot: true,
              seatIndex: idx,
              connected: true,
            });
          }
        }
        startNewRoundInRoom(room, room.gameState.status === 'LOBBY');
      } else if (devAction === 'STEP_CHIT_SELECTION') {
        if (room.gameState.status !== 'PLAYING') {
          startNewRoundInRoom(room, true);
        }
        const gs = room.gameState;
        if (gs.phase === 'CHIT_DRAW' && gs.pendingChitIndex === null) {
          const activeId = gs.activePlayerIds[gs.activePlayerIndex];
          const available = gs.chits.find((c) => c.claimedByPlayerId === null);
          if (activeId && available) {
            applyAuthoritativeAction(room, activeId, {
              type: 'PICK_CHIT',
              payload: {chitIndex: available.index},
            });
          }
        }
      } else if (devAction === 'STEP_CHIT_CONFIRMATION') {
        const gs = room.gameState;
        if (
          gs.status === 'PLAYING' &&
          gs.phase === 'CHIT_DRAW' &&
          gs.pendingChitIndex !== null
        ) {
          const activeId = gs.activePlayerIds[gs.activePlayerIndex];
          if (activeId) {
            applyAuthoritativeAction(room, activeId, {
              type: 'CONFIRM_CHIT',
              payload: {},
            });
          }
        }
      } else if (devAction === 'FAST_FORWARD_TO_DEDUCTION') {
        if (
          room.gameState.status !== 'PLAYING' ||
          room.gameState.phase === 'RESULT'
        ) {
          startNewRoundInRoom(room, room.gameState.status === 'LOBBY');
        }
        let safety = 0;
        while (
          room.gameState.status === 'PLAYING' &&
          room.gameState.phase === 'CHIT_DRAW' &&
          safety < 15
        ) {
          safety++;
          const gs = room.gameState;
          const activeId = gs.activePlayerIds[gs.activePlayerIndex];
          if (!activeId) break;
          if (gs.pendingChitIndex === null) {
            const avail = gs.chits.find((c) => c.claimedByPlayerId === null);
            if (!avail) break;
            applyAuthoritativeAction(room, activeId, {
              type: 'PICK_CHIT',
              payload: {chitIndex: avail.index},
            });
          } else {
            applyAuthoritativeAction(room, activeId, {
              type: 'CONFIRM_CHIT',
              payload: {},
            });
          }
        }
      } else if (
        devAction === 'SIMULATE_CORRECT_GUESS' ||
        devAction === 'SIMULATE_INCORRECT_GUESS'
      ) {
        if (
          room.gameState.status !== 'PLAYING' ||
          room.gameState.phase === 'RESULT'
        ) {
          startNewRoundInRoom(room, room.gameState.status === 'LOBBY');
        }
        let safety = 0;
        while (
          room.gameState.status === 'PLAYING' &&
          room.gameState.phase === 'CHIT_DRAW' &&
          safety < 15
        ) {
          safety++;
          const gs = room.gameState;
          const activeId = gs.activePlayerIds[gs.activePlayerIndex];
          if (!activeId) break;
          if (gs.pendingChitIndex === null) {
            const avail = gs.chits.find((c) => c.claimedByPlayerId === null);
            if (!avail) break;
            applyAuthoritativeAction(room, activeId, {
              type: 'PICK_CHIT',
              payload: {chitIndex: avail.index},
            });
          } else {
            applyAuthoritativeAction(room, activeId, {
              type: 'CONFIRM_CHIT',
              payload: {},
            });
          }
        }

        if (
          room.gameState.phase === 'DEDUCTION' &&
          room.gameState.policePlayerId
        ) {
          const allRoles = ensureAllFiveChitRolesAssigned(room.secretDeck);
          let dongaIdx = -1;
          for (let i = 0; i < STRICT_PLAYER_COUNT; i++) {
            if (allRoles[i] === 'DONGA') {
              dongaIdx = i;
              break;
            }
          }
          const policeIdx = room.gameState.policeChitIndex ?? -1;
          let targetSuspectIdx = dongaIdx;
          if (devAction === 'SIMULATE_INCORRECT_GUESS') {
            for (let i = 0; i < STRICT_PLAYER_COUNT; i++) {
              if (i !== dongaIdx && i !== policeIdx) {
                targetSuspectIdx = i;
                break;
              }
            }
          }
          if (targetSuspectIdx >= 0) {
            applyAuthoritativeAction(room, room.gameState.policePlayerId, {
              type: 'SUBMIT_GUESS',
              payload: {suspectChitIndex: targetSuspectIdx},
            });
          }
        }
      } else if (devAction === 'NEXT_ROUND_TRANSITION') {
        if (
          room.gameState.status === 'PLAYING' &&
          room.gameState.phase === 'RESULT'
        ) {
          if (room.gameState.round >= room.gameState.maxRounds) {
            applyAuthoritativeAction(room, room.hostPlayerId, {
              type: 'FINISH_ROUND',
              payload: {},
            });
          } else {
            startNewRoundInRoom(room, false);
          }
        } else if (room.gameState.status === 'PODIUM') {
          startNewRoundInRoom(room, true);
        }
      } else if (devAction === 'SIMULATE_DISCONNECT') {
        const targetId =
          typeof req.body?.targetPlayerId === 'string'
            ? req.body.targetPlayerId
            : room.players[1]?.playerId || room.players[0]?.playerId;
        const targetPlayer = room.players.find((p) => p.playerId === targetId);
        if (targetPlayer) {
          targetPlayer.connected = false;
          recordRoomEvent(
            room,
            'DEV_SIMULATED_DISCONNECT',
            `Simulated disconnect for ${targetPlayer.name} (${targetPlayer.playerId})`,
            targetPlayer.playerId,
            true,
          );
          broadcastRoomSync(room);
        }
      } else if (devAction === 'SIMULATE_RECONNECT') {
        let count = 0;
        room.players.forEach((p) => {
          if (!p.connected) {
            p.connected = true;
            count++;
          }
        });
        if (count === 0 && room.players[1]) {
          room.players[1].connected = true;
          count = 1;
        }
        room.stats.reconnections += count;
        recordRoomEvent(
          room,
          'DEV_SIMULATED_RECONNECT',
          `Simulated reconnection for ${count} player(s) with state & private role preservation`,
        );
        broadcastRoomSync(room);
      } else if (devAction === 'TOGGLE_AUTO_BOTS') {
        room.sandboxManualStepMode = !room.sandboxManualStepMode;
        if (!room.sandboxManualStepMode) {
          scheduleBotTurnIfNeeded(room);
        }
      }

      res.json({
        ok: true,
        roomCode: room.roomCode,
        isDevSandbox: room.isDevSandbox,
        sandboxManualStepMode: Boolean(room.sandboxManualStepMode),
        room: toRoomSummary(room),
        gameState: room.gameState,
        sandboxSecretRoles: Array.from(
          {length: STRICT_PLAYER_COUNT},
          (_, idx) => room.secretDeck.chitRoles[idx] || null,
        ),
        networkEvents: room.networkEvents,
        stats: room.stats,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Sandbox action failed.';
      res.status(400).json({error: msg});
    }
  });

  // =========================================================
  // 3. HTTP + WEBSOCKET SERVER ATTACHMENT
  // =========================================================
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({server: httpServer, path: '/ws'});

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'AUTH_ROOM') {
          const roomCode = String(msg.roomCode || '')
            .trim()
            .toUpperCase();
          const playerId = String(msg.playerId || '');
          const token = String(msg.sessionToken || '');
          const room = rooms.get(roomCode);
          if (!room || room.playerTokens.get(playerId) !== token) {
            ws.send(
              JSON.stringify({
                type: SyncEventType.ROOM_ERROR,
                error: 'Invalid room code or session token.',
              }),
            );
            return;
          }

          socketMeta.set(ws, {roomCode, playerId, authenticated: true});
          const p = room.players.find((pl) => pl.playerId === playerId);
          if (p) p.connected = true;

          broadcastRoomSync(room);

          // If this player already claimed a chit in the current round, privately re-send ONLY their own role
          const mySecret = room.privateRolesByPlayer.get(playerId);
          if (mySecret && mySecret.roundId === room.gameState.roundId) {
            ws.send(
              JSON.stringify({
                type: SyncEventType.PRIVATE_ROLE_REVEAL,
                gameId: GAME_ID,
                lobbyId: room.roomCode,
                payload: {
                  targetPlayerId: playerId,
                  chitIndex: mySecret.chitIndex,
                  role: mySecret.role,
                  roundId: mySecret.roundId,
                },
              }),
            );
          }
          return;
        }

        const meta = socketMeta.get(ws);
        if (!meta || !meta.authenticated) return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;

        // Parse payload if stringified
        const payload =
          typeof msg.payload === 'string'
            ? JSON.parse(msg.payload)
            : msg.payload || {};

        if (msg.type === SyncEventType.DISPLAY_NAME_SYNC) {
          const clean = sanitizeDisplayName(payload.name);
          if (!clean) return;
          const p = room.players.find((pl) => pl.playerId === meta.playerId);
          if (p) p.name = clean;
          room.gameState.customNames[meta.playerId] = clean;
          broadcastRoomSync(room);
          return;
        }

        if (msg.type === SyncEventType.REQUEST_MY_ROLE) {
          const mySecret = room.privateRolesByPlayer.get(meta.playerId);
          if (mySecret && mySecret.roundId === room.gameState.roundId) {
            ws.send(
              JSON.stringify({
                type: SyncEventType.PRIVATE_ROLE_REVEAL,
                gameId: GAME_ID,
                lobbyId: room.roomCode,
                payload: {
                  targetPlayerId: meta.playerId,
                  chitIndex: mySecret.chitIndex,
                  role: mySecret.role,
                  roundId: mySecret.roundId,
                },
              }),
            );
          }
          return;
        }

        if (msg.type === 'HOST_SET_ROUNDS') {
          if (meta.playerId !== room.hostPlayerId) return;
          const rounds = Math.max(
            1,
            Math.min(10, Number(payload.maxRounds || 3)),
          );
          room.gameState.maxRounds = rounds;
          broadcastRoomSync(room);
          return;
        }

        if (msg.type === SyncEventType.TOURNAMENT_START) {
          if (meta.playerId !== room.hostPlayerId) return;
          if (room.players.length !== STRICT_PLAYER_COUNT) {
            ws.send(
              JSON.stringify({
                type: SyncEventType.ROOM_ERROR,
                error: `Cannot start: Exactly ${STRICT_PLAYER_COUNT} players are required (${room.players.length}/${STRICT_PLAYER_COUNT} connected).`,
              }),
            );
            return;
          }
          if (typeof payload.maxRounds === 'number') {
            room.gameState.maxRounds = Math.max(
              1,
              Math.min(10, payload.maxRounds),
            );
          }
          startNewRoundInRoom(room, true);
          return;
        }

        if (msg.type === SyncEventType.ROUND_START) {
          if (meta.playerId !== room.hostPlayerId) return;
          if (room.players.length !== STRICT_PLAYER_COUNT) return;
          startNewRoundInRoom(room, false);
          return;
        }

        if (msg.type === SyncEventType.RETURN_TO_LOBBY) {
          if (meta.playerId !== room.hostPlayerId) return;
          if (room.botTimer) {
            clearTimeout(room.botTimer);
            room.botTimer = null;
          }
          room.gameState = createInitialRoomGameState(
            room.players,
            room.gameState.maxRounds,
          );
          broadcastRoomSync(room);
          return;
        }

        if (msg.type === SyncEventType.FORFEIT) {
          if (room.gameState.status !== 'PLAYING') return;
          room.gameState = {
            ...room.gameState,
            isForfeit: true,
            forfeiterId: meta.playerId,
            forfeitedPlayerIds: [
              ...(room.gameState.forfeitedPlayerIds || []),
              meta.playerId,
            ],
          };
          const otherPlayers = room.gameState.activePlayerIds.filter(
            (id) => id !== meta.playerId,
          );
          endMatchToPodium(room, otherPlayers[0] || null);
          return;
        }

        if (msg.type === SyncEventType.INPUT_SYNC && payload.action) {
          applyAuthoritativeAction(
            room,
            meta.playerId,
            payload.action as ChitsAction,
          );
          return;
        }
      } catch (err) {
        console.error('[WS] Message parse error:', err);
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      socketMeta.delete(ws);
      if (meta) {
        const room = rooms.get(meta.roomCode);
        if (room) {
          const p = room.players.find((pl) => pl.playerId === meta.playerId);
          if (p && !p.isBot) {
            p.connected = false;
            broadcastRoomSync(room);
          }
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[CHITS Server] Royal Parlor 5-Player Server & WebSocket running on http://0.0.0.0:${PORT}`,
    );
  });
}

startServer();
