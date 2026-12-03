import React, {useCallback, useEffect, useRef, useState} from 'react';
import {getConfig, STRICT_PLAYER_COUNT} from './constants';
import {MultiplayerGameState} from './MultiplayerOverlays';
import {SyncEventType} from './types';
import {Player} from './useMultiplayerLobby';
import {PlaygroundSdk} from './utils/playground-fake';

export interface UseTournamentOptions<TState extends MultiplayerGameState> {
  gameId: string;
  maxActivePlayers?: number;
  sdk: PlaygroundSdk | null;
  isHost: boolean;
  isHostRef: React.MutableRefObject<boolean>;
  myPlayerId: string | null;
  myPlayerIdRef: React.MutableRefObject<string | null>;
  players: Player[];
  playersRef: React.MutableRefObject<Player[]>;
  lobbyId: string | null;
  lobbyIdRef: React.MutableRefObject<string | null>;
  appScreen: 'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM';
  appScreenRef: React.MutableRefObject<'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'>;
  setAppScreen: React.Dispatch<
    React.SetStateAction<'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'>
  >;
  onGameEventRef: React.MutableRefObject<((event: any) => void) | null>;
  onCustomGameEvent?: (
    event: any,
    payload: any,
    fallbackSenderId?: string,
  ) => void;
  initialCustomState: Omit<TState, keyof MultiplayerGameState>;
  onInitRound?: (isFirstRound: boolean, currentGS: TState) => Partial<TState>;
  onResetMatch?: () => Partial<TState>;
  onForfeit?: (
    forfeiterId: string,
    remainingActive: string[],
    currentGS: TState,
  ) => Partial<TState>;
}

export function useTournament<TState extends MultiplayerGameState>(
  opts: UseTournamentOptions<TState>,
) {
  const {
    gameId,
    sdk,
    isHostRef,
    myPlayerIdRef,
    playersRef,
    lobbyIdRef,
    setAppScreen,
    onGameEventRef,
    onCustomGameEvent,
    initialCustomState,
  } = opts;

  const getDefaultRounds = useCallback(() => {
    return (getConfig('tournamentRounds') as number) || 3;
  }, []);

  const [customRounds, setCustomRoundsState] = useState<number | null>(null);

  const [gameState, setGameState] = useState<TState>(() => {
    return {
      status: 'LOBBY',
      tick: 1,
      round: 1,
      maxRounds: getDefaultRounds(),
      activePlayerIds: [],
      queue: [],
      forfeitedPlayerIds: [],
      scores: {},
      winnerId: null,
      standings: {},
      tournamentWinnerId: null,
      isForfeit: false,
      forfeiterId: null,
      ...initialCustomState,
    } as unknown as TState;
  });

  const gameStateRef = useRef<TState>(gameState);
  gameStateRef.current = gameState;

  const setCustomRounds = useCallback(
    (roundsOrUpdater: number | ((prev: number | null) => number)) => {
      setCustomRoundsState((prev) => {
        const nextVal =
          typeof roundsOrUpdater === 'function'
            ? roundsOrUpdater(prev)
            : roundsOrUpdater;
        const clamped = Math.max(1, Math.min(10, nextVal));
        if (sdk && lobbyIdRef.current && isHostRef.current) {
          sdk.sendGameEvent({
            type: 'HOST_SET_ROUNDS',
            gameId,
            lobbyId: lobbyIdRef.current,
            payload: JSON.stringify({maxRounds: clamped}),
          });
        }
        return clamped;
      });
    },
    [sdk, lobbyIdRef, isHostRef, gameId],
  );

  // Listen to authoritative server WebSocket events
  useEffect(() => {
    onGameEventRef.current = (event: any) => {
      if (!event) return;
      let parsedPayload: any = {};
      if (typeof event.payload === 'string') {
        try {
          parsedPayload = JSON.parse(event.payload);
        } catch {
          parsedPayload = {};
        }
      } else if (event.payload && typeof event.payload === 'object') {
        parsedPayload = event.payload;
      }

      if (event.type === SyncEventType.STATE_SYNC) {
        const nextGS = {...gameStateRef.current, ...parsedPayload};
        delete (nextGS as any)._full;
        gameStateRef.current = nextGS;
        setGameState(nextGS);

        if (nextGS.status === 'PLAYING') {
          setAppScreen('PLAYING');
        } else if (nextGS.status === 'PODIUM') {
          setAppScreen('PODIUM');
        } else if (nextGS.status === 'LOBBY') {
          setAppScreen((prev) => (prev === 'BOOT' ? 'BOOT' : 'LOBBY'));
        }
        return;
      }

      onCustomGameEvent?.(event, parsedPayload, event.senderId);
    };
  }, [onGameEventRef, onCustomGameEvent, setAppScreen]);

  const commenceTournament = useCallback(() => {
    if (!isHostRef.current || !sdk || !lobbyIdRef.current) return;
    // Strict 5-player check
    if (playersRef.current.length !== STRICT_PLAYER_COUNT) {
      console.warn(
        `[Tournament] Cannot commence: strictly requires ${STRICT_PLAYER_COUNT} players.`,
      );
      return;
    }
    const maxRounds =
      customRounds !== null ? customRounds : getDefaultRounds();
    sdk.sendGameEvent({
      type: SyncEventType.TOURNAMENT_START,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({maxRounds}),
    });
  }, [
    isHostRef,
    sdk,
    lobbyIdRef,
    playersRef,
    customRounds,
    getDefaultRounds,
    gameId,
  ]);

  const startNextRound = useCallback(() => {
    if (!isHostRef.current || !sdk || !lobbyIdRef.current) return;
    if (playersRef.current.length !== STRICT_PLAYER_COUNT) return;
    sdk.sendGameEvent({
      type: SyncEventType.ROUND_START,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({}),
    });
  }, [isHostRef, sdk, lobbyIdRef, playersRef, gameId]);

  const hostEndMatch = useCallback(
    (_winnerId: string | null) => {
      if (!isHostRef.current || !sdk || !lobbyIdRef.current) return;
      sdk.sendGameEvent({
        type: SyncEventType.INPUT_SYNC,
        gameId,
        lobbyId: lobbyIdRef.current,
        payload: JSON.stringify({
          senderId: myPlayerIdRef.current,
          action: {type: 'FINISH_ROUND', payload: {}},
        }),
      });
    },
    [isHostRef, sdk, lobbyIdRef, myPlayerIdRef, gameId],
  );

  const restartTournament = useCallback(() => {
    if (!isHostRef.current || !sdk || !lobbyIdRef.current) return;
    if (playersRef.current.length !== STRICT_PLAYER_COUNT) return;
    const maxRounds =
      customRounds !== null ? customRounds : getDefaultRounds();
    sdk.sendGameEvent({
      type: SyncEventType.TOURNAMENT_START,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({maxRounds}),
    });
  }, [
    isHostRef,
    sdk,
    lobbyIdRef,
    playersRef,
    customRounds,
    getDefaultRounds,
    gameId,
  ]);

  const returnToLobby = useCallback(() => {
    if (!isHostRef.current || !sdk || !lobbyIdRef.current) return;
    sdk.sendGameEvent({
      type: SyncEventType.RETURN_TO_LOBBY,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({}),
    });
  }, [isHostRef, sdk, lobbyIdRef, gameId]);

  const endLobby = useCallback(() => {
    if (!sdk || !lobbyIdRef.current) {
      setAppScreen('LOBBY');
      return;
    }
    sdk.sendGameEvent({
      type: SyncEventType.RETURN_TO_LOBBY,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({}),
    });
    setAppScreen('LOBBY');
  }, [sdk, lobbyIdRef, gameId, setAppScreen]);

  const handleForfeit = useCallback(() => {
    if (!sdk || !lobbyIdRef.current || !myPlayerIdRef.current) return;
    sdk.sendGameEvent({
      type: SyncEventType.FORFEIT,
      gameId,
      lobbyId: lobbyIdRef.current,
      payload: JSON.stringify({forfeiterId: myPlayerIdRef.current}),
    });
  }, [sdk, lobbyIdRef, myPlayerIdRef, gameId]);

  return {
    gameState,
    setGameState,
    gameStateRef,
    customRounds,
    setCustomRounds,
    getDefaultRounds,
    commenceTournament,
    startNextRound,
    hostEndMatch,
    restartTournament,
    endLobby,
    returnToLobby,
    handleForfeit,
  };
}
