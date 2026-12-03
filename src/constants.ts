import {PLAYGROUND_CONFIG} from './gameConfig';

export const GAME_ID = 'chits-royal-parlor-5p';

export const STRICT_PLAYER_COUNT = 5;

export const ASSET_PATHS = {
  tabletop_background: '/src/assets/images/tabletop_background_1796295390477.jpg',
  role_raja: '/src/assets/images/role_raja_1796295390882.jpg',
  role_rani: '/src/assets/images/role_rani_1796295392056.jpg',
  role_mantri: '/src/assets/images/role_mantri_1796295393222.jpg',
  role_police: '/src/assets/images/role_police_1796295390787.jpg',
  role_donga: '/src/assets/images/role_donga_1796295394663.jpg',
  chit_folded: '/assets/images/chit_folded.svg',
  chit_unfolded: '/assets/images/chit_unfolded.svg',
  lc_coin_emblem: '/assets/images/lc_coin_emblem.svg',
} as const;

export const THEME = {
  fontDisplay: "'Cinzel', Georgia, serif",
  fontBody: "'Plus Jakarta Sans', system-ui, sans-serif",
  fontMono: "'JetBrains Mono', monospace",
  tableBg: '#121116',
  tableBgMid: '#1E1A26',
  parchment: '#F5EAD6',
  ink: '#23170B',
  gold: '#D9A441',
  goldLight: '#F3CF7A',
  rajaAccent: '#F3CF7A',
  raniAccent: '#C084FC',
  mantriAccent: '#34D399',
  policeAccent: '#4A8FE7',
  dongaAccent: '#E0485A',
} as const;

const DEFAULT_CONFIG: Record<string, number | string | boolean> = {
  width: 960,
  height: 560,
  stepMs: 1000 / 60,
  maxSubSteps: 4,
  minPlayers: STRICT_PLAYER_COUNT,
  maxPlayers: STRICT_PLAYER_COUNT,
  activePlayersCount: STRICT_PLAYER_COUNT,
  totalChitsCount: STRICT_PLAYER_COUNT,
  totalUniqueRoles: STRICT_PLAYER_COUNT,
  tournamentRounds: 3,
  policeCatchPoints: 5,
  dongaEscapePoints: 5,
  royalSafePoints: 3,
  glideSpeed: 3.4,
  unfoldSpeed: 3.2,
  shakeDurationSec: 0.32,
  shakeIntensityPx: 6,
  particleCountBurst: 24,
  defaultMusicVolume: 0.2,
  defaultSfxVolume: 0.45,
  backgroundMusicUrl: 'procedural://bgm_parlor_lounge',
  assetTabletopAspectRatio: 16 / 9,
  assetChitFoldedWidth: 122,
  assetChitFoldedHeight: 120,
  assetChitFoldedAspectRatio: 122 / 120,
  assetChitUnfoldedHeight: 280,
  assetChitUnfoldedAspectRatio: 0.78,
  assetRoleRajaAspectRatio: 1,
  assetRoleRaniAspectRatio: 1,
  assetRoleMantriAspectRatio: 1,
  assetRolePoliceAspectRatio: 1,
  assetRoleDongaAspectRatio: 1,
  ...PLAYGROUND_CONFIG.values,
};

export function getConfig<T = number | string | boolean>(key: string): T {
  if (
    key === 'minPlayers' ||
    key === 'maxPlayers' ||
    key === 'activePlayersCount' ||
    key === 'totalChitsCount' ||
    key === 'totalUniqueRoles'
  ) {
    return STRICT_PLAYER_COUNT as unknown as T;
  }
  return (DEFAULT_CONFIG[key] as unknown as T);
}
