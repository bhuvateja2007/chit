import {STRICT_PLAYER_COUNT} from '../constants';

export interface PlaygroundPlayer {
  playerId: string;
  name: string;
  isHost?: boolean;
  isBot?: boolean;
  seatIndex?: number;
}

export interface PlaygroundSdk {
  maxPlayers: number;
  minPlayers: number;
  sendGameEvent: (payload: Record<string, any>) => void;
  scoreUpdated: (score: {value: number; level?: string}) => void;
  gameOver: () => void;
}

export const DEFAULT_PLAYGROUND_CAPACITIES = {
  minPlayers: STRICT_PLAYER_COUNT,
  maxPlayers: STRICT_PLAYER_COUNT,
  activePlayersCount: STRICT_PLAYER_COUNT,
};
