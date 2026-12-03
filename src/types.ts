export enum SyncEventType {
  STATE_SYNC = 'STATE_SYNC',
  INPUT_SYNC = 'INPUT_SYNC',
  PRIVATE_ROLE_REVEAL = 'PRIVATE_ROLE_REVEAL',
  REQUEST_MY_ROLE = 'REQUEST_MY_ROLE',
  DISPLAY_NAME_SYNC = 'DISPLAY_NAME_SYNC',
  TOURNAMENT_START = 'TOURNAMENT_START',
  ROUND_START = 'ROUND_START',
  MATCH_END = 'MATCH_END',
  FORFEIT = 'FORFEIT',
  RETURN_TO_LOBBY = 'RETURN_TO_LOBBY',
  ROOM_ERROR = 'ROOM_ERROR',
}

export interface RoomPlayerInfo {
  playerId: string;
  name: string;
  isHost: boolean;
  isBot?: boolean;
  seatIndex: number;
  connected: boolean;
}

export interface RoomSummary {
  roomCode: string;
  hostPlayerId: string;
  status: 'LOBBY' | 'PLAYING' | 'PODIUM';
  players: RoomPlayerInfo[];
  maxPlayers: 5;
  minPlayers: 5;
  createdAt: number;
}
