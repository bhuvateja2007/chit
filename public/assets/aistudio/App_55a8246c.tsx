// tslint:disable
/* eslint-disable */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPulse, easeOutCubic, lerp} from './animation';
import {
  ChitsAction,
  ChitsTournamentGameState,
  createHostSecretDeck,
  createInitialChits,
  HostSecretDeck,
  reduceChitsAction,
  ROLE_INFO,
  RoleId,
} from './chitsEngine';
import {GAME_ID, getConfig, THEME} from './constants';
import {MultiplayerOverlays} from './MultiplayerOverlays';
import {SyncEventType} from './types';
import {useMultiplayerLobby} from './useMultiplayerLobby';
import {useTournament} from './useTournament';
import BackgroundMusic from './utils/BackgroundMusic';
import {
  createFixedStepper,
  drawAsset,
  gameAudio,
  prepareCanvas,
  useAssets,
} from './utils/helper';
import {useRpc} from './utils/usePlayground';

interface CustomWindow extends Window {
  canHandleBackKey?: boolean;
  __PLAYGROUND_DEBUG__?: (show: boolean) => void;
}

const ASSETS_MANIFEST: Record<string, string> = {
  tabletop_background: 'assets/images/tabletop_background.png',
  chit_folded: 'assets/images/chit_folded.png',
  chit_unfolded: 'assets/images/chit_unfolded.png',
  role_raja: 'assets/images/role_raja.png',
  role_rani: 'assets/images/role_rani.png',
  role_mantri: 'assets/images/role_mantri.png',
  role_police: 'assets/images/role_police.png',
  role_donga: 'assets/images/role_donga.png',
  lc_coin_emblem: 'assets/images/lc_coin_emblem.png',
};

interface TabletopSlot {
  index: number;
  x: number;
  y: number;
  tiltRad: number;
}

const TABLETOP_SLOTS: TabletopSlot[] = [
  {index: 0, x: 220, y: 182, tiltRad: -0.045},
  {index: 1, x: 480, y: 170, tiltRad: 0.015},
  {index: 2, x: 740, y: 182, tiltRad: 0.045},
  {index: 3, x: 340, y: 392, tiltRad: -0.03},
  {index: 4, x: 620, y: 392, tiltRad: 0.03},
];

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  isSmoke: boolean;
}

interface LocalSecretReveal {
  roundId: string;
  chitIndex: number;
  role: RoleId;
}

const CHITS_HOW_TO_PLAY_RULES = [
  'Five folded paper chits rest on the parlor table: Raja, Rani, Mantri, Police, and Donga.',
  'Take turns tapping a folded chit to glide it center-stage, unfold it privately, optionally fold it back (Spacebar), and Confirm.',
  'Once all players confirm, the Police is publicly revealed and receives strictly ONE locked guess to identify the Donga.',
  'Police Correct Catch: Police +5 LC, Raja/Rani/Mantri +3 LC each, Donga 0 LC.',
  'Police Wrong Guess: Police 0 LC, Donga +5 LC, and Raja/Rani/Mantri +3 LC each (including a wrongly accused royal).',
  'All LC Points are strictly non-staked demo game scores tracked across rounds.',
];

function createAmbientMotes(width: number, height: number): DustMote[] {
  return Array.from({length: 22}, (_, i) => ({
    x: ((i * 173) % width),
    y: ((i * 97) % height),
    vx: ((i % 5) - 2) * 3.5,
    vy: -4 - (i % 4) * 2.2,
    radius: 1.2 + (i % 3) * 0.7,
    alpha: 0.14 + (i % 4) * 0.06,
    phase: i * 0.7,
  }));
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stepperRef = useRef<ReturnType<typeof createFixedStepper>>();
  const uiPulseRef = useRef<number>(0);

  // Load Google Fonts (Cinzel + Plus Jakarta Sans) once
  useEffect(() => {
    const id = 'chits-google-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
    document.head.appendChild(link);
  }, []);

  // Preload all visual assets
  const {assets, isReady: areAssetsReady} = useAssets(ASSETS_MANIFEST);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;

  // Audio controls (placed strictly inside Game Menu)
  const [musicMuted, setMusicMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);

  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume') as number);
  }, []);

  // --- MULTIPLAYER LOBBY & SDK INTEGRATION ---
  const {
    sdk,
    isSdkReady,
    lobbyId,
    lobbyIdRef,
    isHost,
    isHostRef,
    myPlayerId,
    myPlayerIdRef,
    players,
    playersRef,
    networkStatus,
    getPlayerName,
    onGameEventRef,
  } = useMultiplayerLobby({
    onLobbyJoined: (_lobbyId, _players, _isHost) => {
      setAppScreen((prev) => (prev === 'BOOT' ? 'LOBBY' : prev));
    },
  });
  const [exitChat] = useRpc<Record<string, unknown>, void>('ExitChat');

  // --- UI Routing Screen State ---
  const [appScreen, setAppScreen] = useState<
    'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'
  >('BOOT');
  const [showDebugHud, setShowDebugHud] = useState(false);
  const [showInGameMenu, setShowInGameMenu] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showForfeitModal, setShowForfeitModal] = useState(false);
  const [showResultCard, setShowResultCard] = useState(true);

  const appScreenRef = useRef<'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'>('BOOT');
  useEffect(() => {
    appScreenRef.current = appScreen;
    console.log('[App] Flow Control: appScreen changed to ->', appScreen);
  }, [appScreen]);

  const showInGameMenuRef = useRef(showInGameMenu);
  showInGameMenuRef.current = showInGameMenu;
  const showHowToPlayRef = useRef(showHowToPlay);
  showHowToPlayRef.current = showHowToPlay;
  const showForfeitModalRef = useRef(showForfeitModal);
  showForfeitModalRef.current = showForfeitModal;

  if (!stepperRef.current) {
    stepperRef.current = createFixedStepper(
      getConfig('stepMs'),
      getConfig('maxSubSteps'),
    );
  }

  // Host-only secret deck (never exposed in public STATE_SYNC until RESULT)
  const hostSecretDeckRef = useRef<HostSecretDeck>(
    createHostSecretDeck('init', 2),
  );
  // Active reliable broadcast interval handles so we clean them up cleanly
  const broadcastTimersRef = useRef<number[]>([]);

  // Local private role reveal for the current client (Host OR Guest)
  const [localSecret, setLocalSecret] = useState<LocalSecretReveal | null>(null);
  const localSecretRef = useRef<LocalSecretReveal | null>(null);
  localSecretRef.current = localSecret;

  // Local privacy fold-back toggle during chit inspection
  const [isLocallyFolded, setIsLocallyFolded] = useState(false);
  const isLocallyFoldedRef = useRef(false);
  isLocallyFoldedRef.current = isLocallyFolded;

  // Local selected suspect index during Police deduction
  const [selectedSuspectIndex, setSelectedSuspectIndex] = useState<
    number | null
  >(null);
  const selectedSuspectIndexRef = useRef<number | null>(null);
  selectedSuspectIndexRef.current = selectedSuspectIndex;

  // Keyboard/pointer hover focus index for chits
  const [hoveredChitIndex, setHoveredChitIndex] = useState<number | null>(null);
  const hoveredChitIndexRef = useRef<number | null>(null);
  hoveredChitIndexRef.current = hoveredChitIndex;

  // Local custom guest display names cache (also synced in gameState.customNames)
  const [lobbyCustomNames, setLobbyCustomNames] = useState<
    Record<string, string>
  >({});

  // Visual animation state refs (60fps local simulation)
  const hoverAnimRef = useRef<number[]>([0, 0, 0, 0, 0]);
  const glideAnimRef = useRef<number>(0);
  const unfoldAnimRef = useRef<number>(0);
  const resultRevealAnimRef = useRef<number>(0);
  const shakeTimerRef = useRef<number>(0);
  const dustMotesRef = useRef<DustMote[]>(
    createAmbientMotes(getConfig('width'), getConfig('height')),
  );
  const burstParticlesRef = useRef<BurstParticle[]>([]);
  const spotlightPosRef = useRef<{x: number; y: number}>({x: 480, y: 290});

  const handleIncomingActionRef =
    useRef<(senderId: string, action: ChitsAction) => void>();

  const clearBroadcastTimers = useCallback(() => {
    broadcastTimersRef.current.forEach((id) => window.clearInterval(id));
    broadcastTimersRef.current = [];
  }, []);

  useEffect(() => clearBroadcastTimers, [clearBroadcastTimers]);

  const sendReliableEvent = useCallback(
    (eventPayload: Record<string, any>, repeats = 5, intervalMs = 120) => {
      if (!sdk || !lobbyIdRef.current) return;
      sdk.sendGameEvent(eventPayload);
      let count = 1;
      const timerId = window.setInterval(() => {
        if (count >= repeats) {
          window.clearInterval(timerId);
          return;
        }
        sdk.sendGameEvent(eventPayload);
        count++;
      }, intervalMs);
      broadcastTimersRef.current.push(timerId);
    },
    [sdk, lobbyIdRef],
  );

  const sendPrivateReveal = useCallback(
    (
      targetPlayerId: string,
      chitIndex: number,
      role: RoleId,
      roundId: string,
    ) => {
      if (targetPlayerId === myPlayerIdRef.current) {
        setLocalSecret({roundId, chitIndex, role});
        setIsLocallyFolded(false);
        return;
      }
      sendReliableEvent(
        {
          type: SyncEventType.PRIVATE_ROLE_REVEAL,
          gameId: GAME_ID,
          lobbyId: lobbyIdRef.current,
          payload: JSON.stringify({
            targetPlayerId,
            chitIndex,
            role,
            roundId,
          }),
        },
        5,
        130,
      );
    },
    [myPlayerIdRef, lobbyIdRef, sendReliableEvent],
  );

  // --- TOURNAMENT STATE & FLOW MACHINE ---
  const {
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
  } = useTournament<ChitsTournamentGameState>({
    gameId: GAME_ID,
    maxActivePlayers: (getConfig('activePlayersCount') as number) || 4,
    sdk,
    isHost,
    isHostRef,
    myPlayerId,
    myPlayerIdRef,
    players,
    playersRef,
    lobbyId,
    lobbyIdRef,
    appScreen,
    appScreenRef,
    setAppScreen,
    onGameEventRef,
    onCustomGameEvent: (event, payload, fallbackSenderId) => {
      const senderId = payload?.senderId || fallbackSenderId;

      if (event?.type === SyncEventType.DISPLAY_NAME_SYNC) {
        const pid = payload?.playerId || senderId;
        const cleanName = String(payload?.name || '').trim().slice(0, 18);
        if (pid && cleanName) {
          setLobbyCustomNames((prev) => ({...prev, [pid]: cleanName}));
          if (isHostRef.current && gameStateRef.current.status === 'PLAYING') {
            handleIncomingActionRef.current?.(pid, {
              type: 'SET_DISPLAY_NAME',
              payload: {name: cleanName},
            });
          }
        }
        return;
      }

      // Guest receives its own private role reveal
      if (event?.type === SyncEventType.PRIVATE_ROLE_REVEAL) {
        if (
          payload?.targetPlayerId &&
          payload.targetPlayerId === myPlayerIdRef.current &&
          payload.roundId === gameStateRef.current.roundId &&
          payload.role
        ) {
          setLocalSecret({
            roundId: payload.roundId,
            chitIndex: payload.chitIndex,
            role: payload.role as RoleId,
          });
        }
        return;
      }

      if (isHostRef.current) {
        if (event?.type === SyncEventType.INPUT_SYNC && senderId) {
          handleIncomingActionRef.current?.(senderId, payload.action);
          return;
        }
        if (event?.type === SyncEventType.REQUEST_MY_ROLE && senderId) {
          const currentGS = gameStateRef.current;
          if (payload?.roundId === currentGS.roundId) {
            const ownedChit = currentGS.chits.find(
              (c) => c.claimedByPlayerId === senderId,
            );
            if (ownedChit) {
              const role = hostSecretDeckRef.current.chitRoles[ownedChit.index];
              if (role) {
                sendPrivateReveal(
                  senderId,
                  ownedChit.index,
                  role,
                  currentGS.roundId,
                );
              }
            }
          }
        }
      }
    },
    initialCustomState: {
      activePlayerIndex: 0,
      turnNumber: 1,
      phase: 'CHIT_DRAW',
      roundId: 'init',
      chits: createInitialChits(getConfig('totalChitsCount') as number),
      pendingChitIndex: null,
      policePlayerId: null,
      policeChitIndex: null,
      policeGuessChitIndex: null,
      roundResult: null,
      lcTotals: {},
      scoredRoundIds: [],
      customNames: {},
    },
    onInitRound: (isFirstRound, currentGS) => {
      const roundId = `r${currentGS.round}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      hostSecretDeckRef.current = createHostSecretDeck(
        roundId,
        currentGS.activePlayerIds.length,
      );

      const lcTotals: Record<string, number> = isFirstRound
        ? {}
        : {...(currentGS.lcTotals || {})};
      currentGS.activePlayerIds.forEach((pid) => {
        if (typeof lcTotals[pid] !== 'number') {
          lcTotals[pid] = 0;
        }
      });

      return {
        activePlayerIndex: 0,
        turnNumber: 1,
        phase: 'CHIT_DRAW',
        roundId,
        chits: createInitialChits(getConfig('totalChitsCount') as number),
        pendingChitIndex: null,
        policePlayerId: null,
        policeChitIndex: null,
        policeGuessChitIndex: null,
        roundResult: null,
        lcTotals,
        scoredRoundIds: isFirstRound ? [] : currentGS.scoredRoundIds || [],
        customNames: {...(currentGS.customNames || {}), ...lobbyCustomNames},
      };
    },
    onResetMatch: () => ({
      activePlayerIndex: 0,
      turnNumber: 1,
      phase: 'CHIT_DRAW',
      pendingChitIndex: null,
      policePlayerId: null,
      policeChitIndex: null,
      policeGuessChitIndex: null,
      roundResult: null,
    }),
    onForfeit: (forfeiterId, remainingActive, currentGS) => {
      const currentActiveId =
        currentGS.activePlayerIds[currentGS.activePlayerIndex];
      const nextActiveIndex =
        currentActiveId === forfeiterId
          ? currentGS.activePlayerIndex % Math.max(1, remainingActive.length)
          : remainingActive.indexOf(currentActiveId);
      return {
        activePlayerIndex: Math.max(0, nextActiveIndex),
      };
    },
  });

  // Resolve player display name consistently across lobby, canvas, results & podium
  const resolvePlayerName = useCallback(
    (id: string | null | undefined): string => {
      if (!id) return 'Waiting...';
      const synced = gameState.customNames?.[id] || lobbyCustomNames[id];
      if (synced && synced.trim()) return synced;
      return getPlayerName(id);
    },
    [gameState.customNames, lobbyCustomNames, getPlayerName],
  );
  const resolvePlayerNameRef = useRef(resolvePlayerName);
  resolvePlayerNameRef.current = resolvePlayerName;

  const handleUpdateDisplayName = useCallback(
    (name: string) => {
      const clean = name.trim().slice(0, 18);
      if (!clean || !myPlayerIdRef.current) return;
      const myId = myPlayerIdRef.current;
      setLobbyCustomNames((prev) => ({...prev, [myId]: clean}));
      gameAudio.playCrispClick();
      if (sdk && lobbyIdRef.current) {
        sendReliableEvent(
          {
            type: SyncEventType.DISPLAY_NAME_SYNC,
            gameId: GAME_ID,
            lobbyId: lobbyIdRef.current,
            payload: JSON.stringify({
              senderId: myId,
              playerId: myId,
              name: clean,
            }),
          },
          3,
          150,
        );
      }
    },
    [sdk, lobbyIdRef, myPlayerIdRef, sendReliableEvent],
  );

  // ==========================================
  // 3. HOST AUTHORITATIVE REDUCER & ACTION DISPATCH
  // ==========================================
  const handleIncomingAction = useCallback(
    (senderId: string, action: ChitsAction) => {
      if (!isHostRef.current || !sdk || !lobbyIdRef.current) {
        console.warn('[App] handleIncomingAction guard check failed');
        return;
      }

      const currentGS = gameStateRef.current;
      console.log('[App] Handling incoming action:', action, 'from:', senderId);

      const outcome = reduceChitsAction(
        currentGS,
        senderId,
        action,
        hostSecretDeckRef.current,
        senderId === myPlayerIdRef.current,
      );

      if (outcome.shouldEndMatch) {
        hostEndMatch(outcome.shouldEndMatch.winnerId);
        return;
      }

      if (outcome.stateChanged) {
        const nextGS: ChitsTournamentGameState = {
          ...outcome.nextState,
          tick: currentGS.tick + 1,
        };
        console.log('[App] State changed, broadcasting STATE_SYNC:', nextGS);
        gameStateRef.current = nextGS;
        setGameState(nextGS);

        sendReliableEvent(
          {
            type: SyncEventType.STATE_SYNC,
            gameId: GAME_ID,
            lobbyId: lobbyIdRef.current,
            round: nextGS.round,
            tick: nextGS.tick,
            payload: JSON.stringify({...nextGS, _full: true}),
          },
          5,
          110,
        );

        if (outcome.privateReveal) {
          sendPrivateReveal(
            outcome.privateReveal.targetPlayerId,
            outcome.privateReveal.chitIndex,
            outcome.privateReveal.role,
            outcome.privateReveal.roundId,
          );
        }
      } else {
        console.warn(
          '[App] Action rejected or caused no state change:',
          action,
          'sender:',
          senderId,
        );
      }
    },
    [
      sdk,
      lobbyIdRef,
      isHostRef,
      myPlayerIdRef,
      gameStateRef,
      setGameState,
      hostEndMatch,
      sendReliableEvent,
      sendPrivateReveal,
    ],
  );
  handleIncomingActionRef.current = handleIncomingAction;

  const isMyTurn = (() => {
    if (gameState.status !== 'PLAYING' || !myPlayerId) return false;
    const activePlayerId =
      gameState.activePlayerIds[gameState.activePlayerIndex];
    return activePlayerId === myPlayerId;
  })();
  const isMyTurnRef = useRef(isMyTurn);
  isMyTurnRef.current = isMyTurn;

  const sendAction = useCallback(
    (action: ChitsAction, allowOutOfTurn = false) => {
      if (
        gameStateRef.current.status !== 'PLAYING' ||
        !sdk ||
        !lobbyIdRef.current ||
        !myPlayerIdRef.current
      ) {
        console.log(
          '[App] sendAction skipped: status not playing or sdk/lobby uninitialized',
        );
        return;
      }

      const currentGS = gameStateRef.current;
      const activePlayerId =
        currentGS.activePlayerIds[currentGS.activePlayerIndex];
      const turnAllowed =
        allowOutOfTurn || myPlayerIdRef.current === activePlayerId;

      if (!turnAllowed) {
        console.warn('[App] Cannot send action: It is not your turn.');
        gameAudio.playErrorBuzz();
        return;
      }

      if (isHostRef.current) {
        handleIncomingActionRef.current?.(myPlayerIdRef.current, action);
      } else {
        sdk.sendGameEvent({
          type: SyncEventType.INPUT_SYNC,
          gameId: GAME_ID,
          lobbyId: lobbyIdRef.current,
          round: currentGS.round,
          tick: currentGS.tick,
          payload: JSON.stringify({
            senderId: myPlayerIdRef.current,
            action,
          }),
        });
      }
    },
    [sdk, lobbyIdRef, myPlayerIdRef, isHostRef, gameStateRef],
  );

  // ==========================================
  // 4. DECLARATIVE REACTIVE EFFECTS (SOUNDS, JUICE, SELF-HEALING & SDK)
  // ==========================================

  // Reset local round UI state whenever roundId changes
  const prevRoundIdRef = useRef<string>(gameState.roundId);
  useEffect(() => {
    if (gameState.roundId !== prevRoundIdRef.current) {
      prevRoundIdRef.current = gameState.roundId;
      setLocalSecret(null);
      setIsLocallyFolded(false);
      setSelectedSuspectIndex(null);
      setHoveredChitIndex(null);
      setShowResultCard(true);
      glideAnimRef.current = 0;
      unfoldAnimRef.current = 0;
      resultRevealAnimRef.current = 0;
      burstParticlesRef.current = [];
    }
  }, [gameState.roundId]);

  // Self-healing role recovery for Guests if PRIVATE_ROLE_REVEAL dropped over WebRTC
  useEffect(() => {
    if (
      isHost ||
      gameState.status !== 'PLAYING' ||
      gameState.phase !== 'CHIT_DRAW' ||
      !myPlayerId ||
      !sdk ||
      !lobbyId
    ) {
      return;
    }
    const myClaimed = gameState.chits.find(
      (c) => c.claimedByPlayerId === myPlayerId,
    );
    if (!myClaimed || localSecret?.roundId === gameState.roundId) return;

    const requestRole = () => {
      sdk.sendGameEvent({
        type: SyncEventType.REQUEST_MY_ROLE,
        gameId: GAME_ID,
        lobbyId,
        payload: JSON.stringify({
          senderId: myPlayerId,
          roundId: gameState.roundId,
        }),
      });
    };
    requestRole();
    const timer = window.setInterval(requestRole, 500);
    return () => window.clearInterval(timer);
  }, [
    isHost,
    gameState.status,
    gameState.phase,
    gameState.chits,
    gameState.roundId,
    myPlayerId,
    localSecret,
    sdk,
    lobbyId,
  ]);

  // Declarative audio & VFX triggers on synchronized phase changes (runs on BOTH Host & Guests!)
  const prevPhaseRef = useRef(gameState.phase);
  const prevPendingRef = useRef(gameState.pendingChitIndex);
  const reportedTournamentOverRef = useRef<string | null>(null);

  useEffect(() => {
    if (gameState.status !== 'PLAYING') {
      prevPhaseRef.current = gameState.phase;
      prevPendingRef.current = gameState.pendingChitIndex;
      return;
    }

    // Chit picked -> glide & paper rustle
    if (
      gameState.pendingChitIndex !== null &&
      prevPendingRef.current === null
    ) {
      gameAudio.playCrispClick();
      gameAudio.playFootstepWood();
      glideAnimRef.current = 0;
      unfoldAnimRef.current = 0;
    } else if (
      gameState.pendingChitIndex === null &&
      prevPendingRef.current !== null &&
      gameState.phase === 'CHIT_DRAW'
    ) {
      gameAudio.playConfirmSelect();
    }
    prevPendingRef.current = gameState.pendingChitIndex;

    // Phase transition audio & impact VFX
    if (gameState.phase !== prevPhaseRef.current) {
      if (gameState.phase === 'DEDUCTION') {
        gameAudio.playLevelUpStinger();
        setSelectedSuspectIndex(null);
      } else if (gameState.phase === 'RESULT' && gameState.roundResult) {
        setShowResultCard(true);
        resultRevealAnimRef.current = 0;
        shakeTimerRef.current = getConfig('shakeDurationSec') as number;

        const policeCorrect = gameState.roundResult.policeCorrect;
        if (policeCorrect) {
          gameAudio.playVictoryFanfare();
          gameAudio.playCoinPickup();
        } else {
          gameAudio.playDefeatMotif();
          gameAudio.playErrorBuzz();
        }

        // Spawn verdict celebration / smoke flourish particles
        const count = getConfig('particleCountBurst') as number;
        const w = getConfig('width') as number;
        const h = getConfig('height') as number;
        const particles: BurstParticle[] = [];
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (i % 3) * 0.12;
          const speed = 90 + (i % 7) * 34;
          particles.push({
            x: w * 0.5,
            y: h * 0.48,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - (policeCorrect ? 40 : 10),
            size: policeCorrect ? 3.5 + (i % 4) : 6 + (i % 5) * 1.4,
            life: 0,
            maxLife: 0.9 + (i % 5) * 0.18,
            color: policeCorrect
              ? i % 2 === 0
                ? THEME.goldLight
                : THEME.gold
              : i % 2 === 0
                ? THEME.dongaAccent
                : '#7A202D',
            isSmoke: !policeCorrect,
          });
        }
        burstParticlesRef.current = particles;

        // Report local player's cumulative LC score to Playground SDK
        if (sdk && myPlayerId) {
          const myLc = gameState.lcTotals?.[myPlayerId] ?? 0;
          sdk.scoreUpdated({value: myLc, level: String(gameState.round)});
        }
      }
      prevPhaseRef.current = gameState.phase;
    }
  }, [
    gameState.status,
    gameState.phase,
    gameState.pendingChitIndex,
    gameState.roundResult,
    gameState.lcTotals,
    gameState.round,
    sdk,
    myPlayerId,
  ]);

  // Report final score & native gameOver trigger once when Tournament concludes
  useEffect(() => {
    if (
      appScreen === 'PODIUM' &&
      gameState.tournamentWinnerId &&
      sdk &&
      myPlayerId
    ) {
      const tournamentKey = `${gameState.round}_${gameState.tournamentWinnerId}`;
      if (reportedTournamentOverRef.current !== tournamentKey) {
        reportedTournamentOverRef.current = tournamentKey;
        const myLc = gameState.lcTotals?.[myPlayerId] ?? 0;
        sdk.scoreUpdated({value: myLc, level: String(gameState.round)});
        if (gameState.tournamentWinnerId === myPlayerId) {
          gameAudio.playVictoryFanfare();
        }
        sdk.gameOver();
      }
    } else if (appScreen === 'LOBBY') {
      reportedTournamentOverRef.current = null;
    }
  }, [
    appScreen,
    gameState.tournamentWinnerId,
    gameState.lcTotals,
    gameState.round,
    sdk,
    myPlayerId,
  ]);

  // ==========================================
  // 5. DIRECT POINTER & KEYBOARD INTERACTION
  // ==========================================
  const getSelectableChitIndices = useCallback((): number[] => {
    const gs = gameStateRef.current;
    if (gs.status !== 'PLAYING' || !isMyTurnRef.current) return [];
    if (gs.phase === 'CHIT_DRAW' && gs.pendingChitIndex === null) {
      return gs.chits
        .filter((c) => c.claimedByPlayerId === null)
        .map((c) => c.index);
    }
    if (gs.phase === 'DEDUCTION' && gs.policeGuessChitIndex === null) {
      return gs.chits
        .filter((c) => c.index !== gs.policeChitIndex)
        .map((c) => c.index);
    }
    return [];
  }, [gameStateRef]);

  const hitTestChitSlot = useCallback((logicalX: number, logicalY: number) => {
    const halfW = ((getConfig('assetChitFoldedWidth') as number) || 122) * 0.62;
    const halfH =
      ((getConfig('assetChitFoldedHeight') as number) || 120) * 0.68;
    for (const slot of TABLETOP_SLOTS) {
      if (
        Math.abs(logicalX - slot.x) <= halfW &&
        Math.abs(logicalY - slot.y) <= halfH
      ) {
        return slot.index;
      }
    }
    return null;
  }, []);

  const toLogicalCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return {x: -999, y: -999};
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return {x: -999, y: -999};
      const w = getConfig('width') as number;
      const h = getConfig('height') as number;
      return {
        x: ((clientX - rect.left) / rect.width) * w,
        y: ((clientY - rect.top) / rect.height) * h,
      };
    },
    [],
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (gameStateRef.current.status !== 'PLAYING') return;
      const {x, y} = toLogicalCanvasCoords(e.clientX, e.clientY);
      const hit = hitTestChitSlot(x, y);
      const selectable = getSelectableChitIndices();
      const nextHover = hit !== null && selectable.includes(hit) ? hit : null;
      if (nextHover !== hoveredChitIndexRef.current) {
        setHoveredChitIndex(nextHover);
        if (nextHover !== null) {
          gameAudio.playHoverMicroTone();
        }
      }
    },
    [
      gameStateRef,
      toLogicalCanvasCoords,
      hitTestChitSlot,
      getSelectableChitIndices,
    ],
  );

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const gs = gameStateRef.current;
      if (gs.status !== 'PLAYING' || !isMyTurnRef.current) return;
      const {x, y} = toLogicalCanvasCoords(e.clientX, e.clientY);

      // Allow tapping the center unfolded chit itself to toggle fold/peek for tactile feel
      if (gs.phase === 'CHIT_DRAW' && gs.pendingChitIndex !== null) {
        const w = getConfig('width') as number;
        const h = getConfig('height') as number;
        if (Math.abs(x - w * 0.5) < 210 && Math.abs(y - h * 0.47) < 165) {
          setIsLocallyFolded((prev) => !prev);
          gameAudio.playFootstepWood();
        }
        return;
      }

      const hit = hitTestChitSlot(x, y);
      if (hit === null) return;
      const selectable = getSelectableChitIndices();
      if (!selectable.includes(hit)) return;

      if (gs.phase === 'CHIT_DRAW') {
        sendAction({type: 'PICK_CHIT', payload: {chitIndex: hit}});
      } else if (gs.phase === 'DEDUCTION') {
        setSelectedSuspectIndex(hit);
        setHoveredChitIndex(hit);
        gameAudio.playCrispClick();
      }
    },
    [
      gameStateRef,
      toLogicalCanvasCoords,
      hitTestChitSlot,
      getSelectableChitIndices,
      sendAction,
    ],
  );

  // Global keyboard shortcuts (Arrow/Tab navigation, Enter confirm, Space refold, Escape menu, F2 debug)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'F2') {
        setShowDebugHud((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (appScreenRef.current === 'PLAYING') {
          if (showForfeitModalRef.current) {
            setShowForfeitModal(false);
          } else if (showHowToPlayRef.current) {
            setShowHowToPlay(false);
          } else {
            setShowInGameMenu((prev) => !prev);
          }
        } else {
          exitChat({}).catch(() => {});
        }
        return;
      }

      if (
        appScreenRef.current !== 'PLAYING' ||
        showInGameMenuRef.current ||
        showHowToPlayRef.current ||
        showForfeitModalRef.current
      ) {
        return;
      }

      const gs = gameStateRef.current;
      if (!isMyTurnRef.current) return;

      // Spacebar toggles fold-back privacy while peeking at secret chit
      if (
        (e.key === ' ' || e.code === 'Space') &&
        gs.phase === 'CHIT_DRAW' &&
        gs.pendingChitIndex !== null
      ) {
        e.preventDefault();
        setIsLocallyFolded((prev) => !prev);
        gameAudio.playFootstepWood();
        return;
      }

      // Arrow keys cycle selectable chits or suspect cards
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp'
      ) {
        const selectable = getSelectableChitIndices();
        if (selectable.length === 0) return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const currentFocus =
          gs.phase === 'DEDUCTION'
            ? selectedSuspectIndexRef.current
            : hoveredChitIndexRef.current;
        const curPos =
          currentFocus !== null ? selectable.indexOf(currentFocus) : -1;
        const nextIdx =
          curPos < 0
            ? selectable[0]
            : selectable[(curPos + dir + selectable.length) % selectable.length];
        setHoveredChitIndex(nextIdx);
        if (gs.phase === 'DEDUCTION') {
          setSelectedSuspectIndex(nextIdx);
        }
        gameAudio.playHoverMicroTone();
        return;
      }

      // Enter triggers primary context action
      if (e.key === 'Enter') {
        if (gs.phase === 'CHIT_DRAW') {
          if (gs.pendingChitIndex !== null) {
            e.preventDefault();
            sendAction({type: 'CONFIRM_CHIT', payload: {}});
          } else {
            const selectable = getSelectableChitIndices();
            const pick =
              hoveredChitIndexRef.current !== null &&
              selectable.includes(hoveredChitIndexRef.current)
                ? hoveredChitIndexRef.current
                : selectable[0];
            if (pick !== undefined) {
              e.preventDefault();
              sendAction({type: 'PICK_CHIT', payload: {chitIndex: pick}});
            }
          }
        } else if (
          gs.phase === 'DEDUCTION' &&
          selectedSuspectIndexRef.current !== null
        ) {
          e.preventDefault();
          sendAction({
            type: 'SUBMIT_GUESS',
            payload: {suspectChitIndex: selectedSuspectIndexRef.current},
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    (window as CustomWindow).__PLAYGROUND_DEBUG__ = (show: boolean) => {
      setShowDebugHud(show);
    };
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      delete (window as CustomWindow).__PLAYGROUND_DEBUG__;
    };
  }, [exitChat, gameStateRef, getSelectableChitIndices, sendAction]);

  // ==========================================
  // 6. CONTINUOUS 60FPS ANIMATION LOOP (updateRef & drawRef)
  // ==========================================
  const update = (dt: number) => {
    uiPulseRef.current = (uiPulseRef.current + dt * 0.75) % 1000;
    const w = getConfig('width') as number;
    const h = getConfig('height') as number;

    // Update ambient dust motes
    for (const m of dustMotesRef.current) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) {
        m.y = h + 10;
        m.x = (m.x + 137) % w;
      }
      if (m.x < -10) m.x = w + 10;
      if (m.x > w + 10) m.x = -10;
    }

    // Update verdict burst particles
    const alive: BurstParticle[] = [];
    for (const p of burstParticlesRef.current) {
      p.life += dt;
      if (p.life < p.maxLife) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += (p.isSmoke ? -18 : 110) * dt;
        p.vx *= 0.985;
        alive.push(p);
      }
    }
    burstParticlesRef.current = alive;

    if (shakeTimerRef.current > 0) {
      shakeTimerRef.current = Math.max(0, shakeTimerRef.current - dt);
    }

    const gs = gameStateRef.current;

    // Smooth hover lift per chit slot
    const hoverRate = 1 - Math.exp(-12 * dt);
    for (let i = 0; i < TABLETOP_SLOTS.length; i++) {
      const isFocused =
        hoveredChitIndexRef.current === i ||
        (gs.phase === 'DEDUCTION' && selectedSuspectIndexRef.current === i);
      hoverAnimRef.current[i] = lerp(
        hoverAnimRef.current[i],
        isFocused ? 1 : 0,
        hoverRate,
      );
    }

    // Center-stage chit glide & 2D fold/unfold interpolation
    const isInspectingOwnChit =
      gs.status === 'PLAYING' &&
      gs.phase === 'CHIT_DRAW' &&
      gs.pendingChitIndex !== null &&
      isMyTurnRef.current;

    const glideSpeed = getConfig('glideSpeed') as number;
    const unfoldSpeed = getConfig('unfoldSpeed') as number;

    if (isInspectingOwnChit) {
      glideAnimRef.current = Math.min(1, glideAnimRef.current + dt * glideSpeed);
      if (glideAnimRef.current >= 0.65) {
        const targetUnfold = isLocallyFoldedRef.current ? 0 : 1;
        if (unfoldAnimRef.current < targetUnfold) {
          unfoldAnimRef.current = Math.min(
            targetUnfold,
            unfoldAnimRef.current + dt * unfoldSpeed,
          );
        } else if (unfoldAnimRef.current > targetUnfold) {
          unfoldAnimRef.current = Math.max(
            targetUnfold,
            unfoldAnimRef.current - dt * (unfoldSpeed * 1.15),
          );
        }
      }
    } else {
      glideAnimRef.current = Math.max(0, glideAnimRef.current - dt * glideSpeed);
      unfoldAnimRef.current = Math.max(
        0,
        unfoldAnimRef.current - dt * unfoldSpeed,
      );
    }

    // Deduction spotlight target tracking
    if (gs.phase === 'DEDUCTION') {
      const targetSlotIdx =
        selectedSuspectIndexRef.current ?? hoveredChitIndexRef.current;
      let tx = w * 0.5 + Math.cos(uiPulseRef.current * 1.1) * 160;
      let ty = h * 0.48 + Math.sin(uiPulseRef.current * 0.8) * 75;
      if (targetSlotIdx !== null && TABLETOP_SLOTS[targetSlotIdx]) {
        tx = TABLETOP_SLOTS[targetSlotIdx].x;
        ty = TABLETOP_SLOTS[targetSlotIdx].y;
      }
      const spotLerp = 1 - Math.exp(-8 * dt);
      spotlightPosRef.current.x = lerp(spotlightPosRef.current.x, tx, spotLerp);
      spotlightPosRef.current.y = lerp(spotlightPosRef.current.y, ty, spotLerp);
    }

    // Synchronized public result reveal animation
    if (gs.phase === 'RESULT') {
      resultRevealAnimRef.current = Math.min(
        1,
        resultRevealAnimRef.current + dt * 2.4,
      );
    }
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    const w = getConfig('width') as number;
    const h = getConfig('height') as number;
    prepareCanvas(ctx, w, h);

    ctx.clearRect(0, 0, w, h);

    // Subtle verdict impact screen shake
    ctx.save();
    if (shakeTimerRef.current > 0) {
      const dur = Math.max(0.01, getConfig('shakeDurationSec') as number);
      const mag =
        (shakeTimerRef.current / dur) * (getConfig('shakeIntensityPx') as number);
      const ox = (Math.random() * 2 - 1) * mag;
      const oy = (Math.random() * 2 - 1) * mag;
      ctx.translate(ox, oy);
    }

    const loaded = assetsRef.current;

    // 1. Background: Aspect-ratio-preserving cover draw of Charcoal Velvet Tabletop
    const bgAspect = getConfig('assetTabletopAspectRatio') as number;
    const canvasAspect = w / h;
    let bgW = w;
    let bgH = h;
    if (canvasAspect > bgAspect) {
      bgW = w;
      bgH = w / bgAspect;
    } else {
      bgH = h;
      bgW = h * bgAspect;
    }
    const bgX = (w - bgW) * 0.5;
    const bgY = (h - bgH) * 0.5;

    drawAsset(ctx, loaded['tabletop_background'], bgX, bgY, bgW, bgH, (fCtx) => {
      const grad = fCtx.createRadialGradient(
        w * 0.5,
        h * 0.45,
        40,
        w * 0.5,
        h * 0.5,
        w * 0.65,
      );
      grad.addColorStop(0, THEME.tableBgMid);
      grad.addColorStop(1, THEME.tableBg);
      fCtx.fillStyle = grad;
      fCtx.fillRect(0, 0, w, h);
    });

    // Warm candlelight radial breathing vignette
    const pulse = createPulse(uiPulseRef.current * 0.35);
    const candleGrad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.48,
      20,
      w * 0.5,
      h * 0.48,
      w * 0.54,
    );
    candleGrad.addColorStop(0, `rgba(217, 164, 65, ${0.09 + 0.04 * pulse})`);
    candleGrad.addColorStop(0.55, 'rgba(18, 17, 22, 0.05)');
    candleGrad.addColorStop(1, 'rgba(10, 9, 13, 0.55)');
    ctx.fillStyle = candleGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle gilded inner parlor mat frame
    ctx.save();
    ctx.strokeStyle = 'rgba(217, 164, 65, 0.24)';
    ctx.lineWidth = 1.5;
    drawRoundedRectPath(ctx, 20, 18, w - 40, h - 36, 18);
    ctx.stroke();
    ctx.restore();

    // Ambient warm golden dust motes
    for (const m of dustMotesRef.current) {
      const twinkle = 0.55 + 0.45 * Math.sin(uiPulseRef.current * 2 + m.phase);
      ctx.beginPath();
      ctx.arc(m.x, m.y, Math.max(0, m.radius), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(243, 207, 122, ${m.alpha * twinkle})`;
      ctx.fill();
    }

    const gs = gameStateRef.current;
    if (gs.status !== 'PLAYING') {
      ctx.restore();
      return;
    }

    // 2. Deduction Spotlight Beam from Police to Hovered/Selected Suspect
    if (
      gs.phase === 'DEDUCTION' &&
      gs.policeChitIndex !== null &&
      TABLETOP_SLOTS[gs.policeChitIndex]
    ) {
      const pSlot = TABLETOP_SLOTS[gs.policeChitIndex];
      const spot = spotlightPosRef.current;
      const beamGrad = ctx.createLinearGradient(
        pSlot.x,
        pSlot.y,
        spot.x,
        spot.y,
      );
      beamGrad.addColorStop(0, 'rgba(74, 143, 231, 0.28)');
      beamGrad.addColorStop(0.6, 'rgba(243, 207, 122, 0.14)');
      beamGrad.addColorStop(1, 'rgba(243, 207, 122, 0.02)');
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pSlot.x, pSlot.y);
      const angle = Math.atan2(spot.y - pSlot.y, spot.x - pSlot.x);
      const spread = 0.24;
      const dist = Math.max(120, Math.hypot(spot.x - pSlot.x, spot.y - pSlot.y) + 60);
      ctx.lineTo(
        pSlot.x + Math.cos(angle - spread) * dist,
        pSlot.y + Math.sin(angle - spread) * dist,
      );
      ctx.lineTo(
        pSlot.x + Math.cos(angle + spread) * dist,
        pSlot.y + Math.sin(angle + spread) * dist,
      );
      ctx.closePath();
      ctx.fillStyle = beamGrad;
      ctx.fill();

      // Soft warm spotlight pool on target
      const poolGrad = ctx.createRadialGradient(
        spot.x,
        spot.y,
        8,
        spot.x,
        spot.y,
        92,
      );
      poolGrad.addColorStop(0, 'rgba(243, 207, 122, 0.22)');
      poolGrad.addColorStop(1, 'rgba(243, 207, 122, 0)');
      ctx.fillStyle = poolGrad;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 92, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Render the 5 Tabletop Chits
    const foldedH = getConfig('assetChitFoldedHeight') as number;
    const foldedW = foldedH * (getConfig('assetChitFoldedAspectRatio') as number);
    const activePlayerId = gs.activePlayerIds[gs.activePlayerIndex];

    const isCenterStageOwnChit =
      gs.phase === 'CHIT_DRAW' &&
      gs.pendingChitIndex !== null &&
      isMyTurnRef.current;

    for (let i = 0; i < gs.chits.length && i < TABLETOP_SLOTS.length; i++) {
      const chit = gs.chits[i];
      const slot = TABLETOP_SLOTS[i];

      // Skip drawing the center-stage chit at its table slot while local player inspects it
      if (isCenterStageOwnChit && gs.pendingChitIndex === i && glideAnimRef.current > 0.05) {
        continue;
      }

      const hoverT = hoverAnimRef.current[i] || 0;
      const liftY = hoverT * 10;
      const scale = 1 + hoverT * 0.075;
      const isPoliceSlot =
        (gs.phase === 'DEDUCTION' || gs.phase === 'RESULT') &&
        chit.revealedRole === 'POLICE';
      const isSelectedSuspect =
        gs.phase === 'DEDUCTION' && selectedSuspectIndexRef.current === i;
      const isAccusedInResult =
        gs.phase === 'RESULT' && gs.roundResult?.suspectedChitIndex === i;
      const isActualDongaInResult =
        gs.phase === 'RESULT' && gs.roundResult?.dongaChitIndex === i;

      ctx.save();
      ctx.translate(slot.x, slot.y - liftY);
      ctx.rotate(slot.tiltRad * (1 - hoverT * 0.7));
      ctx.scale(scale, scale);

      // Soft physical drop shadow on velvet
      ctx.save();
      ctx.shadowColor = isSelectedSuspect
        ? 'rgba(224, 72, 90, 0.75)'
        : isPoliceSlot
          ? 'rgba(74, 143, 231, 0.7)'
          : hoverT > 0.05
            ? 'rgba(243, 207, 122, 0.65)'
            : 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 16 + hoverT * 16;
      ctx.shadowOffsetY = 8 + liftY * 0.6;

      if (chit.revealedRole) {
        // Revealed chit (Police during DEDUCTION, or all 5 during RESULT)
        const roleMeta = ROLE_INFO[chit.revealedRole];
        const revealScale =
          gs.phase === 'RESULT' ? easeOutCubic(resultRevealAnimRef.current) : 1;
        const cardH = 128;
        const cardW = cardH * (getConfig('assetChitUnfoldedAspectRatio') as number);

        ctx.save();
        ctx.scale(Math.max(0.15, revealScale), 1);
        drawAsset(
          ctx,
          loaded['chit_unfolded'],
          -cardW * 0.5,
          -cardH * 0.5,
          cardW,
          cardH,
          (fCtx) => {
            fCtx.fillStyle = THEME.parchment;
            drawRoundedRectPath(fCtx, -cardW * 0.5, -cardH * 0.5, cardW, cardH, 10);
            fCtx.fill();
            fCtx.strokeStyle = roleMeta.accent;
            fCtx.lineWidth = 3;
            fCtx.stroke();
          },
        );

        // Role medallion inside revealed tabletop chit (strictly aspect-ratio preserved)
        const medH = 68;
        const medAspect = getConfig(
          chit.revealedRole === 'RAJA'
            ? 'assetRoleRajaAspectRatio'
            : chit.revealedRole === 'RANI'
              ? 'assetRoleRaniAspectRatio'
              : chit.revealedRole === 'MANTRI'
                ? 'assetRoleMantriAspectRatio'
                : chit.revealedRole === 'POLICE'
                  ? 'assetRolePoliceAspectRatio'
                  : 'assetRoleDongaAspectRatio',
        ) as number;
        const medW = medH * medAspect;

        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 3;
        drawAsset(
          ctx,
          loaded[roleMeta.assetKey],
          -medW * 0.5,
          -medH * 0.5 - 12,
          medW,
          medH,
          (fCtx) => {
            fCtx.beginPath();
            fCtx.arc(0, -12, Math.max(0, medH * 0.45), 0, Math.PI * 2);
            fCtx.fillStyle = roleMeta.surface;
            fCtx.fill();
            fCtx.strokeStyle = roleMeta.accent;
            fCtx.lineWidth = 3;
            fCtx.stroke();
          },
        );

        // Role title banner inside parchment
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.font = `900 14px ${THEME.fontDisplay}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = THEME.ink;
        ctx.fillText(roleMeta.title, 0, 38);

        // Highlight border for Police Pick / Actual Donga during RESULT
        if (isActualDongaInResult || isAccusedInResult) {
          ctx.strokeStyle = isActualDongaInResult
            ? THEME.dongaAccent
            : THEME.goldLight;
          ctx.lineWidth = 3.5;
          drawRoundedRectPath(
            ctx,
            -cardW * 0.5 - 3,
            -cardH * 0.5 - 3,
            cardW + 6,
            cardH + 6,
            12,
          );
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Folded secret paper chit
        const isPendingOther =
          gs.phase === 'CHIT_DRAW' && gs.pendingChitIndex === i;
        drawAsset(
          ctx,
          loaded['chit_folded'],
          -foldedW * 0.5,
          -foldedH * 0.5,
          foldedW,
          foldedH,
          (fCtx) => {
            fCtx.fillStyle = THEME.parchment;
            drawRoundedRectPath(
              fCtx,
              -foldedW * 0.5,
              -foldedH * 0.5,
              foldedW,
              foldedH,
              10,
            );
            fCtx.fill();
            fCtx.strokeStyle = THEME.gold;
            fCtx.lineWidth = 2.5;
            fCtx.stroke();
          },
        );

        // Warm gold hover / selected suspect ring
        if (hoverT > 0.04 || isSelectedSuspect || isPendingOther) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.strokeStyle = isSelectedSuspect
            ? THEME.dongaAccent
            : isPendingOther
              ? THEME.policeAccent
              : `rgba(243, 207, 122, ${0.45 + 0.55 * hoverT})`;
          ctx.lineWidth = isSelectedSuspect ? 3.5 : 2.5;
          drawRoundedRectPath(
            ctx,
            -foldedW * 0.5 - 5,
            -foldedH * 0.5 - 5,
            foldedW + 10,
            foldedH + 10,
            14,
          );
          ctx.stroke();
        }

        // Subtle wax seal badge if confirmed
        if (chit.confirmed) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.beginPath();
          ctx.arc(foldedW * 0.34, -foldedH * 0.34, 13, 0, Math.PI * 2);
          ctx.fillStyle = THEME.gold;
          ctx.fill();
          ctx.strokeStyle = '#3B280D';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#1C1308';
          ctx.font = `800 12px ${THEME.fontBody}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✓', foldedW * 0.34, -foldedH * 0.33);
        }
      }
      ctx.restore(); // end shadow

      // Tabletop Nameplate Plaque directly below each chit
      const ownerLabel = chit.claimedByPlayerId
        ? resolvePlayerNameRef.current(chit.claimedByPlayerId)
        : gs.phase === 'CHIT_DRAW'
          ? `Chit #${i + 1}`
          : `Sealed Chit #${i + 1}`;
      const statusSub =
        gs.phase === 'RESULT' && gs.roundResult
          ? `+${gs.roundResult.chitPointsAwarded[i] ?? 0} LC`
          : gs.phase === 'DEDUCTION'
            ? isPoliceSlot
              ? 'POLICE'
              : isSelectedSuspect
                ? 'SUSPECTED'
                : 'SUSPECT'
            : chit.claimedByPlayerId
              ? chit.confirmed
                ? 'READY'
                : 'PEEKING...'
              : 'TAP TO PICK';

      const pillW = 148;
      const pillH = 38;
      const pillY = 74;

      ctx.save();
      drawRoundedRectPath(ctx, -pillW * 0.5, pillY, pillW, pillH, 10);
      ctx.fillStyle = isSelectedSuspect
        ? 'rgba(92, 20, 34, 0.94)'
        : isPoliceSlot
          ? 'rgba(22, 44, 78, 0.94)'
          : chit.claimedByPlayerId === activePlayerId && gs.phase === 'CHIT_DRAW'
            ? 'rgba(58, 41, 18, 0.95)'
            : 'rgba(18, 17, 22, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isSelectedSuspect
        ? THEME.dongaAccent
        : isPoliceSlot
          ? THEME.policeAccent
          : chit.claimedByPlayerId
            ? 'rgba(217, 164, 65, 0.6)'
            : 'rgba(245, 234, 214, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = THEME.parchment;
      ctx.font = `700 12px ${THEME.fontBody}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const truncated =
        ownerLabel.length > 15 ? `${ownerLabel.slice(0, 14)}…` : ownerLabel;
      ctx.fillText(truncated, 0, pillY + 13);

      ctx.fillStyle =
        gs.phase === 'RESULT'
          ? (gs.roundResult?.chitPointsAwarded[i] ?? 0) > 0
            ? THEME.goldLight
            : '#A69888'
          : isSelectedSuspect
            ? '#FF8C9A'
            : isPoliceSlot
              ? '#8CC4FF'
              : THEME.gold;
      ctx.font = `800 10px ${THEME.fontBody}`;
      ctx.fillText(statusSub, 0, pillY + 28);
      ctx.restore();

      ctx.restore();
    }

    // 4. Center-Stage Private Chit Glide & Multi-Stage 2D Unfold (Active Player ONLY)
    if (
      isCenterStageOwnChit &&
      gs.pendingChitIndex !== null &&
      TABLETOP_SLOTS[gs.pendingChitIndex]
    ) {
      const originSlot = TABLETOP_SLOTS[gs.pendingChitIndex];
      const glideT = easeOutCubic(glideAnimRef.current);
      const unfoldT = unfoldAnimRef.current;

      // Dim surrounding table for tactile private focus
      ctx.fillStyle = `rgba(9, 8, 12, ${0.68 * glideT})`;
      ctx.fillRect(0, 0, w, h);

      const cx = lerp(originSlot.x, w * 0.5, glideT);
      const cy = lerp(originSlot.y, h * 0.45, glideT);

      const unfoldedH = getConfig('assetChitUnfoldedHeight') as number;
      const unfoldedW =
        unfoldedH * (getConfig('assetChitUnfoldedAspectRatio') as number);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(originSlot.tiltRad * (1 - glideT));

      // Soft warm dramatic shadow behind the floating chit
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 14;

      if (unfoldT < 0.42) {
        // Stage 1: Folded paper expanding & opening along first crease
        const stageProgress = unfoldT / 0.42;
        const scaleX = lerp(1.0 + 0.55 * glideT, 2.35, stageProgress);
        const scaleY = lerp(1.0 + 0.55 * glideT, 1.45, stageProgress);
        const drawW = foldedW * scaleX;
        const drawH = foldedH * scaleY;

        drawAsset(
          ctx,
          loaded['chit_folded'],
          -drawW * 0.5,
          -drawH * 0.5,
          drawW,
          drawH,
          (fCtx) => {
            fCtx.fillStyle = THEME.parchment;
            drawRoundedRectPath(
              fCtx,
              -drawW * 0.5,
              -drawH * 0.5,
              drawW,
              drawH,
              12,
            );
            fCtx.fill();
            fCtx.strokeStyle = THEME.gold;
            fCtx.lineWidth = 3;
            fCtx.stroke();
          },
        );

        // Privacy folded label when player refolds their chit
        if (isLocallyFoldedRef.current && unfoldT < 0.1) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = 'rgba(24, 18, 12, 0.85)';
          drawRoundedRectPath(ctx, -92, drawH * 0.5 + 14, 184, 30, 15);
          ctx.fill();
          ctx.strokeStyle = THEME.gold;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = THEME.goldLight;
          ctx.font = `700 11px ${THEME.fontBody}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('FOLDED FOR PRIVACY', 0, drawH * 0.5 + 29);
        }
      } else {
        // Stage 2: Full Unfolded Parchment Sheet opening vertically with 2D crease sweep
        const stageProgress = easeOutCubic((unfoldT - 0.42) / 0.58);
        const curW = lerp(unfoldedW * 0.82, unfoldedW, stageProgress);
        const curH = lerp(unfoldedH * 0.42, unfoldedH, stageProgress);

        drawAsset(
          ctx,
          loaded['chit_unfolded'],
          -curW * 0.5,
          -curH * 0.5,
          curW,
          curH,
          (fCtx) => {
            fCtx.fillStyle = THEME.parchment;
            drawRoundedRectPath(
              fCtx,
              -curW * 0.5,
              -curH * 0.5,
              curW,
              curH,
              14,
            );
            fCtx.fill();
            fCtx.strokeStyle = THEME.gold;
            fCtx.lineWidth = 3;
            fCtx.stroke();
          },
        );

        // Crisp paper fold crease shadow sweep as it flattens
        if (stageProgress < 0.98) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          const creaseAlpha = (1 - stageProgress) * 0.25;
          const creaseGrad = ctx.createLinearGradient(0, -curH * 0.5, 0, curH * 0.5);
          creaseGrad.addColorStop(0, `rgba(60, 42, 22, ${creaseAlpha})`);
          creaseGrad.addColorStop(0.5, 'rgba(60, 42, 22, 0)');
          creaseGrad.addColorStop(1, `rgba(60, 42, 22, ${creaseAlpha})`);
          ctx.fillStyle = creaseGrad;
          ctx.fillRect(-curW * 0.46, -curH * 0.46, curW * 0.92, curH * 0.92);
        }

        // Stage 3: Secret Role Medallion & Typography inside the Unfolded Chit
        const secret = localSecretRef.current;
        const roleAlpha = Math.max(0, (stageProgress - 0.35) / 0.65);

        if (secret && secret.roundId === gs.roundId && roleAlpha > 0.01) {
          const roleMeta = ROLE_INFO[secret.role];
          ctx.save();
          ctx.globalAlpha = roleAlpha;
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 4;
          ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';

          // Secret Role Medallion (strict aspect ratio from constants.ts)
          const medH = 124;
          const medAspect = getConfig(
            secret.role === 'RAJA'
              ? 'assetRoleRajaAspectRatio'
              : secret.role === 'RANI'
                ? 'assetRoleRaniAspectRatio'
                : secret.role === 'MANTRI'
                  ? 'assetRoleMantriAspectRatio'
                  : secret.role === 'POLICE'
                    ? 'assetRolePoliceAspectRatio'
                    : 'assetRoleDongaAspectRatio',
          ) as number;
          const medW = medH * medAspect;
          const popScale = lerp(0.82, 1, roleAlpha);

          ctx.save();
          ctx.scale(popScale, popScale);
          drawAsset(
            ctx,
            loaded[roleMeta.assetKey],
            -medW * 0.5,
            -medH * 0.5 - 42,
            medW,
            medH,
            (fCtx) => {
              fCtx.beginPath();
              fCtx.arc(0, -42, Math.max(0, medH * 0.45), 0, Math.PI * 2);
              fCtx.fillStyle = roleMeta.surface;
              fCtx.fill();
              fCtx.strokeStyle = roleMeta.accent;
              fCtx.lineWidth = 4;
              fCtx.stroke();
            },
          );
          ctx.restore();

          // Role Title & Subtitle
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = THEME.ink;
          ctx.font = `900 30px ${THEME.fontDisplay}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(roleMeta.title, 0, 48);

          // Role badge ribbon
          ctx.fillStyle = roleMeta.surface;
          drawRoundedRectPath(ctx, -74, 70, 148, 22, 11);
          ctx.fill();
          ctx.strokeStyle = roleMeta.accent;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = THEME.parchment;
          ctx.font = `800 10px ${THEME.fontBody}`;
          ctx.fillText(roleMeta.subtitle.toUpperCase(), 0, 81);

          // Concise private objective line
          ctx.fillStyle = '#4B3A29';
          ctx.font = `600 12px ${THEME.fontBody}`;
          ctx.fillText(roleMeta.description, 0, 112);

          ctx.restore();
        } else if (roleAlpha > 0.2) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = '#5B4935';
          ctx.font = `700 14px ${THEME.fontBody}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Unfolding secret seal...', 0, 0);
        }
      }

      ctx.restore();
    }

    // 5. Render Verdict Particles (Gold Sparkles / Crimson Smoke)
    for (const p of burstParticlesRef.current) {
      const progress = p.life / p.maxLife;
      const alpha = Math.max(0, 1 - progress);
      ctx.save();
      ctx.globalAlpha = p.isSmoke ? alpha * 0.45 : alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      const rad = Math.max(0, p.size * (p.isSmoke ? 1 + progress * 1.4 : 1 - progress * 0.5));
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6. Top-of-canvas contextual parlor prompt banner (compact, non-blocking)
    if (!isCenterStageOwnChit && gs.phase !== 'RESULT') {
      const activeName = resolvePlayerNameRef.current(activePlayerId);
      let promptText = '';
      if (gs.phase === 'CHIT_DRAW') {
        promptText = isMyTurnRef.current
          ? 'YOUR TURN — Tap a folded paper chit to unfold your secret role'
          : `Waiting for ${activeName} to pick & confirm a folded chit...`;
      } else if (gs.phase === 'DEDUCTION') {
        const policeName = resolvePlayerNameRef.current(gs.policePlayerId);
        promptText = isMyTurnRef.current
          ? 'YOU ARE THE POLICE — Tap one suspect chit to lock in your single guess'
          : `${policeName} is the Police! Investigating who holds the Donga...`;
      }

      if (promptText) {
        ctx.save();
        const bannerW = Math.min(w - 80, 620);
        const bannerH = 34;
        const bx = (w - bannerW) * 0.5;
        const by = 28;
        drawRoundedRectPath(ctx, bx, by, bannerW, bannerH, 17);
        ctx.fillStyle = isMyTurnRef.current
          ? 'rgba(48, 34, 14, 0.92)'
          : 'rgba(18, 17, 22, 0.86)';
        ctx.fill();
        ctx.strokeStyle = isMyTurnRef.current
          ? THEME.gold
          : 'rgba(217, 164, 65, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = isMyTurnRef.current ? THEME.goldLight : THEME.parchment;
        ctx.font = `700 13px ${THEME.fontBody}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(promptText, w * 0.5, by + bannerH * 0.5);
        ctx.restore();
      }
    }

    ctx.restore(); // end shake transform
  };

  const updateRef = useRef(update);
  const drawRef = useRef(draw);
  updateRef.current = update;
  drawRef.current = draw;

  useEffect(() => {
    console.log('[Playground] Running Chits Turn-Based Multiplayer Game (App.tsx)');
    let raf = 0;
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      try {
        stepperRef.current?.(time, (dt) => {
          try {
            updateRef.current(dt);
          } catch (updateErr) {
            console.error('[App] Exception in update step:', updateErr);
          }
        });
      } catch (stepperErr) {
        console.error('[App] Stepper exception:', stepperErr);
      }

      try {
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) drawRef.current(ctx);
        }
      } catch (drawErr) {
        console.error('[App] Canvas render exception caught:', drawErr);
      }
    };

    raf = requestAnimationFrame(loop);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const isMusicPlaying = appScreen === 'PLAYING' || appScreen === 'LOBBY';

  const isInspectingOwnChit =
    appScreen === 'PLAYING' &&
    gameState.status === 'PLAYING' &&
    gameState.phase === 'CHIT_DRAW' &&
    gameState.pendingChitIndex !== null &&
    isMyTurn;

  const canPoliceLockGuess =
    appScreen === 'PLAYING' &&
    gameState.status === 'PLAYING' &&
    gameState.phase === 'DEDUCTION' &&
    isMyTurn &&
    selectedSuspectIndex !== null &&
    selectedSuspectIndex !== gameState.policeChitIndex;

  const selectedSuspectLabel = useMemo(() => {
    if (selectedSuspectIndex === null) return '';
    const chit = gameState.chits[selectedSuspectIndex];
    if (!chit) return '';
    return chit.claimedByPlayerId
      ? resolvePlayerName(chit.claimedByPlayerId)
      : `Sealed Chit #${selectedSuspectIndex + 1}`;
  }, [selectedSuspectIndex, gameState.chits, resolvePlayerName]);

  const phaseLabel =
    gameState.phase === 'CHIT_DRAW'
      ? 'Chit Draw'
      : gameState.phase === 'DEDUCTION'
        ? 'Police Guess'
        : 'Public Reveal';

  return (
    <div
      style={{fontFamily: THEME.fontBody}}
      className="fixed inset-0 overflow-hidden touch-none flex flex-col items-center justify-center bg-[#121116] text-[#F5EAD6] select-none">
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl') as string}
        isPlaying={isMusicPlaying}
        isMuted={musicMuted}
        volume={getConfig('defaultMusicVolume') as number}
      />

      {/* Loading State while assets preload */}
      {!areAssetsReady && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-[#121116] gap-3">
          <div
            style={{fontFamily: THEME.fontDisplay}}
            className="text-2xl font-black tracking-[0.2em] text-[#F3CF7A] animate-pulse">
            CHITS
          </div>
          <p className="text-xs uppercase tracking-widest text-[#F5EAD6]/70">
            Setting the parlor table...
          </p>
        </div>
      )}

      {/* Top safe-zone below MultiplayerOverlays (top-2 + 48px bar = 56px -> pt-14) */}
      <div
        className={`flex-1 w-full min-h-0 relative flex flex-col items-center justify-center ${
          appScreen === 'PLAYING' ? 'pt-14' : ''
        }`}>
        {/* Compact Responsive Match HUD Bar (fits 360px portrait & short landscape cleanly) */}
        {appScreen === 'PLAYING' && (
          <header className="w-full max-w-full overflow-x-hidden shrink-0 px-2 sm:px-4 py-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-[#16141C]/90 border-b border-[#D9A441]/25">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="px-2 py-0.5 rounded-full bg-[#2A2011] border border-[#D9A441]/50 text-[#F3CF7A] text-[10px] sm:text-xs font-bold tracking-wider uppercase whitespace-nowrap">
                Round {gameState.round}/{gameState.maxRounds}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#231F2C] border border-[#F5EAD6]/20 text-[#F5EAD6] text-[10px] sm:text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                {phaseLabel}
              </span>
            </div>

            {/* Active Players & Live LC Points Strip */}
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {gameState.activePlayerIds.map((pid, idx) => {
                const isTurn = idx === gameState.activePlayerIndex && gameState.phase !== 'RESULT';
                const lc = gameState.lcTotals?.[pid] ?? 0;
                const isMe = pid === myPlayerId;
                return (
                  <div
                    key={pid}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] sm:text-xs whitespace-nowrap transition-colors ${
                      isTurn
                        ? 'bg-[#3A2912] border-[#F3CF7A] text-[#F3CF7A] font-extrabold'
                        : 'bg-[#1D1A24] border-[#D9A441]/25 text-[#F5EAD6]/85 font-semibold'
                    }`}>
                    <span className="max-w-[68px] sm:max-w-[96px] truncate">
                      {resolvePlayerName(pid)}
                      {isMe ? '*' : ''}
                    </span>
                    <img
                      src="assets/images/lc_coin_emblem.png"
                      alt="LC"
                      className="w-3.5 h-3.5 shrink-0 object-contain"
                    />
                    <span className="font-mono font-black text-[#F3CF7A]">
                      {lc}
                    </span>
                  </div>
                );
              })}
            </div>
          </header>
        )}

        {/* Responsive Container-Sized Tabletop Canvas */}
        <div
          style={{containerType: 'size'}}
          className="flex-1 w-full min-h-0 relative flex items-center justify-center p-1 sm:p-2">
          <canvas
            ref={canvasRef}
            width={getConfig('width')}
            height={getConfig('height')}
            onPointerMove={handleCanvasPointerMove}
            onPointerDown={handleCanvasPointerDown}
            style={{
              aspectRatio: `${getConfig('width')} / ${getConfig('height')}`,
              width: `min(100cqw, calc(100cqh * ${getConfig('width')} / ${getConfig('height')}))`,
            }}
            className={`h-auto max-w-full max-h-full rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] border border-[#D9A441]/35 ${
              isMyTurn && gameState.phase !== 'RESULT'
                ? 'cursor-pointer'
                : 'cursor-default'
            }`}
          />

          {/* Tactile Action Controls for Private Chit Peeking (Fold Back / Confirm Role) */}
          {isInspectingOwnChit && (
            <div
              className="absolute inset-x-0 px-8 flex items-center justify-center gap-3 pointer-events-none z-20"
              style={{
                bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))',
              }}>
              <button
                type="button"
                onClick={() => {
                  setIsLocallyFolded((prev) => !prev);
                  gameAudio.playFootstepWood();
                }}
                className="pointer-events-auto min-h-[48px] px-4 sm:px-5 py-2.5 rounded-xl bg-[#241F2C]/95 hover:bg-[#322B3D] border-2 border-[#D9A441]/60 text-[#F5EAD6] font-bold text-xs sm:text-sm uppercase tracking-wider shadow-xl transition-all active:scale-95 cursor-pointer">
                {isLocallyFolded ? 'Unfold Chit' : 'Fold Back'}
              </button>
              <button
                type="button"
                onClick={() => sendAction({type: 'CONFIRM_CHIT', payload: {}})}
                className="pointer-events-auto min-h-[48px] px-5 sm:px-7 py-2.5 rounded-xl bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1A1208] font-black text-xs sm:text-sm uppercase tracking-widest shadow-xl transition-all active:scale-95 cursor-pointer">
                Confirm Role
              </button>
            </div>
          )}

          {/* One-Shot Locked Police Accusation CTA */}
          {canPoliceLockGuess && (
            <div
              className="absolute inset-x-0 px-8 flex items-center justify-center pointer-events-none z-20"
              style={{
                bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))',
              }}>
              <button
                type="button"
                onClick={() => {
                  if (selectedSuspectIndex !== null) {
                    sendAction({
                      type: 'SUBMIT_GUESS',
                      payload: {suspectChitIndex: selectedSuspectIndex},
                    });
                  }
                }}
                className="pointer-events-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#B8283B] via-[#E0485A] to-[#B8283B] hover:brightness-110 border-2 border-[#FFD2D8]/60 text-white font-black text-xs sm:text-sm uppercase tracking-widest shadow-[0_8px_30px_rgba(224,72,90,0.55)] transition-all active:scale-95 cursor-pointer">
                Accuse {selectedSuspectLabel} (Lock Guess)
              </button>
            </div>
          )}

          {/* Dedicated Synchronized Public Result Screen Overlay (Identical across all clients) */}
          {appScreen === 'PLAYING' &&
            gameState.phase === 'RESULT' &&
            gameState.roundResult && (
              <>
                {!showResultCard ? (
                  <div
                    className="absolute inset-x-0 px-8 flex items-center justify-center gap-2 pointer-events-none z-30"
                    style={{
                      bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))',
                    }}>
                    <button
                      type="button"
                      onClick={() => setShowResultCard(true)}
                      className="pointer-events-auto min-h-[48px] px-5 py-2.5 rounded-xl bg-[#1D1924]/95 border-2 border-[#D9A441] text-[#F3CF7A] font-black text-xs uppercase tracking-widest shadow-xl cursor-pointer active:scale-95">
                      Show Verdict Card
                    </button>
                    {isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          sendAction({type: 'FINISH_ROUND', payload: {}}, true)
                        }
                        className="pointer-events-auto min-h-[48px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] text-[#1A1208] font-black text-xs uppercase tracking-widest shadow-xl cursor-pointer active:scale-95">
                        {gameState.round >= gameState.maxRounds
                          ? 'View Final Podium'
                          : 'Next Round'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="absolute inset-0 z-30 bg-black/72 backdrop-blur-sm overflow-y-auto touch-auto p-2 sm:p-4 flex flex-col items-center">
                    <div className="m-auto w-full max-w-lg max-h-[calc(100dvh-110px)] overflow-y-auto bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#D9A441]/75 rounded-2xl p-3.5 sm:p-5 [@media(max-height:450px)]:p-2.5 shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col gap-2.5 [@media(max-height:450px)]:gap-1.5">
                      {/* Verdict Header */}
                      <div className="flex items-center justify-between gap-2 border-b border-[#D9A441]/25 pb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="shrink-0 bg-[#2D2111] border border-[#D9A441]/60 text-[#F3CF7A] px-2 py-0.5 rounded-full text-[10px] font-bold tracking-[0.18em] uppercase">
                            DEMO
                          </span>
                          <h2
                            style={{fontFamily: THEME.fontDisplay}}
                            className={`text-base sm:text-xl font-black uppercase tracking-wider truncate ${
                              gameState.roundResult.policeCorrect
                                ? 'text-[#F3CF7A]'
                                : 'text-[#FF7A8A]'
                            }`}>
                            {gameState.roundResult.policeCorrect
                              ? 'CORRECT! DONGA CAUGHT'
                              : 'WRONG! DONGA ESCAPED'}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowResultCard(false)}
                          className="shrink-0 min-h-[36px] px-2.5 py-1 rounded-lg bg-[#262130] hover:bg-[#332C40] border border-[#D9A441]/35 text-[10px] font-bold uppercase tracking-wider text-[#F5EAD6] cursor-pointer">
                          Table
                        </button>
                      </div>

                      {/* Police Pick vs Actual Donga Summary */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-black/35 border border-[#4A8FE7]/40 rounded-xl p-2">
                          <div className="text-[10px] uppercase tracking-wider text-[#8CC4FF] font-bold">
                            Police&apos;s Pick
                          </div>
                          <div className="font-bold text-[#F5EAD6] truncate">
                            {gameState.roundResult.suspectedPlayerId
                              ? resolvePlayerName(
                                  gameState.roundResult.suspectedPlayerId,
                                )
                              : `Sealed Chit #${gameState.roundResult.suspectedChitIndex + 1}`}
                          </div>
                        </div>
                        <div className="bg-black/35 border border-[#E0485A]/50 rounded-xl p-2">
                          <div className="text-[10px] uppercase tracking-wider text-[#FF8C9A] font-bold">
                            Actual Donga
                          </div>
                          <div className="font-bold text-[#F5EAD6] truncate">
                            {gameState.roundResult.dongaPlayerId
                              ? resolvePlayerName(
                                  gameState.roundResult.dongaPlayerId,
                                )
                              : `Sealed Chit #${gameState.roundResult.dongaChitIndex + 1}`}
                          </div>
                        </div>
                      </div>

                      {/* All 5 Roles & Animated LC Points Breakdown */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {gameState.chits.map((chit) => {
                          const role = chit.revealedRole || 'RAJA';
                          const meta = ROLE_INFO[role];
                          const earned =
                            gameState.roundResult?.chitPointsAwarded[
                              chit.index
                            ] ?? 0;
                          const ownerName = chit.claimedByPlayerId
                            ? resolvePlayerName(chit.claimedByPlayerId)
                            : `Sealed Chit #${chit.index + 1}`;
                          const totalLc = chit.claimedByPlayerId
                            ? gameState.lcTotals?.[chit.claimedByPlayerId] ?? 0
                            : null;
                          return (
                            <div
                              key={chit.index}
                              style={{borderColor: `${meta.accent}66`}}
                              className="flex items-center justify-between gap-2 bg-[#17141E]/95 border rounded-xl px-2.5 py-1.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <img
                                  src={ASSETS_MANIFEST[meta.assetKey]}
                                  alt={meta.title}
                                  className="w-8 h-8 shrink-0 object-contain"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      style={{
                                        color: meta.accent,
                                        fontFamily: THEME.fontDisplay,
                                      }}
                                      className="text-xs font-black tracking-wider">
                                      {meta.title}
                                    </span>
                                    {chit.index ===
                                      gameState.roundResult
                                        ?.suspectedChitIndex && (
                                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-[#4A131D] text-[#FFD2D8] font-bold uppercase">
                                        Picked
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#F5EAD6]/85 truncate font-semibold">
                                    {ownerName}
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0 flex flex-col items-end">
                                <div className="flex items-center gap-1">
                                  <img
                                    src="assets/images/lc_coin_emblem.png"
                                    alt="LC"
                                    className="w-4 h-4 object-contain"
                                  />
                                  <span
                                    className={`text-xs font-mono font-black ${
                                      earned > 0
                                        ? 'text-[#F3CF7A]'
                                        : 'text-zinc-500'
                                    }`}>
                                    +{earned} LC
                                  </span>
                                </div>
                                {totalLc !== null && (
                                  <span className="text-[10px] font-mono text-[#F5EAD6]/60">
                                    Total: {totalLc}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Synchronized Next Round / Podium Action */}
                      {isHost ? (
                        <button
                          type="button"
                          onClick={() =>
                            sendAction({type: 'FINISH_ROUND', payload: {}}, true)
                          }
                          className="w-full min-h-[48px] py-2.5 rounded-xl bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] font-black text-xs sm:text-sm uppercase tracking-widest shadow-lg transition-all active:scale-95 cursor-pointer">
                          {gameState.round >= gameState.maxRounds
                            ? 'Finish Match & View Podium'
                            : 'Proceed to Next Round'}
                        </button>
                      ) : (
                        <p className="text-center text-xs text-[#F3CF7A] uppercase tracking-widest font-bold animate-pulse py-1">
                          Awaiting Host to proceed...
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
        </div>
      </div>

      {/* Multiplayer UI Overlays & Modals */}
      <MultiplayerOverlays
        appScreen={appScreen}
        gameState={gameState}
        players={players}
        myPlayerId={myPlayerId}
        isHost={isHost}
        networkStatus={networkStatus}
        customRounds={customRounds}
        defaultRounds={getDefaultRounds()}
        onSetCustomRounds={setCustomRounds}
        onCommenceTournament={commenceTournament}
        onStartNextRound={startNextRound}
        onRestartTournament={restartTournament}
        onReturnToLobby={returnToLobby}
        onEndLobby={endLobby}
        onForfeit={handleForfeit}
        getPlayerName={resolvePlayerName}
        myDisplayName={myPlayerId ? resolvePlayerName(myPlayerId) : ''}
        onUpdateDisplayName={handleUpdateDisplayName}
        musicMuted={musicMuted}
        onToggleMusic={() => setMusicMuted((prev) => !prev)}
        sfxMuted={sfxMuted}
        onToggleSfx={() => setSfxMuted(gameAudio.toggleMute())}
        showDebugHud={showDebugHud}
        setShowDebugHud={setShowDebugHud}
        showInGameMenu={showInGameMenu}
        setShowInGameMenu={setShowInGameMenu}
        showHowToPlay={showHowToPlay}
        setShowHowToPlay={setShowHowToPlay}
        showForfeitModal={showForfeitModal}
        setShowForfeitModal={setShowForfeitModal}
        gameTitle="CHITS"
        subtitle="Unfold Chits • Catch the Donga"
        showDemoBadge={true}
        howToPlayRules={CHITS_HOW_TO_PLAY_RULES}
      />
    </div>
  );
}
