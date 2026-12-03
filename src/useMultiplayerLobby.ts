import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {STRICT_PLAYER_COUNT} from './constants';
import {RoomPlayerInfo, RoomSummary, SyncEventType} from './types';
import {PlaygroundSdk} from './utils/playground-fake';

export interface Player {
  playerId: string;
  name: string;
  isHost?: boolean;
  isBot?: boolean;
  seatIndex?: number;
  connected?: boolean;
}

export interface UseMultiplayerLobbyOptions {
  onLobbyJoined?: (lobbyId: string, players: Player[], isHost: boolean) => void;
  onServerRoomState?: (room: RoomSummary, gameState: any) => void;
}

interface SessionMemoryIdentity {
  playerId: string;
  sessionToken: string;
  displayName: string;
  roomCode: string | null;
}

let inMemoryIdentity: SessionMemoryIdentity = {
  playerId: `p_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`,
  sessionToken: '',
  displayName: '',
  roomCode: null,
};

export function useMultiplayerLobby(options: UseMultiplayerLobbyOptions = {}) {
  const [isSdkReady] = useState(true);
  const [lobbyId, setLobbyId] = useState<string | null>(
    inMemoryIdentity.roomCode,
  );
  const lobbyIdRef = useRef<string | null>(inMemoryIdentity.roomCode);
  lobbyIdRef.current = lobbyId;

  const [isHost, setIsHost] = useState<boolean>(false);
  const isHostRef = useRef<boolean>(false);
  isHostRef.current = isHost;

  const [myPlayerId, setMyPlayerId] = useState<string | null>(
    inMemoryIdentity.playerId,
  );
  const myPlayerIdRef = useRef<string | null>(inMemoryIdentity.playerId);
  myPlayerIdRef.current = myPlayerId;

  const [sessionToken, setSessionToken] = useState<string>(
    inMemoryIdentity.sessionToken,
  );
  const sessionTokenRef = useRef<string>(inMemoryIdentity.sessionToken);
  sessionTokenRef.current = sessionToken;

  const [players, setPlayers] = useState<Player[]>([]);
  const playersRef = useRef<Player[]>([]);
  playersRef.current = players;

  const [networkStatus, setNetworkStatus] = useState<string>('Ready');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [isBusyRoomAction, setIsBusyRoomAction] = useState<boolean>(false);

  const onGameEventRef = useRef<((event: any) => void) | null>(null);
  const onServerRoomStateRef = useRef(options.onServerRoomState);
  onServerRoomStateRef.current = options.onServerRoomState;
  const onLobbyJoinedRef = useRef(options.onLobbyJoined);
  onLobbyJoinedRef.current = options.onLobbyJoined;

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const connectWebSocket = useCallback(
    (code: string, pid: string, token: string) => {
      if (typeof window === 'undefined') return;
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      setNetworkStatus(`Connecting (${code})...`);

      ws.onopen = () => {
        setNetworkStatus(`Connected · Room ${code}`);
        ws.send(
          JSON.stringify({
            type: 'AUTH_ROOM',
            roomCode: code,
            playerId: pid,
            sessionToken: token,
          }),
        );
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (!msg || typeof msg !== 'object') return;

          if (msg.type === 'ROOM_STATE_UPDATE' && msg.room && msg.gameState) {
            const summary = msg.room as RoomSummary;
            const mappedPlayers: Player[] = summary.players.map(
              (p: RoomPlayerInfo) => ({
                playerId: p.playerId,
                name: p.name,
                isHost: p.isHost,
                isBot: p.isBot,
                seatIndex: p.seatIndex,
                connected: p.connected,
              }),
            );
            setPlayers(mappedPlayers);
            playersRef.current = mappedPlayers;
            const hostFlag = summary.hostPlayerId === myPlayerIdRef.current;
            setIsHost(hostFlag);
            isHostRef.current = hostFlag;

            onServerRoomStateRef.current?.(summary, msg.gameState);
            onGameEventRef.current?.({
              type: SyncEventType.STATE_SYNC,
              lobbyId: summary.roomCode,
              round: msg.gameState.round,
              tick: msg.gameState.tick,
              payload: JSON.stringify({...msg.gameState, _full: true}),
            });
            return;
          }

          if (msg.type === SyncEventType.PRIVATE_ROLE_REVEAL) {
            onGameEventRef.current?.({
              type: SyncEventType.PRIVATE_ROLE_REVEAL,
              lobbyId: code,
              payload:
                typeof msg.payload === 'string'
                  ? msg.payload
                  : JSON.stringify(msg.payload),
            });
            return;
          }

          if (msg.type === SyncEventType.ROOM_ERROR) {
            setRoomError(String(msg.error || 'Parlor room error.'));
            return;
          }

          onGameEventRef.current?.(msg);
        } catch (err) {
          console.error('[Lobby WS] Failed to parse message:', err);
        }
      };

      ws.onclose = () => {
        if (lobbyIdRef.current === code) {
          setNetworkStatus(`Reconnecting (${code})...`);
          if (reconnectTimerRef.current) {
            window.clearTimeout(reconnectTimerRef.current);
          }
          reconnectTimerRef.current = window.setTimeout(() => {
            if (lobbyIdRef.current === code && sessionTokenRef.current) {
              connectWebSocket(
                code,
                myPlayerIdRef.current || pid,
                sessionTokenRef.current,
              );
            }
          }, 1400);
        }
      };
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  const createRoom = useCallback(
    async (
      displayName: string,
      autoFillBots = false,
    ): Promise<{ok: boolean; roomCode?: string; error?: string}> => {
      const cleanName = displayName.trim();
      if (!cleanName) {
        const msg = 'Enter a non-empty parlor display name.';
        setRoomError(msg);
        return {ok: false, error: msg};
      }

      setIsBusyRoomAction(true);
      setRoomError(null);
      try {
        const res = await fetch('/api/rooms/create', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            displayName: cleanName,
            playerId: myPlayerIdRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          const errMsg = data?.error || 'Could not create parlor room.';
          setRoomError(errMsg);
          return {ok: false, error: errMsg};
        }

        const code = String(data.roomCode);
        const pid = String(data.playerId);
        const token = String(data.sessionToken);

        inMemoryIdentity = {
          playerId: pid,
          sessionToken: token,
          displayName: cleanName,
          roomCode: code,
        };

        setMyPlayerId(pid);
        myPlayerIdRef.current = pid;
        setSessionToken(token);
        sessionTokenRef.current = token;
        setLobbyId(code);
        lobbyIdRef.current = code;
        setIsHost(true);
        isHostRef.current = true;

        let latestRoom = data.room as RoomSummary;
        let latestGS = data.gameState;

        if (autoFillBots) {
          const fillRes = await fetch('/api/rooms/fill-bots', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              roomCode: code,
              playerId: pid,
              sessionToken: token,
            }),
          });
          if (fillRes.ok) {
            const fillData = await fillRes.json();
            latestRoom = fillData.room;
            latestGS = fillData.gameState;
          }
        }

        const mapped: Player[] = latestRoom.players.map((p) => ({
          playerId: p.playerId,
          name: p.name,
          isHost: p.isHost,
          isBot: p.isBot,
          seatIndex: p.seatIndex,
          connected: p.connected,
        }));
        setPlayers(mapped);
        playersRef.current = mapped;

        onServerRoomStateRef.current?.(latestRoom, latestGS);
        onLobbyJoinedRef.current?.(code, mapped, true);
        connectWebSocket(code, pid, token);

        return {ok: true, roomCode: code};
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Network error creating room.';
        setRoomError(msg);
        return {ok: false, error: msg};
      } finally {
        setIsBusyRoomAction(false);
      }
    },
    [connectWebSocket],
  );

  const joinRoom = useCallback(
    async (
      displayName: string,
      roomCodeInput: string,
    ): Promise<{ok: boolean; roomCode?: string; error?: string}> => {
      const cleanName = displayName.trim();
      if (!cleanName) {
        const msg = 'Enter a non-empty parlor display name.';
        setRoomError(msg);
        return {ok: false, error: msg};
      }
      const cleanCode = roomCodeInput.trim().toUpperCase();
      if (!cleanCode) {
        const msg = 'Enter the 6-character room code shared by the host.';
        setRoomError(msg);
        return {ok: false, error: msg};
      }

      setIsBusyRoomAction(true);
      setRoomError(null);
      try {
        const res = await fetch('/api/rooms/join', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            displayName: cleanName,
            roomCode: cleanCode,
            playerId: myPlayerIdRef.current,
            sessionToken: sessionTokenRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          const errMsg =
            data?.error || 'Unable to join room with the provided code.';
          setRoomError(errMsg);
          return {ok: false, error: errMsg};
        }

        const code = String(data.roomCode);
        const pid = String(data.playerId);
        const token = String(data.sessionToken);
        const summary = data.room as RoomSummary;
        const hostFlag = summary.hostPlayerId === pid;

        inMemoryIdentity = {
          playerId: pid,
          sessionToken: token,
          displayName: cleanName,
          roomCode: code,
        };

        setMyPlayerId(pid);
        myPlayerIdRef.current = pid;
        setSessionToken(token);
        sessionTokenRef.current = token;
        setLobbyId(code);
        lobbyIdRef.current = code;
        setIsHost(hostFlag);
        isHostRef.current = hostFlag;

        const mapped: Player[] = summary.players.map((p) => ({
          playerId: p.playerId,
          name: p.name,
          isHost: p.isHost,
          isBot: p.isBot,
          seatIndex: p.seatIndex,
          connected: p.connected,
        }));
        setPlayers(mapped);
        playersRef.current = mapped;

        onServerRoomStateRef.current?.(summary, data.gameState);
        onLobbyJoinedRef.current?.(code, mapped, hostFlag);
        connectWebSocket(code, pid, token);

        return {ok: true, roomCode: code};
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Network error joining room.';
        setRoomError(msg);
        return {ok: false, error: msg};
      } finally {
        setIsBusyRoomAction(false);
      }
    },
    [connectWebSocket],
  );

  const fillEmptySeatsWithBots = useCallback(async () => {
    if (!lobbyIdRef.current || !myPlayerIdRef.current || !sessionTokenRef.current)
      return;
    setIsBusyRoomAction(true);
    setRoomError(null);
    try {
      const res = await fetch('/api/rooms/fill-bots', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          roomCode: lobbyIdRef.current,
          playerId: myPlayerIdRef.current,
          sessionToken: sessionTokenRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRoomError(data?.error || 'Could not fill bot seats.');
      }
    } catch {
      setRoomError('Network error filling seats.');
    } finally {
      setIsBusyRoomAction(false);
    }
  }, []);

  const clearBotSeats = useCallback(async () => {
    if (!lobbyIdRef.current || !myPlayerIdRef.current || !sessionTokenRef.current)
      return;
    setIsBusyRoomAction(true);
    setRoomError(null);
    try {
      const res = await fetch('/api/rooms/clear-bots', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          roomCode: lobbyIdRef.current,
          playerId: myPlayerIdRef.current,
          sessionToken: sessionTokenRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRoomError(data?.error || 'Could not clear bot seats.');
      }
    } catch {
      setRoomError('Network error clearing bot seats.');
    } finally {
      setIsBusyRoomAction(false);
    }
  }, []);

  const leaveRoom = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    inMemoryIdentity.roomCode = null;
    setLobbyId(null);
    lobbyIdRef.current = null;
    setPlayers([]);
    playersRef.current = [];
    setIsHost(false);
    isHostRef.current = false;
    setNetworkStatus('Ready');
    setRoomError(null);
  }, []);

  const adoptRoomSession = useCallback(
    (data: {
      roomCode: string;
      playerId: string;
      sessionToken: string;
      room: RoomSummary;
      gameState: any;
    }) => {
      const code = String(data.roomCode);
      const pid = String(data.playerId);
      const token = String(data.sessionToken);
      const summary = data.room;
      const hostFlag = summary.hostPlayerId === pid;
      const hostPlayer = summary.players.find((p) => p.playerId === pid);

      inMemoryIdentity = {
        playerId: pid,
        sessionToken: token,
        displayName: hostPlayer?.name || 'Dev Host',
        roomCode: code,
      };

      setMyPlayerId(pid);
      myPlayerIdRef.current = pid;
      setSessionToken(token);
      sessionTokenRef.current = token;
      setLobbyId(code);
      lobbyIdRef.current = code;
      setIsHost(hostFlag);
      isHostRef.current = hostFlag;

      const mapped: Player[] = summary.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        isHost: p.isHost,
        isBot: p.isBot,
        seatIndex: p.seatIndex,
        connected: p.connected,
      }));
      setPlayers(mapped);
      playersRef.current = mapped;

      onServerRoomStateRef.current?.(summary, data.gameState);
      onGameEventRef.current?.({
        type: SyncEventType.STATE_SYNC,
        lobbyId: summary.roomCode,
        round: data.gameState.round,
        tick: data.gameState.tick,
        payload: JSON.stringify({...data.gameState, _full: true}),
      });
      onLobbyJoinedRef.current?.(code, mapped, hostFlag);
      connectWebSocket(code, pid, token);
    },
    [connectWebSocket],
  );

  const sdk = useMemo<PlaygroundSdk>(() => {
    return {
      maxPlayers: STRICT_PLAYER_COUNT,
      minPlayers: STRICT_PLAYER_COUNT,
      sendGameEvent: (payload: Record<string, any>) => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify(payload));
        }
      },
      scoreUpdated: (_score: {value: number; level?: string}) => {},
      gameOver: () => {},
    };
  }, []);

  const getPlayerName = useCallback((id: string | null | undefined): string => {
    if (!id) return 'Waiting...';
    const found = playersRef.current.find((p) => p.playerId === id);
    if (found && found.name.trim()) return found.name;
    return `Seat ${id.slice(0, 5)}`;
  }, []);

  return {
    sdk,
    isSdkReady,
    lobbyId,
    lobbyIdRef,
    isHost,
    isHostRef,
    myPlayerId,
    myPlayerIdRef,
    sessionToken,
    sessionTokenRef,
    players,
    playersRef,
    networkStatus,
    roomError,
    setRoomError,
    isBusyRoomAction,
    createRoom,
    joinRoom,
    fillEmptySeatsWithBots,
    clearBotSeats,
    leaveRoom,
    adoptRoomSession,
    getPlayerName,
    onGameEventRef,
  };
}
