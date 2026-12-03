import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChitsAction,
  ChitsTournamentGameState,
  createInitialChits,
  ROLE_INFO,
  RoleId,
} from './chitsEngine';
import {DecisionsArbiterModal} from './components/DecisionsArbiterModal';
import {
  DEVICE_PREVIEW_PRESETS,
  DeveloperConsole,
  DevicePreviewId,
} from './components/DeveloperConsole';
import {
  CameraPreset,
  LocalSecretReveal,
  ParlorTable3D,
} from './components/ParlorTable3D';
import {
  ASSET_PATHS,
  GAME_ID,
  getConfig,
  STRICT_PLAYER_COUNT,
  THEME,
} from './constants';
import {MultiplayerOverlays} from './MultiplayerOverlays';
import {PerformanceMonitor} from './performance_monitor';
import {SyncEventType} from './types';
import {useMultiplayerLobby} from './useMultiplayerLobby';
import {useTournament} from './useTournament';
import BackgroundMusic from './utils/BackgroundMusic';
import {gameAudio, useAssets} from './utils/helper';

const ASSETS_MANIFEST: Record<string, string> = {
  tabletop_background: ASSET_PATHS.tabletop_background,
  chit_folded: ASSET_PATHS.chit_folded,
  chit_unfolded: ASSET_PATHS.chit_unfolded,
  role_raja: ASSET_PATHS.role_raja,
  role_rani: ASSET_PATHS.role_rani,
  role_mantri: ASSET_PATHS.role_mantri,
  role_police: ASSET_PATHS.role_police,
  role_donga: ASSET_PATHS.role_donga,
  lc_coin_emblem: ASSET_PATHS.lc_coin_emblem,
};

const CHITS_HOW_TO_PLAY_RULES = [
  'Exactly five players sit at the royal parlor table. Five folded paper chits hold Raja, Rani, Mantri, Police, and Donga.',
  'Take turns tapping a folded 3D chit to glide it center-stage, unfold it privately, optionally fold it back (Spacebar), and Confirm.',
  'Once all five players confirm, ONLY the Police is publicly revealed and receives strictly ONE locked guess to identify the Donga.',
  'Rule A (Police Correct Catch): Police +5 LC, Raja/Rani/Mantri +3 LC each, Donga 0 LC.',
  'Rule B (Police Wrong Guess): Police 0 LC, Donga +5 LC, and Raja/Rani/Mantri +3 LC each (even if wrongly accused).',
];

export default function App() {
  const perfMonitorRef = useRef(new PerformanceMonitor());
  const [perfSnapshot, setPerfSnapshot] = useState(() =>
    perfMonitorRef.current.getMetrics(),
  );

  // Sample performance monitor for the Developer Console Performance tab
  useEffect(() => {
    let rafId = 0;
    const loop = (now: number) => {
      perfMonitorRef.current.recordFrame(now);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    const intervalId = window.setInterval(() => {
      setPerfSnapshot(perfMonitorRef.current.getMetrics());
    }, 1000);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(intervalId);
    };
  }, []);

  // Load Google Fonts (Cinzel + Plus Jakarta Sans + JetBrains Mono)
  useEffect(() => {
    const id = 'chits-google-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=JetBrains+Mono:wght@600;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
    document.head.appendChild(link);
  }, []);

  const {assets, isReady: areAssetsReady} = useAssets(ASSETS_MANIFEST);

  const [musicMuted, setMusicMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);

  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume') as number);
  }, []);

  // --- UI Routing Screen State ('BOOT' acts as the Title Screen, then 'LOBBY', 'PLAYING', 'PODIUM') ---
  const [appScreen, setAppScreen] = useState<
    'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'
  >('BOOT');
  const appScreenRef = useRef<'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM'>('BOOT');
  appScreenRef.current = appScreen;

  const [showInGameMenu, setShowInGameMenu] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showForfeitModal, setShowForfeitModal] = useState(false);
  const [showResultCard, setShowResultCard] = useState(true);
  const [showDecisionsModal, setShowDecisionsModal] = useState(false);
  const [showLeaderboardDrawer, setShowLeaderboardDrawer] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('angled');

  // --- PROTECTED DEVELOPER MODE & DEVICE PREVIEW STATE ---
  const [showDevAuthModal, setShowDevAuthModal] = useState(false);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [devicePreview, setDevicePreview] = useState<DevicePreviewId>('native');
  const [deviceLandscape, setDeviceLandscape] = useState(false);

  const handleExitDeveloperMode = useCallback(async () => {
    if (devToken) {
      try {
        await fetch('/api/dev/revoke', {
          method: 'POST',
          headers: {Authorization: `Bearer ${devToken}`},
        });
      } catch {
        // Ignore network error on revoke
      }
    }
    setDevToken(null);
    setDevicePreview('native');
    setDeviceLandscape(false);
    setShowDevAuthModal(false);
  }, [devToken]);

  // --- MULTIPLAYER LOBBY & SERVER-AUTHORITATIVE ROOM HOOK ---
  const {
    sdk,
    lobbyId,
    lobbyIdRef,
    isHost,
    isHostRef,
    myPlayerId,
    myPlayerIdRef,
    sessionTokenRef,
    players,
    playersRef,
    networkStatus,
    roomError,
    isBusyRoomAction,
    createRoom,
    joinRoom,
    fillEmptySeatsWithBots,
    clearBotSeats,
    leaveRoom,
    adoptRoomSession,
    getPlayerName,
    onGameEventRef,
  } = useMultiplayerLobby({
    onLobbyJoined: () => {
      setAppScreen((prev) => (prev === 'BOOT' ? 'LOBBY' : prev));
    },
  });

  // Local private role reveal for the current client ONLY (received via private WebSocket or /api/rooms/my-role)
  const [localSecret, setLocalSecret] = useState<LocalSecretReveal | null>(null);
  const [isLocallyFolded, setIsLocallyFolded] = useState(false);
  const [selectedSuspectIndex, setSelectedSuspectIndex] = useState<
    number | null
  >(null);
  const [hoveredChitIndex, setHoveredChitIndex] = useState<number | null>(null);
  const [lobbyCustomNames, setLobbyCustomNames] = useState<
    Record<string, string>
  >({});

  // --- TOURNAMENT STATE & FLOW MACHINE ---
  const {
    gameState,
    gameStateRef,
    customRounds,
    setCustomRounds,
    getDefaultRounds,
    commenceTournament,
    startNextRound,
    restartTournament,
    endLobby,
    returnToLobby,
    handleForfeit,
  } = useTournament<ChitsTournamentGameState>({
    gameId: GAME_ID,
    maxActivePlayers: STRICT_PLAYER_COUNT,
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
    onCustomGameEvent: (event, payload) => {
      if (event?.type === SyncEventType.PRIVATE_ROLE_REVEAL) {
        if (
          payload?.targetPlayerId &&
          payload.targetPlayerId === myPlayerIdRef.current &&
          payload.role
        ) {
          setLocalSecret({
            roundId: payload.roundId,
            chitIndex: Number(payload.chitIndex),
            role: payload.role as RoleId,
          });
          setIsLocallyFolded(false);
        }
      }
    },
    initialCustomState: {
      activePlayerIndex: 0,
      turnNumber: 1,
      phase: 'CHIT_DRAW',
      roundId: 'init',
      chits: createInitialChits(STRICT_PLAYER_COUNT),
      pendingChitIndex: null,
      policePlayerId: null,
      policeChitIndex: null,
      policeGuessChitIndex: null,
      roundResult: null,
      lcTotals: {},
      scoredRoundIds: [],
      customNames: {},
    },
  });

  // Automatically close expanded leaderboard drawer when inspecting a chit or entering RESULT
  useEffect(() => {
    if (
      gameState.pendingChitIndex !== null ||
      gameState.phase === 'RESULT' ||
      appScreen !== 'PLAYING'
    ) {
      setShowLeaderboardDrawer(false);
    }
  }, [gameState.pendingChitIndex, gameState.phase, appScreen]);

  // Sync document.body.dataset.state ('title' | 'playing' | 'paused' | 'gameover')
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (appScreen === 'BOOT') {
      document.body.dataset.state = 'title';
    } else if (showInGameMenu || showForfeitModal) {
      document.body.dataset.state = 'paused';
    } else if (
      appScreen === 'PODIUM' ||
      (appScreen === 'PLAYING' && gameState.phase === 'RESULT')
    ) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [appScreen, showInGameMenu, showForfeitModal, gameState.phase]);

  // Support `?autostart=1` query parameter or `?room=CODE` invitation link on load
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStartedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const isAutostart = params.get('autostart') === '1';
    const inviteRoom = params.get('room');

    if (isAutostart) {
      autoStartedRef.current = true;
      (async () => {
        const created = await createRoom('Royal Host', true);
        if (created.ok) {
          setAppScreen('PLAYING');
          window.setTimeout(() => {
            commenceTournament();
          }, 350);
        }
      })();
    } else if (inviteRoom && inviteRoom.trim()) {
      autoStartedRef.current = true;
      setAppScreen('LOBBY');
    }
  }, [createRoom, commenceTournament]);

  const handleStartFromTitle = useCallback(() => {
    gameAudio.playConfirmSelect();
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
    setAppScreen('LOBBY');
  }, []);

  const resolvePlayerName = useCallback(
    (id: string | null | undefined): string => {
      if (!id) return 'Waiting...';
      const synced = gameState.customNames?.[id] || lobbyCustomNames[id];
      if (synced && synced.trim()) return synced;
      return getPlayerName(id);
    },
    [gameState.customNames, lobbyCustomNames, getPlayerName],
  );

  const handleUpdateDisplayName = useCallback(
    (name: string) => {
      const clean = name.trim().slice(0, 18);
      if (!clean || !myPlayerIdRef.current) return;
      const myId = myPlayerIdRef.current;
      setLobbyCustomNames((prev) => ({...prev, [myId]: clean}));
      gameAudio.playCrispClick();
      if (sdk && lobbyIdRef.current) {
        sdk.sendGameEvent({
          type: SyncEventType.DISPLAY_NAME_SYNC,
          gameId: GAME_ID,
          lobbyId: lobbyIdRef.current,
          payload: JSON.stringify({
            senderId: myId,
            playerId: myId,
            name: clean,
          }),
        });
      }
    },
    [sdk, lobbyIdRef, myPlayerIdRef],
  );

  const isMyTurn = useMemo(() => {
    if (gameState.status !== 'PLAYING' || !myPlayerId) return false;
    const activePlayerId =
      gameState.activePlayerIds[gameState.activePlayerIndex];
    return activePlayerId === myPlayerId;
  }, [
    gameState.status,
    gameState.activePlayerIds,
    gameState.activePlayerIndex,
    myPlayerId,
  ]);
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
        return;
      }

      const currentGS = gameStateRef.current;
      const activePlayerId =
        currentGS.activePlayerIds[currentGS.activePlayerIndex];
      const turnAllowed =
        allowOutOfTurn || myPlayerIdRef.current === activePlayerId;

      if (!turnAllowed) {
        gameAudio.playErrorBuzz();
        return;
      }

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
    },
    [sdk, lobbyIdRef, myPlayerIdRef, gameStateRef],
  );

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
      setShowLeaderboardDrawer(false);
    }
  }, [gameState.roundId]);

  // Self-healing authenticated private role fetch if WebSocket packet was delayed
  useEffect(() => {
    if (
      gameState.status !== 'PLAYING' ||
      gameState.phase !== 'CHIT_DRAW' ||
      !myPlayerId ||
      !lobbyId
    ) {
      return;
    }
    const myClaimed = gameState.chits.find(
      (c) => c.claimedByPlayerId === myPlayerId,
    );
    if (!myClaimed || localSecret?.roundId === gameState.roundId) return;

    const recoverMyRole = async () => {
      try {
        const res = await fetch('/api/rooms/my-role', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            roomCode: lobbyId,
            playerId: myPlayerId,
            sessionToken: sessionTokenRef.current,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (
            data?.privateRole &&
            data.privateRole.roundId === gameState.roundId
          ) {
            setLocalSecret({
              roundId: data.privateRole.roundId,
              chitIndex: Number(data.privateRole.chitIndex),
              role: data.privateRole.role as RoleId,
            });
          }
        }
      } catch {
        // Ignore transient network errors
      }
    };
    recoverMyRole();
    const timer = window.setInterval(recoverMyRole, 500);
    return () => window.clearInterval(timer);
  }, [
    gameState.status,
    gameState.phase,
    gameState.chits,
    gameState.roundId,
    myPlayerId,
    localSecret,
    lobbyId,
    sessionTokenRef,
  ]);

  // Audio feedback on synchronized phase & chit draw transitions
  const prevPhaseRef = useRef(gameState.phase);
  const prevPendingRef = useRef(gameState.pendingChitIndex);
  useEffect(() => {
    if (gameState.status !== 'PLAYING') {
      prevPhaseRef.current = gameState.phase;
      prevPendingRef.current = gameState.pendingChitIndex;
      return;
    }
    if (
      gameState.pendingChitIndex !== null &&
      prevPendingRef.current === null
    ) {
      gameAudio.playCrispClick();
      gameAudio.playFootstepWood();
    } else if (
      gameState.pendingChitIndex === null &&
      prevPendingRef.current !== null &&
      gameState.phase === 'CHIT_DRAW'
    ) {
      gameAudio.playConfirmSelect();
    }
    prevPendingRef.current = gameState.pendingChitIndex;

    if (gameState.phase !== prevPhaseRef.current) {
      if (gameState.phase === 'DEDUCTION') {
        gameAudio.playLevelUpStinger();
        setSelectedSuspectIndex(null);
      } else if (gameState.phase === 'RESULT' && gameState.roundResult) {
        setShowResultCard(true);
        if (gameState.roundResult.policeCorrect) {
          gameAudio.playVictoryFanfare();
          gameAudio.playCoinPickup();
        } else {
          gameAudio.playDefeatMotif();
          gameAudio.playErrorBuzz();
        }
      }
      prevPhaseRef.current = gameState.phase;
    }
  }, [
    gameState.status,
    gameState.phase,
    gameState.pendingChitIndex,
    gameState.roundResult,
  ]);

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

  const handleSelectChitIndex = useCallback(
    (chitIndex: number) => {
      const gs = gameStateRef.current;
      if (gs.status !== 'PLAYING' || !isMyTurnRef.current) return;
      const selectable = getSelectableChitIndices();
      if (!selectable.includes(chitIndex)) return;

      if (gs.phase === 'CHIT_DRAW') {
        sendAction({type: 'PICK_CHIT', payload: {chitIndex}});
      } else if (gs.phase === 'DEDUCTION') {
        setSelectedSuspectIndex(chitIndex);
        setHoveredChitIndex(chitIndex);
        gameAudio.playCrispClick();
      }
    },
    [gameStateRef, getSelectableChitIndices, sendAction],
  );

  // Global keyboard shortcuts (Title Enter/Space, Playing Arrow navigation, Space refold, Enter confirm, P/Esc Pause, F9 Dev Auth)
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

      if (e.key === 'F9' || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd')) {
        e.preventDefault();
        if (!devToken) {
          setShowDevAuthModal((prev) => !prev);
        }
        return;
      }

      if (appScreenRef.current === 'BOOT') {
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
          e.preventDefault();
          handleStartFromTitle();
        }
        return;
      }

      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (appScreenRef.current === 'PLAYING') {
          if (showDecisionsModal) {
            setShowDecisionsModal(false);
          } else if (showForfeitModal) {
            setShowForfeitModal(false);
          } else if (showHowToPlay) {
            setShowHowToPlay(false);
          } else if (showLeaderboardDrawer) {
            setShowLeaderboardDrawer(false);
          } else {
            setShowInGameMenu((prev) => !prev);
          }
        }
        return;
      }

      if (
        appScreenRef.current !== 'PLAYING' ||
        showInGameMenu ||
        showHowToPlay ||
        showForfeitModal ||
        showDecisionsModal
      ) {
        return;
      }

      const gs = gameStateRef.current;
      if (!isMyTurnRef.current) return;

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
          gs.phase === 'DEDUCTION' ? selectedSuspectIndex : hoveredChitIndex;
        const curPos =
          currentFocus !== null ? selectable.indexOf(currentFocus) : -1;
        const nextIdx =
          curPos < 0
            ? selectable[0]
            : selectable[
                (curPos + dir + selectable.length) % selectable.length
              ];
        setHoveredChitIndex(nextIdx);
        if (gs.phase === 'DEDUCTION') {
          setSelectedSuspectIndex(nextIdx);
        }
        gameAudio.playHoverMicroTone();
        return;
      }

      if (e.key === 'Enter') {
        if (gs.phase === 'CHIT_DRAW') {
          if (gs.pendingChitIndex !== null) {
            e.preventDefault();
            sendAction({type: 'CONFIRM_CHIT', payload: {}});
          } else {
            const selectable = getSelectableChitIndices();
            const pick =
              hoveredChitIndex !== null && selectable.includes(hoveredChitIndex)
                ? hoveredChitIndex
                : selectable[0];
            if (pick !== undefined) {
              e.preventDefault();
              sendAction({type: 'PICK_CHIT', payload: {chitIndex: pick}});
            }
          }
        } else if (
          gs.phase === 'DEDUCTION' &&
          selectedSuspectIndex !== null
        ) {
          e.preventDefault();
          sendAction({
            type: 'SUBMIT_GUESS',
            payload: {suspectChitIndex: selectedSuspectIndex},
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    devToken,
    handleStartFromTitle,
    showInGameMenu,
    showHowToPlay,
    showForfeitModal,
    showDecisionsModal,
    showLeaderboardDrawer,
    gameStateRef,
    getSelectableChitIndices,
    hoveredChitIndex,
    selectedSuspectIndex,
    sendAction,
  ]);

  const isMusicPlaying = appScreen === 'PLAYING' || appScreen === 'LOBBY';

  // Effective Phase Calculation (Part 6 Phase-Aware UI System)
  const isPrivateRoleRevealSubPhase =
    appScreen === 'PLAYING' &&
    gameState.status === 'PLAYING' &&
    gameState.phase === 'CHIT_DRAW' &&
    gameState.pendingChitIndex !== null;

  const isInspectingOwnChit = isPrivateRoleRevealSubPhase && isMyTurn;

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

  const activePlayerName = resolvePlayerName(
    gameState.activePlayerIds[gameState.activePlayerIndex],
  );

  const myLcScore = myPlayerId
    ? Math.round(gameState.lcTotals?.[myPlayerId] ?? 0)
    : 0;

  // Sorted 5-player leaderboard for the collapsible scoreboard drawer and result screen
  const sortedLeaderboard = useMemo(() => {
    const ids =
      gameState.activePlayerIds.length > 0
        ? gameState.activePlayerIds
        : players.map((p) => p.playerId);
    return [...ids]
      .map((pid, seatIdx) => ({
        playerId: pid,
        seatNumber: seatIdx + 1,
        name: resolvePlayerName(pid),
        lc: Math.round(gameState.lcTotals?.[pid] ?? 0),
        wins: gameState.standings?.[pid] ?? 0,
        isTurn:
          seatIdx === gameState.activePlayerIndex &&
          gameState.phase !== 'RESULT',
        isMe: pid === myPlayerId,
      }))
      .sort((a, b) => b.lc - a.lc || b.wins - a.wins);
  }, [
    gameState.activePlayerIds,
    gameState.lcTotals,
    gameState.standings,
    gameState.activePlayerIndex,
    gameState.phase,
    players,
    resolvePlayerName,
    myPlayerId,
  ]);

  // Four eligible suspect chits during Police Deduction (Part 6)
  const eligibleSuspectChits = useMemo(() => {
    if (gameState.phase !== 'DEDUCTION') return [];
    return gameState.chits.filter((c) => c.index !== gameState.policeChitIndex);
  }, [gameState.phase, gameState.chits, gameState.policeChitIndex]);

  const selectableChits = getSelectableChitIndices();

  // Device Preview Frame Dimensions (Part 2.8)
  const activeDevicePreset = useMemo(
    () =>
      DEVICE_PREVIEW_PRESETS.find((p) => p.id === devicePreview) ||
      DEVICE_PREVIEW_PRESETS[0],
    [devicePreview],
  );
  const isFramedDevicePreview =
    Boolean(devToken) && activeDevicePreset.width > 0;
  const previewFrameWidth = isFramedDevicePreview
    ? deviceLandscape
      ? activeDevicePreset.height
      : activeDevicePreset.width
    : undefined;
  const previewFrameHeight = isFramedDevicePreview
    ? deviceLandscape
      ? activeDevicePreset.width
      : activeDevicePreset.height
    : undefined;

  const isConnected = networkStatus.toLowerCase().includes('connected');

  return (
    <div
      style={{fontFamily: THEME.fontBody}}
      className={`fixed inset-0 overflow-hidden touch-none flex flex-col bg-[#0C0A10] text-[#F5EAD6] select-none ${
        isFramedDevicePreview ? 'items-center justify-center p-2' : ''
      }`}>
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl') as string}
        isPlaying={isMusicPlaying}
        isMuted={musicMuted}
        volume={getConfig('defaultMusicVolume') as number}
      />

      {/* =========================================================
       * RESPONSIVE VIEWPORT CONTAINER (Native Full Viewport OR Framed Device Preview in Dev Mode)
       * ========================================================= */}
      <div
        data-testid="gameplay-viewport-container"
        style={
          isFramedDevicePreview
            ? {
                width: `${previewFrameWidth}px`,
                height: `${previewFrameHeight}px`,
                maxWidth: '100vw',
                maxHeight: '100dvh',
              }
            : undefined
        }
        className={`relative overflow-hidden flex flex-col bg-[#100E14] ${
          isFramedDevicePreview
            ? 'rounded-3xl border-4 border-[#D9A441]/70 shadow-[0_0_80px_rgba(0,0,0,0.95)] shrink-0'
            : 'w-full h-full'
        }`}>
        {/* =========================================================
         * FULL-BLEED 3D THREE.JS PARLOR TABLETOP VIEWPORT
         * Mounted in a stable container so HUD updates never remount WebGL
         * ========================================================= */}
        <div className="absolute inset-0 z-0">
          <ParlorTable3D
            gameState={gameState}
            myPlayerId={myPlayerId}
            isMyTurn={isMyTurn}
            localSecret={localSecret}
            isLocallyFolded={isLocallyFolded}
            selectedSuspectIndex={selectedSuspectIndex}
            hoveredChitIndex={hoveredChitIndex}
            cameraPreset={cameraPreset}
            loadedImages={assets}
            resolvePlayerName={resolvePlayerName}
            onHoverChit={setHoveredChitIndex}
            onSelectChit={handleSelectChitIndex}
            onToggleLocalFold={() => {
              setIsLocallyFolded((prev) => !prev);
              gameAudio.playFootstepWood();
            }}
          />
        </div>

        {/* =========================================================
         * 1. TITLE SCREEN OVERLAY (`appScreen === 'BOOT'`)
         * Bespoke SVG Title Lockup over 35% negative space + Start CTA
         * ========================================================= */}
        {appScreen === 'BOOT' && (
          <div
            className="absolute inset-0 z-40 flex flex-col justify-between p-5 sm:p-12 safe-top safe-bottom"
            style={{
              backgroundImage: `linear-gradient(90deg, rgba(11, 9, 15, 0.94) 0%, rgba(11, 9, 15, 0.78) 50%, rgba(11, 9, 15, 0.36) 100%), url(${ASSET_PATHS.tabletop_background})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}>
            {/* Top-left subtle court mark + discreet Developer Auth trigger */}
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] sm:text-xs font-mono tracking-widest text-[#F3CF7A]/80">
                FIVE-PLAYER ROYAL PARLOR DEDUCTION
              </div>
              {!devToken && (
                <button
                  type="button"
                  data-testid="title-dev-auth-btn"
                  onClick={() => setShowDevAuthModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-[#1A1624]/80 hover:bg-[#282236] border border-[#D9A441]/30 text-[11px] font-mono text-[#F5EAD6]/60 hover:text-[#F3CF7A] cursor-pointer">
                  Dev Console
                </button>
              )}
            </div>

            {/* Left-third negative space composition with bespoke inline SVG Title Lockup */}
            <div className="max-w-lg space-y-4 sm:space-y-5 my-auto">
              <svg
                viewBox="-20 0 500 136"
                className="w-full max-w-[340px] sm:max-w-[440px] h-auto drop-shadow-[0_10px_24px_rgba(0,0,0,0.85)]"
                role="img"
                aria-label="CHITS — Royal Parlor Game">
                <defs>
                  <linearGradient
                    id="titleGold"
                    x1="0%"
                    y1="0%"
                    x2="0%"
                    y2="100%">
                    <stop offset="0%" stopColor="#FFF2C2" />
                    <stop offset="50%" stopColor="#F3CF7A" />
                    <stop offset="100%" stopColor="#B88228" />
                  </linearGradient>
                </defs>
                <path
                  d="M 12 24 L 448 24 M 28 108 L 432 108"
                  stroke="#D9A441"
                  strokeWidth="2"
                  strokeOpacity="0.65"
                />
                <polygon
                  points="230,4 240,18 230,24 220,18"
                  fill="url(#titleGold)"
                />
                <text
                  x="230"
                  y="84"
                  textAnchor="middle"
                  fill="url(#titleGold)"
                  fontFamily="Cinzel, Georgia, serif"
                  fontWeight="900"
                  fontSize="68"
                  letterSpacing="14">
                  CHITS
                </text>
                <text
                  x="230"
                  y="126"
                  textAnchor="middle"
                  fill="#F5EAD6"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="700"
                  fontSize="13"
                  letterSpacing="4.5">
                  RAJA · RANI · MANTRI · POLICE · DONGA
                </text>
              </svg>

              <p className="text-xs sm:text-base text-[#F5EAD6]/85 leading-relaxed max-w-md">
                Five folded paper chits rest on the candlelit velvet table.
                Unfold your secret royal role in private, guard your identity,
                and let the Police lock a single accusation to catch the Donga.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
                <button
                  type="button"
                  data-start="true"
                  onClick={handleStartFromTitle}
                  className="min-h-[48px] px-6 sm:px-7 py-3 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#181106] font-black text-xs sm:text-sm tracking-wider transition-transform active:scale-95 cursor-pointer shadow-xl whitespace-nowrap">
                  Enter Royal Parlor
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAppScreen('LOBBY');
                    setShowHowToPlay(true);
                  }}
                  className="min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-[#1E1926] hover:bg-[#2B2436] border border-[#D9A441]/50 text-[#F5EAD6] font-bold text-xs tracking-wider transition-colors cursor-pointer whitespace-nowrap">
                  Rules & Roles
                </button>
              </div>
            </div>

            {/* Flat borderless control hint line in the bottom safe margin */}
            <div className="text-[11px] sm:text-xs text-[#F5EAD6]/70 font-mono tracking-wide">
              Tap Folded Chit to Draw · Space Fold Privacy · Enter Confirm · P /
              Esc Menu
            </div>
          </div>
        )}

        {/* =========================================================
         * 2. MOBILE-FIRST PHASE-AWARE GAMEPLAY HUD (`appScreen === 'PLAYING'`)
         * Clean Top Bar + Unobstructed 3D Table + Phase-Driven Bottom Controls
         * ========================================================= */}
        {appScreen === 'PLAYING' && (
          <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between safe-top safe-bottom px-2.5 sm:px-5">
            {/* ---------------------------------------------------------
             * TOP AREA: Compact CHITS Branding, Connection Dot, Round/Turn & Collapsible Scoreboard Trigger
             * --------------------------------------------------------- */}
            <div className="relative flex items-center justify-between gap-1.5 sm:gap-3 pt-1">
              {/* Left Cluster: Compact Branding + Connection Indicator + Essential Round/Turn Info */}
              <div
                style={{backgroundColor: 'rgba(20, 17, 26, 0.93)'}}
                className="pointer-events-auto min-w-0 flex items-center gap-2 sm:gap-3 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-[#D9A441]/40 shadow-lg">
                <div className="flex items-center gap-1.5 shrink-0 border-r border-[#D9A441]/25 pr-2">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      isConnected ? 'bg-[#34D399]' : 'bg-[#F3CF7A]'
                    }`}
                    title={networkStatus}
                  />
                  <span
                    style={{fontFamily: THEME.fontDisplay}}
                    className="text-xs sm:text-sm font-black tracking-widest text-[#F3CF7A]">
                    CHITS
                  </span>
                  {lobbyId && (
                    <span className="hidden xs:inline-block font-mono text-[10px] text-[#F5EAD6]/65">
                      #{lobbyId}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#F5EAD6]/65 truncate">
                    R{gameState.round}/{gameState.maxRounds} ·{' '}
                    {isPrivateRoleRevealSubPhase
                      ? 'Private Reveal'
                      : gameState.phase === 'CHIT_DRAW'
                        ? 'Chit Draw'
                        : gameState.phase === 'DEDUCTION'
                          ? 'Police Deduction'
                          : 'Round Verdict'}
                  </div>
                  <div className="text-xs font-bold text-[#F3CF7A] truncate">
                    {gameState.phase === 'CHIT_DRAW'
                      ? isMyTurn
                        ? isPrivateRoleRevealSubPhase
                          ? 'Inspect & confirm your secret role'
                          : 'Your Turn — Tap a folded chit'
                        : `${activePlayerName}'s Turn`
                      : gameState.phase === 'DEDUCTION'
                        ? isMyTurn
                          ? 'You are Police — Accuse 1 suspect'
                          : `Police: ${resolvePlayerName(gameState.policePlayerId)}`
                        : 'All 5 roles revealed'}
                  </div>
                </div>
              </div>

              {/* Right Cluster: Compact Scoreboard Trigger + Minimal Menu Button */}
              <div className="pointer-events-auto shrink-0 flex items-center gap-1.5">
                {gameState.phase !== 'RESULT' && (
                  <button
                    type="button"
                    data-testid="toggle-leaderboard-btn"
                    onClick={() => setShowLeaderboardDrawer((prev) => !prev)}
                    style={{backgroundColor: 'rgba(20, 17, 26, 0.93)'}}
                    className="min-h-[44px] px-2.5 sm:px-3.5 py-1.5 rounded-xl border border-[#D9A441]/45 hover:border-[#F3CF7A] text-xs font-bold text-[#F3CF7A] flex items-center gap-1.5 shadow-lg cursor-pointer whitespace-nowrap">
                    <span className="font-mono font-black">{myLcScore} LC</span>
                    <span className="text-[10px] text-[#F5EAD6]/75">
                      {showLeaderboardDrawer ? '▴' : '▾'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Game Menu"
                  data-testid="open-menu-btn"
                  onClick={() => setShowInGameMenu(true)}
                  style={{backgroundColor: 'rgba(20, 17, 26, 0.93)'}}
                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-[#D9A441]/55 hover:border-[#F3CF7A] text-[#F5EAD6] flex items-center justify-center text-lg font-bold shadow-lg cursor-pointer">
                  ≡
                </button>
              </div>

              {/* Collapsible Compact Leaderboard Popover (Never covers the chits permanently) */}
              {showLeaderboardDrawer && gameState.phase !== 'RESULT' && (
                <div
                  data-testid="collapsible-leaderboard-drawer"
                  style={{backgroundColor: 'rgba(18, 15, 24, 0.97)'}}
                  className="pointer-events-auto absolute top-14 right-0 z-30 w-64 sm:w-72 rounded-2xl border-2 border-[#D9A441]/65 p-3 shadow-2xl space-y-2">
                  <div className="flex items-center justify-between border-b border-[#D9A441]/25 pb-1.5">
                    <span className="text-xs font-bold text-[#F3CF7A]">
                      5-Player Parlor Standings
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLeaderboardDrawer(false)}
                      className="text-xs text-[#F5EAD6]/70 hover:text-white px-1.5 py-0.5 cursor-pointer">
                      ✕
                    </button>
                  </div>
                  <div className="space-y-1">
                    {sortedLeaderboard.map((entry, idx) => (
                      <div
                        key={entry.playerId}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                          entry.isTurn
                            ? 'bg-[#D9A441]/20 border border-[#D9A441]/55 text-[#F3CF7A] font-extrabold'
                            : 'bg-[#13101A] text-[#F5EAD6]/85'
                        }`}>
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="font-mono text-[10px] text-[#F5EAD6]/55">
                            #{idx + 1}
                          </span>
                          <span className="truncate">
                            {entry.name}
                            {entry.isMe ? ' (You)' : ''}
                          </span>
                        </div>
                        <span className="font-mono font-black text-[#F3CF7A] shrink-0">
                          {entry.lc} LC
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ---------------------------------------------------------
             * BOTTOM AREA: Phase-Aware Gameplay Controls
             * --------------------------------------------------------- */}
            <div className="mt-auto w-full max-w-xl mx-auto pointer-events-auto pb-1">
              {/* PHASE A: CHIT DRAW (When no chit is currently being privately unfolded) */}
              {gameState.phase === 'CHIT_DRAW' &&
                gameState.pendingChitIndex === null && (
                  <div
                    data-testid="phase-chit-draw-bar"
                    style={{backgroundColor: 'rgba(18, 15, 24, 0.94)'}}
                    className="rounded-2xl border border-[#D9A441]/50 p-2 sm:p-2.5 shadow-2xl space-y-1.5">
                    <div className="flex items-center justify-between px-1 text-[11px]">
                      <span className="font-bold text-[#F3CF7A]">
                        {isMyTurn
                          ? 'Tap a folded paper chit on the table or below'
                          : `Waiting for ${activePlayerName} to draw a chit...`}
                      </span>
                      <span className="font-mono text-[#F5EAD6]/65">
                        {
                          gameState.chits.filter((c) => !c.claimedByPlayerId)
                            .length
                        }
                        /5 Left
                      </span>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5">
                      {gameState.chits.map((chit) => {
                        const isSelectable = selectableChits.includes(
                          chit.index,
                        );
                        const isClaimed = Boolean(chit.claimedByPlayerId);
                        const ownerShort = chit.claimedByPlayerId
                          ? resolvePlayerName(chit.claimedByPlayerId).split(
                              ' ',
                            )[0]
                          : 'Open';
                        return (
                          <button
                            key={chit.index}
                            type="button"
                            data-testid={`chit-slot-${chit.index}`}
                            disabled={!isSelectable}
                            onMouseEnter={() => setHoveredChitIndex(chit.index)}
                            onMouseLeave={() => setHoveredChitIndex(null)}
                            onClick={() => handleSelectChitIndex(chit.index)}
                            className={`min-h-[44px] px-1.5 py-1.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center ${
                              isSelectable
                                ? 'bg-[#2A2113] hover:bg-[#3B2E1A] active:scale-95 border-[#D9A441] text-[#F3CF7A] cursor-pointer shadow-md'
                                : isClaimed
                                  ? 'bg-[#14111C] border-[#D9A441]/20 text-[#F5EAD6]/45 cursor-not-allowed'
                                  : 'bg-[#181520] border-[#D9A441]/25 text-[#F5EAD6]/55 cursor-not-allowed'
                            }`}>
                            <span className="text-xs font-black leading-tight">
                              #{chit.index + 1}
                            </span>
                            <span className="text-[10px] font-semibold truncate max-w-full leading-tight">
                              {ownerShort}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* PHASE B: PRIVATE ROLE REVEAL (Active picker inspects & confirms their unfolded chit) */}
              {isPrivateRoleRevealSubPhase && (
                <>
                  {isInspectingOwnChit ? (
                    <div
                      data-testid="phase-private-reveal-card"
                      style={{backgroundColor: 'rgba(20, 16, 28, 0.96)'}}
                      className="border-2 border-[#D9A441] rounded-2xl p-3 sm:p-3.5 shadow-2xl space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] text-[#F5EAD6]/75 border-b border-[#D9A441]/25 pb-1">
                        <span className="font-bold">
                          PRIVATE CHIT #{Number(gameState.pendingChitIndex) + 1}
                        </span>
                        <span className="font-mono font-bold text-[#F3CF7A]">
                          {isLocallyFolded
                            ? 'FOLDED FOR PRIVACY'
                            : 'SECRET ROLE REVEAL'}
                        </span>
                      </div>

                      {!isLocallyFolded &&
                      localSecret &&
                      localSecret.roundId === gameState.roundId ? (
                        <div className="flex items-center gap-3 text-left">
                          <img
                            src={
                              ASSETS_MANIFEST[
                                ROLE_INFO[localSecret.role].assetKey
                              ]
                            }
                            alt={ROLE_INFO[localSecret.role].title}
                            referrerPolicy="no-referrer"
                            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-[#D9A441] object-cover shadow-lg shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span
                                style={{
                                  fontFamily: THEME.fontDisplay,
                                  color: ROLE_INFO[localSecret.role].accent,
                                }}
                                className="text-lg sm:text-xl font-black tracking-wider">
                                {ROLE_INFO[localSecret.role].title}
                              </span>
                              <span className="text-xs font-bold text-[#F3CF7A]">
                                {ROLE_INFO[localSecret.role].subtitle}
                              </span>
                            </div>
                            <p className="text-xs text-[#F5EAD6]/85 leading-snug mt-0.5">
                              {ROLE_INFO[localSecret.role].description}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="py-2.5 text-center text-xs text-[#F3CF7A] font-semibold">
                          {isLocallyFolded
                            ? 'Chit folded shut for privacy. Tap Unfold Chit to inspect again.'
                            : 'Unfolding private royal seal...'}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsLocallyFolded((prev) => !prev);
                            gameAudio.playFootstepWood();
                          }}
                          className="min-h-[46px] px-3 py-2 rounded-xl bg-[#252030] hover:bg-[#322B40] border border-[#D9A441]/55 text-[#F5EAD6] font-bold text-xs tracking-wider cursor-pointer">
                          {isLocallyFolded ? 'Unfold Chit' : 'Fold Back'}
                        </button>
                        <button
                          type="button"
                          data-testid="confirm-chit-button"
                          onClick={() =>
                            sendAction({type: 'CONFIRM_CHIT', payload: {}})
                          }
                          className="min-h-[46px] px-4 py-2 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black text-xs tracking-wider cursor-pointer shadow-lg">
                          Confirm Role
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{backgroundColor: 'rgba(20, 16, 28, 0.94)'}}
                      className="rounded-2xl border border-[#D9A441]/45 px-4 py-3 text-center text-xs font-bold text-[#F3CF7A] shadow-xl">
                      {activePlayerName} is privately inspecting Chit #
                      {Number(gameState.pendingChitIndex) + 1}...
                    </div>
                  )}
                </>
              )}

              {/* PHASE C: POLICE DEDUCTION (Police identity + 4 eligible suspects + Guess submission control) */}
              {gameState.phase === 'DEDUCTION' && (
                <div
                  data-testid="phase-police-deduction-bar"
                  style={{backgroundColor: 'rgba(18, 15, 24, 0.95)'}}
                  className="rounded-2xl border-2 border-[#4A8FE7]/75 p-2.5 sm:p-3 shadow-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#8CC4FF] truncate">
                      Police: {resolvePlayerName(gameState.policePlayerId)}{' '}
                      {isMyTurn
                        ? '(You) — Select 1 Suspect'
                        : 'is investigating 4 suspects'}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDecisionsModal(true)}
                      className="shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg bg-[#231D2E] hover:bg-[#312840] border border-[#D9A441]/50 text-[11px] font-bold text-[#F3CF7A] cursor-pointer">
                      Royal Arbiter
                    </button>
                  </div>

                  {/* Four Eligible Suspects Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {eligibleSuspectChits.map((chit) => {
                      const isSelected = selectedSuspectIndex === chit.index;
                      const suspectName = chit.claimedByPlayerId
                        ? resolvePlayerName(chit.claimedByPlayerId)
                        : `Chit #${chit.index + 1}`;
                      return (
                        <button
                          key={chit.index}
                          type="button"
                          data-testid={`chit-slot-${chit.index}`}
                          disabled={!isMyTurn}
                          onClick={() => handleSelectChitIndex(chit.index)}
                          className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-all flex items-center justify-between gap-1 ${
                            isSelected
                              ? 'bg-[#5C1422] border-[#E0485A] text-white font-black shadow-md'
                              : isMyTurn
                                ? 'bg-[#1D1828] hover:bg-[#2A2338] border-[#D9A441]/45 text-[#F5EAD6] cursor-pointer'
                                : 'bg-[#15121D] border-[#D9A441]/20 text-[#F5EAD6]/70 cursor-default'
                          }`}>
                          <span className="text-xs font-bold truncate">
                            {suspectName}
                          </span>
                          <span className="text-[10px] font-mono text-[#F3CF7A] shrink-0">
                            #{chit.index + 1}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {canPoliceLockGuess && (
                    <button
                      type="button"
                      data-testid="accuse-suspect-button"
                      onClick={() => {
                        if (selectedSuspectIndex !== null) {
                          sendAction({
                            type: 'SUBMIT_GUESS',
                            payload: {suspectChitIndex: selectedSuspectIndex},
                          });
                        }
                      }}
                      className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-[#C53042] hover:bg-[#E0485A] text-white font-black text-xs sm:text-sm tracking-wider cursor-pointer shadow-lg">
                      Lock Guess: Accuse {selectedSuspectLabel}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =========================================================
         * 3. PHASE D: SYNCHRONIZED PUBLIC RESULT & UPDATED LEADERBOARD OVERLAY
         * ========================================================= */}
        {appScreen === 'PLAYING' &&
          gameState.phase === 'RESULT' &&
          gameState.roundResult && (
            <>
              {!showResultCard ? (
                <div className="absolute bottom-4 inset-x-0 px-4 flex items-center justify-center gap-2 pointer-events-none z-30 safe-bottom">
                  <button
                    type="button"
                    onClick={() => setShowResultCard(true)}
                    style={{backgroundColor: 'rgba(29, 25, 36, 0.95)'}}
                    className="pointer-events-auto min-h-[46px] px-5 py-2.5 rounded-xl border-2 border-[#D9A441] text-[#F3CF7A] font-black text-xs tracking-wider shadow-xl cursor-pointer">
                    Show Verdict & Leaderboard
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() =>
                        sendAction({type: 'FINISH_ROUND', payload: {}}, true)
                      }
                      className="pointer-events-auto min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black text-xs tracking-wider shadow-xl cursor-pointer">
                      {gameState.round >= gameState.maxRounds
                        ? 'View Final Podium'
                        : 'Next Round'}
                    </button>
                  )}
                </div>
              ) : (
                <div
                  style={{backgroundColor: 'rgba(10, 9, 13, 0.88)'}}
                  className="absolute inset-0 z-30 overflow-y-auto touch-auto p-2.5 sm:p-4 safe-top safe-bottom flex flex-col items-center">
                  <div className="m-auto w-full max-w-lg max-h-[calc(100dvh-28px)] overflow-y-auto bg-[#181520] border-2 border-[#D9A441]/75 rounded-2xl p-3.5 sm:p-5 shadow-2xl flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[#D9A441]/25 pb-2">
                      <h2
                        style={{fontFamily: THEME.fontDisplay}}
                        className={`text-base sm:text-xl font-black tracking-wider truncate ${
                          gameState.roundResult.policeCorrect
                            ? 'text-[#34D399]'
                            : 'text-[#FF7A8A]'
                        }`}>
                        {gameState.roundResult.policeCorrect
                          ? 'CORRECT! DONGA CAUGHT'
                          : 'WRONG! DONGA ESCAPED'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowResultCard(false)}
                        className="shrink-0 min-h-[38px] px-3 py-1 rounded-lg bg-[#262130] hover:bg-[#332C40] border border-[#D9A441]/35 text-xs font-bold text-[#F5EAD6] cursor-pointer">
                        Peek 3D Table
                      </button>
                    </div>

                    {/* Police Selection vs Actual Donga Highlight Cards */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-[#110F17] border border-[#4A8FE7]/45 rounded-xl p-2.5">
                        <div className="text-[11px] text-[#8CC4FF] font-bold">
                          Police&apos;s Pick
                        </div>
                        <div className="font-bold text-[#F5EAD6] truncate">
                          {gameState.roundResult.suspectedPlayerId
                            ? resolvePlayerName(
                                gameState.roundResult.suspectedPlayerId,
                              )
                            : `Chit #${gameState.roundResult.suspectedChitIndex + 1}`}
                        </div>
                      </div>
                      <div className="bg-[#110F17] border border-[#E0485A]/55 rounded-xl p-2.5">
                        <div className="text-[11px] text-[#FF8C9A] font-bold">
                          Actual Donga
                        </div>
                        <div className="font-bold text-[#F5EAD6] truncate">
                          {gameState.roundResult.dongaPlayerId
                            ? resolvePlayerName(
                                gameState.roundResult.dongaPlayerId,
                              )
                            : `Chit #${gameState.roundResult.dongaChitIndex + 1}`}
                        </div>
                      </div>
                    </div>

                    {/* All 5 Roles & Animated LC Coin Rewards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {gameState.chits.map((chit) => {
                        const role = chit.revealedRole || 'RAJA';
                        const meta = ROLE_INFO[role];
                        const earned =
                          gameState.roundResult?.chitPointsAwarded[
                            chit.index
                          ] ?? 0;
                        const ownerName = chit.claimedByPlayerId
                          ? resolvePlayerName(chit.claimedByPlayerId)
                          : `Chit #${chit.index + 1}`;
                        const isDonga = role === 'DONGA';
                        return (
                          <div
                            key={chit.index}
                            style={{borderColor: `${meta.accent}77`}}
                            className={`flex items-center justify-between gap-2 border rounded-xl px-2.5 py-2 ${
                              isDonga ? 'bg-[#261119]' : 'bg-[#121018]'
                            }`}>
                            <div className="flex items-center gap-2 min-w-0">
                              <img
                                src={ASSETS_MANIFEST[meta.assetKey]}
                                alt={meta.title}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-full shrink-0 object-cover border border-[#D9A441]/50"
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
                                    <span className="text-[10px] text-[#FF8C9A] font-bold">
                                      · Accused
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#F5EAD6]/90 truncate font-semibold">
                                  {ownerName}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 flex items-center gap-1 font-mono tabular-nums">
                              <img
                                src={ASSET_PATHS.lc_coin_emblem}
                                alt="LC"
                                className="w-4 h-4 object-contain"
                              />
                              <span
                                className={`text-xs font-black ${
                                  earned > 0
                                    ? 'text-[#F3CF7A]'
                                    : 'text-zinc-500'
                                }`}>
                                +{earned} LC
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Restored Updated 5-Player Leaderboard Section (Part 6 & Part 7) */}
                    <div className="bg-[#121018] border border-[#D9A441]/30 rounded-xl p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#F3CF7A] border-b border-[#D9A441]/20 pb-1">
                        <span>Updated Parlor Leaderboard</span>
                        <span className="font-mono">
                          Round {gameState.round}/{gameState.maxRounds}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5">
                        {sortedLeaderboard.map((entry, idx) => (
                          <div
                            key={entry.playerId}
                            className={`flex sm:flex-col items-center justify-between sm:justify-center px-2.5 py-1.5 rounded-lg border text-xs ${
                              idx === 0
                                ? 'bg-[#D9A441]/15 border-[#D9A441]/55 text-[#F3CF7A]'
                                : 'bg-[#171420] border-white/10 text-[#F5EAD6]/85'
                            }`}>
                            <span className="font-bold truncate max-w-[140px] sm:max-w-full">
                              #{idx + 1} {entry.name}
                            </span>
                            <span className="font-mono font-black text-[#F3CF7A]">
                              {entry.lc} LC
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {isHost ? (
                      <button
                        type="button"
                        data-testid="finish-round-button"
                        onClick={() =>
                          sendAction({type: 'FINISH_ROUND', payload: {}}, true)
                        }
                        className="w-full min-h-[48px] py-2.5 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] font-black text-xs sm:text-sm tracking-wider shadow-lg transition-colors cursor-pointer">
                        {gameState.round >= gameState.maxRounds
                          ? 'Finish Match & View Podium'
                          : 'Proceed to Next Round'}
                      </button>
                    ) : (
                      <p className="text-center text-xs text-[#F3CF7A] tracking-wider font-bold py-1">
                        Awaiting Host to proceed...
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

        {/* Gemini Decision-1 Royal Parlor Arbiter Modal */}
        <DecisionsArbiterModal
          isOpen={showDecisionsModal}
          onClose={() => setShowDecisionsModal(false)}
          gameState={gameState}
          resolvePlayerName={resolvePlayerName}
          onApplyRecommendedSuspect={(idx) => {
            setSelectedSuspectIndex(idx);
            setHoveredChitIndex(idx);
          }}
        />

        {/* Loading Indicator while assets preload */}
        {!areAssetsReady && (
          <div className="absolute bottom-3 right-3 z-50 bg-[#181520] border border-[#D9A441]/40 px-3 py-1.5 rounded-lg text-xs text-[#F3CF7A]">
            Preparing royal parlor assets...
          </div>
        )}

        {/* Multiplayer Lobby, Podium, Menu & Rules Overlays */}
        <MultiplayerOverlays
          appScreen={appScreen}
          gameState={gameState}
          players={players}
          myPlayerId={myPlayerId}
          isHost={isHost}
          lobbyId={lobbyId}
          roomError={roomError}
          isBusyRoomAction={isBusyRoomAction}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          onFillBots={fillEmptySeatsWithBots}
          onClearBots={clearBotSeats}
          onLeaveRoom={leaveRoom}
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
          showInGameMenu={showInGameMenu}
          setShowInGameMenu={setShowInGameMenu}
          showHowToPlay={showHowToPlay}
          setShowHowToPlay={setShowHowToPlay}
          showForfeitModal={showForfeitModal}
          setShowForfeitModal={setShowForfeitModal}
          gameTitle="CHITS"
          subtitle="5-Player Royal Parlor Deduction"
          showDemoBadge={false}
          howToPlayRules={CHITS_HOW_TO_PLAY_RULES}
          cameraPreset={cameraPreset}
          onSelectCameraPreset={setCameraPreset}
          onOpenRoyalArbiter={() => setShowDecisionsModal(true)}
          onOpenDeveloperAuth={() => setShowDevAuthModal(true)}
          isDeveloperMode={Boolean(devToken)}
        />
      </div>

      {/* =========================================================
       * PROTECTED DEVELOPER MODE & 8-SECTION DEVELOPER CONSOLE
       * Visible ONLY when authorized via /api/dev/authorize
       * ========================================================= */}
      <DeveloperConsole
        showAuthModal={showDevAuthModal}
        onCloseAuthModal={() => setShowDevAuthModal(false)}
        devToken={devToken}
        onAuthorized={(token) => setDevToken(token)}
        onExitDeveloperMode={handleExitDeveloperMode}
        lobbyId={lobbyId}
        myPlayerId={myPlayerId}
        isHost={isHost}
        players={players}
        gameState={gameState}
        networkStatus={networkStatus}
        resolvePlayerName={resolvePlayerName}
        onAdoptSandboxRoom={(data) => {
          adoptRoomSession(data);
          setAppScreen(
            data.gameState.status === 'PLAYING' ? 'PLAYING' : 'LOBBY',
          );
        }}
        onTriggerOutOfTurnDuplicateTest={() => {
          // Intentionally sends an out-of-turn or duplicate PICK_CHIT packet to verify server rejection
          if (sdk && lobbyId) {
            sdk.sendGameEvent({
              type: SyncEventType.INPUT_SYNC,
              gameId: GAME_ID,
              lobbyId,
              round: gameState.round,
              tick: gameState.tick,
              payload: JSON.stringify({
                senderId: 'out_of_turn_test_actor',
                action: {type: 'PICK_CHIT', payload: {chitIndex: 0}},
              }),
            });
          }
        }}
        perfMetrics={perfSnapshot}
        devicePreview={devicePreview}
        onSelectDevicePreview={setDevicePreview}
        deviceLandscape={deviceLandscape}
        onToggleDeviceLandscape={() => setDeviceLandscape((prev) => !prev)}
      />
    </div>
  );
}
