// tslint:disable
/* eslint-disable */
import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {THEME} from './constants';
import {Player} from './useMultiplayerLobby';
import {useModalDialog, useOverlayFocusNavigation} from './utils/helper';

function ModalDialog({
  children,
  className,
  debugHud,
}: {
  children: React.ReactNode;
  className: string;
  debugHud?: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fallbackTitleId = useId();
  const [titleId, setTitleId] = useState<string | undefined>(undefined);
  useModalDialog(dialogRef);
  useOverlayFocusNavigation(dialogRef, true);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const heading = dialog.querySelector<HTMLElement>(
      'h1, h2, h3, [role="heading"]',
    );
    if (heading && heading.textContent?.trim()) {
      if (!heading.id) {
        heading.id = fallbackTitleId;
      }
      setTitleId(heading.id);
    } else {
      setTitleId(undefined);
    }
  }, [fallbackTitleId]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-label={titleId ? undefined : 'Game dialog'}
      data-overlay-container=""
      data-playground-modal="true"
      className={`fixed inset-0 z-50 m-0 p-0 max-w-none max-h-none w-full h-full border-0 text-inherit backdrop:bg-transparent overflow-y-auto touch-auto ${className}`}>
      {debugHud}
      <div className="min-h-full w-full flex flex-col items-center p-2.5 sm:p-4">
        <div className="m-auto w-full flex flex-col items-center">
          {children}
        </div>
      </div>
    </dialog>
  );
}

interface CustomWindow extends Window {
  __PLAYGROUND_DEBUG__?: (show: boolean) => void;
}

export interface MultiplayerGameState {
  status: 'LOBBY' | 'PLAYING' | 'PODIUM';
  tick: number;
  round: number;
  maxRounds: number;
  activePlayerIds: string[];
  queue: string[];
  forfeitedPlayerIds?: string[];
  scores?: Record<string, number>;
  winnerId: string | null;
  standings: Record<string, number>;
  tournamentWinnerId?: string | null;
  isForfeit?: boolean;
  forfeiterId?: string | null;
  lcTotals?: Record<string, number>;
  [key: string]: any;
}

export interface MultiplayerOverlaysProps {
  appScreen: 'BOOT' | 'LOBBY' | 'PLAYING' | 'PODIUM';
  gameState: MultiplayerGameState;
  players: Player[];
  myPlayerId: string | null;
  isHost: boolean;
  networkStatus?: string;
  customRounds: number | null;
  defaultRounds: number;
  onSetCustomRounds: (
    rounds: number | ((prev: number | null) => number),
  ) => void;
  onCommenceTournament: () => void;
  onStartNextRound: () => void;
  onRestartTournament: () => void;
  onReturnToLobby?: () => void;
  onEndLobby: () => void;
  onForfeit: () => void;
  getPlayerName: (id: string | null | undefined) => string;

  // Optional Guest Display Name customization inside Lobby
  myDisplayName?: string;
  onUpdateDisplayName?: (name: string) => void;

  // Audio Controls (Strictly inside In-Game Menu)
  musicMuted?: boolean;
  onToggleMusic?: () => void;
  sfxMuted?: boolean;
  onToggleSfx?: () => void;

  // Modal Visibility State & Handlers
  showDebugHud?: boolean;
  setShowDebugHud?: React.Dispatch<React.SetStateAction<boolean>>;
  showInGameMenu?: boolean;
  setShowInGameMenu?: React.Dispatch<React.SetStateAction<boolean>>;
  showHowToPlay?: boolean;
  setShowHowToPlay?: React.Dispatch<React.SetStateAction<boolean>>;
  showForfeitModal?: boolean;
  setShowForfeitModal?: React.Dispatch<React.SetStateAction<boolean>>;

  // Performance & WebRTC HUD Metrics
  hudMetrics?: {
    fps?: number;
    lowFps?: number;
    jitter?: number;
    rtt?: number;
    packetLoss?: number;
    heapUsed?: number;
  };

  // Custom UI Text & Elements
  gameTitle?: string;
  subtitle?: string;
  showDemoBadge?: boolean;
  howToPlayRules?: string[];
  howToPlayContent?: React.ReactNode;
  forfeitModalText?: string;
  topBarRightContent?: React.ReactNode;
}

export function MultiplayerOverlays({
  appScreen,
  gameState,
  players,
  myPlayerId,
  isHost,
  networkStatus,
  customRounds,
  defaultRounds,
  onSetCustomRounds,
  onCommenceTournament,
  onStartNextRound,
  onRestartTournament,
  onReturnToLobby,
  onEndLobby,
  onForfeit,
  getPlayerName,
  myDisplayName,
  onUpdateDisplayName,
  musicMuted = false,
  onToggleMusic,
  sfxMuted = false,
  onToggleSfx,
  showDebugHud: controlledShowDebugHud,
  setShowDebugHud: controlledSetShowDebugHud,
  showInGameMenu: controlledShowInGameMenu,
  setShowInGameMenu: controlledSetShowInGameMenu,
  showHowToPlay: controlledShowHowToPlay,
  setShowHowToPlay: controlledSetShowHowToPlay,
  showForfeitModal: controlledShowForfeitModal,
  setShowForfeitModal: controlledSetShowForfeitModal,
  hudMetrics,
  gameTitle,
  subtitle,
  showDemoBadge = true,
  howToPlayRules,
  howToPlayContent,
  forfeitModalText,
  topBarRightContent,
}: MultiplayerOverlaysProps) {
  const [internalShowDebugHud, setInternalShowDebugHud] = useState(false);
  const [internalShowInGameMenu, setInternalShowInGameMenu] = useState(false);
  const [internalShowHowToPlay, setInternalShowHowToPlay] = useState(false);
  const [internalShowForfeitModal, setInternalShowForfeitModal] =
    useState(false);

  const [nameInput, setNameInput] = useState(myDisplayName || '');
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (myDisplayName && !nameInput) {
      setNameInput(myDisplayName);
    }
  }, [myDisplayName, nameInput]);

  const showDebugHud =
    controlledShowDebugHud !== undefined
      ? controlledShowDebugHud
      : internalShowDebugHud;
  const setShowDebugHud = controlledSetShowDebugHud || setInternalShowDebugHud;

  const showInGameMenu =
    controlledShowInGameMenu !== undefined
      ? controlledShowInGameMenu
      : internalShowInGameMenu;
  const setShowInGameMenu =
    controlledSetShowInGameMenu || setInternalShowInGameMenu;

  const showHowToPlay =
    controlledShowHowToPlay !== undefined
      ? controlledShowHowToPlay
      : internalShowHowToPlay;
  const setShowHowToPlay =
    controlledSetShowHowToPlay || setInternalShowHowToPlay;

  const showForfeitModal =
    controlledShowForfeitModal !== undefined
      ? controlledShowForfeitModal
      : internalShowForfeitModal;
  const setShowForfeitModal =
    controlledSetShowForfeitModal || setInternalShowForfeitModal;

  useEffect(() => {
    if (appScreen !== 'PLAYING') {
      setShowInGameMenu(false);
      setShowForfeitModal(false);
    }
  }, [appScreen, setShowInGameMenu, setShowForfeitModal]);

  useEffect(() => {
    if (controlledSetShowDebugHud) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        setShowDebugHud((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [controlledSetShowDebugHud, setShowDebugHud]);

  useEffect(() => {
    (window as CustomWindow).__PLAYGROUND_DEBUG__ = (show: boolean) => {
      setShowDebugHud(show);
    };
  }, [setShowDebugHud]);

  const effectiveRounds = customRounds !== null ? customRounds : defaultRounds;

  const isForfeited =
    !!myPlayerId &&
    ((gameState.isForfeit && gameState.forfeiterId === myPlayerId) ||
      !!gameState.forfeitedPlayerIds?.includes(myPlayerId));

  const isSpectating =
    appScreen === 'PLAYING' &&
    gameState.status === 'PLAYING' &&
    !!myPlayerId &&
    !gameState.activePlayerIds.includes(myPlayerId);

  const activeModal = showForfeitModal
    ? 'FORFEIT'
    : showHowToPlay
      ? 'HOW_TO_PLAY'
      : showInGameMenu
        ? 'MENU'
        : appScreen === 'PODIUM'
          ? 'PODIUM'
          : appScreen === 'LOBBY'
            ? 'LOBBY'
            : null;

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameError('Enter a non-empty display name.');
      return;
    }
    setNameError(null);
    onUpdateDisplayName?.(trimmed.slice(0, 18));
  };

  const debugHudNode = showDebugHud ? (
    <div
      style={{
        position: 'fixed',
        top: '10px',
        left: '10px',
        backgroundColor: 'rgba(18, 17, 22, 0.92)',
        color: '#F3CF7A',
        padding: '10px',
        borderRadius: '8px',
        fontFamily: 'monospace',
        fontSize: '12px',
        zIndex: 9999,
        pointerEvents: 'none',
        border: '1px solid #D9A441',
        boxShadow: '0 0 12px rgba(217, 164, 65, 0.35)',
      }}>
      <div style={{fontWeight: 'bold', marginBottom: '5px'}}>DEBUG HUD</div>
      <div>
        FPS: {hudMetrics?.fps ?? 0} (1% low: {hudMetrics?.lowFps ?? 0})
      </div>
      <div>Jitter: {hudMetrics?.jitter ?? 0} ms</div>
      <div>Heap: {hudMetrics?.heapUsed ?? 0} MB</div>
      <div style={{margin: '5px 0', borderTop: '1px solid #443722'}} />
      <div>RTT: {hudMetrics?.rtt ?? 0} ms</div>
      <div>Loss: {hudMetrics?.packetLoss ?? 0}%</div>
    </div>
  ) : null;

  return (
    <>
      {/* ==========================================
       * 1 & 2. TOP BAR (NETWORK STATUS + DEMO BADGE + FORFEIT / MENU)
       * ========================================== */}
      {(networkStatus || appScreen === 'PLAYING') && (
        <div className="absolute top-2 inset-x-0 pl-2.5 sm:pl-4 pr-3 sm:pr-6 flex items-center justify-between gap-2 z-50 pointer-events-none">
          <div
            data-multiplayer-overlay="top-left"
            className="min-w-0 flex items-center gap-1.5">
            {showDemoBadge && (
              <span className="shrink-0 bg-[#231B12]/90 border border-[#D9A441]/60 text-[#F3CF7A] px-2 py-1 rounded-full text-[10px] font-bold tracking-[0.18em] uppercase shadow">
                DEMO
              </span>
            )}
            {networkStatus && (
              <div className="min-w-0 max-w-[160px] sm:max-w-xs flex items-center gap-1.5 bg-[#121116]/80 backdrop-blur-md px-2.5 py-1 rounded-full border border-[#D9A441]/30 text-xs text-[#F5EAD6]/80">
                <span
                  className={`shrink-0 w-2 h-2 rounded-full ${
                    networkStatus === 'Connected' ||
                    networkStatus.startsWith('CONNECTED')
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                      : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span className="truncate font-mono text-[10px] tracking-wider uppercase font-bold">
                  {networkStatus}
                </span>
              </div>
            )}
          </div>

          {appScreen === 'PLAYING' && (
            <div
              data-multiplayer-overlay="top-right"
              className="shrink-0 flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
              {topBarRightContent}

              {gameState.activePlayerIds.includes(myPlayerId || '') && (
                <button
                  onClick={() => setShowForfeitModal(true)}
                  className="min-h-[48px] bg-[#3B131B]/90 hover:bg-[#521A26] border border-[#E0485A]/60 text-[#FFD5DB] px-3 sm:px-3.5 py-2 rounded-full text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer shadow-lg backdrop-blur-md flex items-center gap-1.5">
                  <span className="max-[400px]:hidden">Forfeit</span>
                  <span className="min-[401px]:hidden">Quit</span>
                </button>
              )}

              <button
                aria-label="Game Menu"
                onClick={() => setShowInGameMenu(true)}
                className="min-w-[48px] min-h-[48px] w-12 h-12 bg-[#1A161F]/90 hover:bg-[#2A2332] border border-[#D9A441]/60 text-[#F5EAD6] rounded-full flex items-center justify-center text-lg font-bold transition-all active:scale-95 cursor-pointer shadow-lg backdrop-blur-md">
                ≡
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==========================================
       * 3. LOBBY SCREEN OVERLAY
       * ========================================== */}
      {appScreen === 'LOBBY' && !showHowToPlay && (
        <ModalDialog
          className="bg-[#0B0A0F]/85 backdrop-blur-md animate-in fade-in duration-200"
          debugHud={activeModal === 'LOBBY' ? debugHudNode : null}>
          <div className="bg-gradient-to-b from-[#1C1822] to-[#131118] border-2 border-[#D9A441]/60 p-4 sm:p-5 [@media(max-height:450px)]:p-3 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col gap-2.5 [@media(max-height:450px)]:gap-1.5">
            <div className="flex flex-col items-center gap-0.5">
              <div className="flex items-center justify-center gap-2">
                {showDemoBadge && (
                  <span className="bg-[#2D2111] border border-[#D9A441]/70 text-[#F3CF7A] px-2 py-0.5 rounded-full text-[10px] font-bold tracking-[0.2em] uppercase">
                    DEMO
                  </span>
                )}
                <h1
                  style={{fontFamily: THEME.fontDisplay}}
                  className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl font-black tracking-[0.18em] uppercase text-[#F3CF7A] leading-tight">
                  {gameTitle || 'CHITS'}
                </h1>
              </div>
              <p className="text-[11px] sm:text-xs text-[#F5EAD6]/70 tracking-widest uppercase [@media(max-height:450px)]:hidden">
                {subtitle || 'Unfold Chits • Catch the Donga'}
              </p>
            </div>

            {/* Primary CTA placed prominently so it is always reachable on short screens */}
            {isForfeited && gameState.status === 'PODIUM' ? (
              <p className="text-xs text-[#FF8C9A] tracking-widest uppercase font-bold animate-pulse">
                You forfeited this match. Spectating next round...
              </p>
            ) : isHost ? (
              <div className="grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
                <button
                  data-testid="start-button"
                  disabled={players.length < 2}
                  onClick={
                    gameState.round > 1
                      ? onStartNextRound
                      : onCommenceTournament
                  }
                  className={`w-full min-h-[48px] py-2.5 px-4 rounded-xl font-black uppercase tracking-widest text-sm transition-all shadow-lg ${
                    players.length >= 2
                      ? 'bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] active:scale-95 cursor-pointer'
                      : 'bg-[#25212C] text-[#9A8E7A] cursor-not-allowed border border-[#D9A441]/25'
                  }`}>
                  {players.length >= 2
                    ? gameState.round > 1
                      ? `Start Round ${gameState.round}`
                      : 'Deal Folded Chits'
                    : 'Waiting for Players...'}
                </button>
                <button
                  onClick={() => setShowHowToPlay(true)}
                  className="w-full min-h-[48px] py-2 px-3 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/40 text-[#F5EAD6] text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  How to Play & Roles
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-[#F3CF7A] tracking-widest uppercase animate-pulse font-semibold">
                  {gameState.round > 1
                    ? `Awaiting Host to deal Round ${gameState.round}...`
                    : 'Awaiting Host to deal the chits...'}
                </p>
                <button
                  onClick={() => setShowHowToPlay(true)}
                  className="w-full min-h-[48px] py-2 px-3 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/40 text-[#F5EAD6] text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  How to Play & Roles
                </button>
              </div>
            )}

            {/* Guest Display Name Entry */}
            {onUpdateDisplayName && (
              <div className="bg-black/35 border border-[#D9A441]/25 p-2 rounded-xl text-left space-y-1">
                <label
                  htmlFor="guest-display-name"
                  className="block text-[10px] uppercase font-bold text-[#F3CF7A]/85 tracking-wider">
                  Your Parlor Name
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="guest-display-name"
                    type="text"
                    maxLength={18}
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveName();
                    }}
                    placeholder="Enter guest name..."
                    className="flex-1 min-w-0 min-h-[40px] bg-[#121017] border border-[#D9A441]/40 rounded-lg px-2.5 py-1 text-xs text-[#F5EAD6] placeholder-[#9A8E7A]/60 focus:outline-none focus:border-[#F3CF7A]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveName}
                    className="shrink-0 min-h-[40px] px-3 rounded-lg bg-[#2E2416] hover:bg-[#3F311D] border border-[#D9A441]/60 text-[#F3CF7A] text-[11px] font-bold uppercase tracking-wider cursor-pointer active:scale-95">
                    Set
                  </button>
                </div>
                {nameError && (
                  <p className="text-[10px] text-[#FF8C9A] font-semibold">
                    {nameError}
                  </p>
                )}
              </div>
            )}

            {/* Player Roster */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#F5EAD6]/65 tracking-wider">
                <span>Parlor Table ({players.length} Connected)</span>
                <span className="text-[#D9A441]">5 Secret Chits</span>
              </div>
              <div className="flex flex-col gap-1 max-h-28 [@media(max-height:450px)]:max-h-20 overflow-y-auto">
                {players.map((p, idx) => (
                  <div
                    key={p.playerId}
                    className="flex justify-between items-center bg-[#211D28]/90 border border-[#D9A441]/25 px-3 py-1.5 rounded-xl">
                    <span className="text-xs sm:text-sm font-bold text-[#F5EAD6] truncate">
                      {getPlayerName(p.playerId)}{' '}
                      {p.playerId === myPlayerId && (
                        <span className="text-[#F3CF7A]">(You)</span>
                      )}
                    </span>
                    <span className="text-[10px] font-mono font-bold bg-[#2D2212] text-[#F3CF7A] border border-[#D9A441]/40 px-2 py-0.5 rounded">
                      {idx === 0 ? 'HOST' : `P${idx + 1}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Tournament Rounds Configuration */}
            <div className="bg-black/30 border border-[#D9A441]/25 px-3 py-1.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] uppercase font-bold text-[#F5EAD6]/70 tracking-wider">
                Match Rounds
              </div>
              {isHost ? (
                <div className="flex items-center justify-center gap-2">
                  <button
                    aria-label="Decrease rounds"
                    onClick={() =>
                      onSetCustomRounds((prev) =>
                        Math.max(1, (prev !== null ? prev : defaultRounds) - 1),
                      )
                    }
                    className="shrink-0 min-w-[48px] min-h-[48px] w-12 h-12 rounded-lg bg-[#241F2B] hover:bg-[#352E3F] border border-[#D9A441]/40 text-[#F5EAD6] font-bold transition-all active:scale-95 cursor-pointer">
                    -
                  </button>
                  <span className="text-sm font-mono font-black text-[#F3CF7A] min-w-[74px]">
                    {effectiveRounds}{' '}
                    {effectiveRounds === 1 ? 'Round' : 'Rounds'}
                  </span>
                  <button
                    aria-label="Increase rounds"
                    onClick={() =>
                      onSetCustomRounds((prev) =>
                        Math.min(
                          10,
                          (prev !== null ? prev : defaultRounds) + 1,
                        ),
                      )
                    }
                    className="shrink-0 min-w-[48px] min-h-[48px] w-12 h-12 rounded-lg bg-[#241F2B] hover:bg-[#352E3F] border border-[#D9A441]/40 text-[#F5EAD6] font-bold transition-all active:scale-95 cursor-pointer">
                    +
                  </button>
                </div>
              ) : (
                <div className="text-sm font-mono font-black text-[#F3CF7A]">
                  {effectiveRounds} {effectiveRounds === 1 ? 'Round' : 'Rounds'}
                </div>
              )}
            </div>
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 4. PODIUM SCREEN OVERLAY
       * ========================================== */}
      {appScreen === 'PODIUM' && (
        <ModalDialog
          className="bg-[#0B0A0F]/88 backdrop-blur-md animate-in fade-in duration-200"
          debugHud={activeModal === 'PODIUM' ? debugHudNode : null}>
          {gameState.tournamentWinnerId ? (
            <div className="bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#D9A441]/70 p-4 sm:p-5 [@media(max-height:450px)]:p-3 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-2.5 [@media(max-height:450px)]:gap-1.5">
              <div>
                <h2
                  style={{fontFamily: THEME.fontDisplay}}
                  className="text-xl sm:text-2xl font-black text-[#F3CF7A] tracking-widest uppercase">
                  Parlor Match Complete
                </h2>
                <p className="text-[10px] sm:text-xs text-[#F5EAD6]/65 tracking-widest uppercase">
                  Final LC Points & Round Standings
                </p>
              </div>

              <div className="flex flex-col items-center bg-black/40 border border-[#D9A441]/40 p-2.5 rounded-xl">
                {gameState.tournamentWinnerId === 'TIE' ? (
                  <>
                    <span className="text-[10px] text-[#F5EAD6]/70 tracking-wider uppercase font-bold">
                      Match Result
                    </span>
                    <span
                      style={{fontFamily: THEME.fontDisplay}}
                      className="text-lg font-black text-[#F5EAD6]">
                      Honors Shared — Tie!
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] text-[#F3CF7A] tracking-wider uppercase font-bold">
                      Grand Champion
                    </span>
                    <span
                      style={{fontFamily: THEME.fontDisplay}}
                      className="text-lg sm:text-xl font-black text-[#F5EAD6] truncate max-w-[280px]">
                      {getPlayerName(gameState.tournamentWinnerId ?? null)}
                    </span>
                  </>
                )}
              </div>

              <div className="text-left bg-black/25 border border-[#D9A441]/25 p-2.5 rounded-xl">
                <h3 className="text-[10px] text-[#F3CF7A]/80 uppercase tracking-wider mb-1.5 border-b border-[#D9A441]/20 pb-1 font-bold">
                  Match Standings
                </h3>
                <div className="flex flex-col gap-1.5 max-h-32 [@media(max-height:450px)]:max-h-20 overflow-y-auto">
                  {Object.entries(gameState.standings)
                    .sort(([idA, winsA], [idB, winsB]) => {
                      const lcA = gameState.lcTotals?.[idA] ?? 0;
                      const lcB = gameState.lcTotals?.[idB] ?? 0;
                      return lcB - lcA || winsB - winsA;
                    })
                    .map(([playerId, wins], idx) => {
                      const lcPts = gameState.lcTotals?.[playerId] ?? 0;
                      const isFirst = idx === 0 && (lcPts > 0 || wins > 0);
                      return (
                        <div
                          key={playerId}
                          className={`flex justify-between items-center px-2.5 py-1.5 rounded-lg border ${
                            isFirst
                              ? 'bg-[#D9A441]/15 border-[#D9A441]/50 text-[#F3CF7A]'
                              : 'bg-black/40 border-zinc-800 text-[#F5EAD6]/85'
                          }`}>
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-xs font-mono font-bold w-5">
                              #{idx + 1}
                            </span>
                            <span className="text-xs sm:text-sm truncate font-bold">
                              {getPlayerName(playerId)}
                            </span>
                          </div>
                          <span className="text-xs font-black font-mono shrink-0">
                            {lcPts} LC · {wins}W
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>

              {isHost ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={onRestartTournament}
                    className="w-full min-h-[48px] py-2.5 bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] font-black uppercase rounded-xl transition-all active:scale-95 text-xs tracking-wider cursor-pointer">
                    Fresh Game
                  </button>
                  <button
                    onClick={onEndLobby}
                    className="w-full min-h-[48px] py-2.5 bg-[#3B131B] hover:bg-[#521A26] border border-[#E0485A]/60 text-[#FFD5DB] font-bold uppercase rounded-xl transition-all active:scale-95 text-xs tracking-wider cursor-pointer">
                    Close Room
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[#F3CF7A] tracking-widest uppercase animate-pulse">
                  Awaiting Host to start a fresh game...
                </p>
              )}
            </div>
          ) : (
            <div className="bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#D9A441]/60 p-4 sm:p-5 [@media(max-height:450px)]:p-3 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-2.5 [@media(max-height:450px)]:gap-1.5">
              <h2
                style={{fontFamily: THEME.fontDisplay}}
                className="text-xl sm:text-2xl font-black text-[#F3CF7A] tracking-widest uppercase">
                Round Complete
              </h2>

              <div className="flex flex-col items-center bg-black/40 border border-[#D9A441]/30 p-2.5 rounded-xl">
                {gameState.winnerId && gameState.winnerId !== 'DRAW' ? (
                  <>
                    <span className="text-[10px] text-[#F3CF7A] tracking-wider uppercase font-bold">
                      Top Round Earner {gameState.isForfeit && '(By Forfeit)'}
                    </span>
                    <span
                      style={{fontFamily: THEME.fontDisplay}}
                      className="text-lg font-bold truncate text-[#F5EAD6]">
                      {getPlayerName(gameState.winnerId)}
                    </span>
                  </>
                ) : gameState.isForfeit && gameState.forfeiterId ? (
                  <>
                    <span className="text-[10px] text-[#FF8C9A] tracking-wider uppercase font-bold">
                      Round Forfeited
                    </span>
                    <span className="text-base font-bold truncate text-[#F5EAD6]">
                      {getPlayerName(gameState.forfeiterId)} Forfeited
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] text-[#F5EAD6]/70 tracking-wider uppercase font-bold">
                      Round Result
                    </span>
                    <span className="text-base font-bold truncate text-[#F5EAD6]">
                      Evenly Matched Round
                    </span>
                  </>
                )}
              </div>

              <div className="bg-black/30 border border-[#D9A441]/25 rounded-xl p-2">
                <div className="text-[10px] text-[#F5EAD6]/65 uppercase tracking-widest mb-0.5 font-bold">
                  Next Round ({gameState.round} of {gameState.maxRounds})
                </div>
                <div className="text-xs sm:text-sm text-[#F3CF7A] font-bold">
                  {gameState.activePlayerIds.length >= 2
                    ? `${gameState.activePlayerIds.length} Players Ready for Fresh Chits`
                    : 'Awaiting players...'}
                </div>
              </div>

              {isHost ? (
                <button
                  onClick={onStartNextRound}
                  className="w-full min-h-[48px] py-3 bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] font-black uppercase rounded-xl transition-all active:scale-95 text-xs tracking-widest cursor-pointer">
                  Deal Next Round
                </button>
              ) : (
                <p className="text-xs text-[#F3CF7A] tracking-widest uppercase animate-pulse">
                  Awaiting Host to deal next round...
                </p>
              )}
            </div>
          )}
        </ModalDialog>
      )}

      {/* ==========================================
       * 5. SPECTATOR BANNER
       * ========================================== */}
      {isSpectating && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-[#2D2111]/90 border border-[#D9A441]/60 text-[#F3CF7A] px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest pointer-events-none z-40 backdrop-blur-md">
          {isForfeited && gameState.status === 'PLAYING'
            ? 'Spectating (Forfeited)'
            : 'Spectating (In Queue)'}
        </div>
      )}

      {/* ==========================================
       * 6. IN-GAME MENU MODAL (Music & SFX toggles strictly here)
       * ========================================== */}
      {showInGameMenu && !showHowToPlay && !showForfeitModal && (
        <ModalDialog
          className="bg-black/82 backdrop-blur-md animate-in fade-in duration-150"
          debugHud={activeModal === 'MENU' ? debugHudNode : null}>
          <div className="bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#D9A441]/60 p-4 sm:p-5 [@media(max-height:450px)]:p-3 rounded-2xl w-full max-w-sm max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-2.5 [@media(max-height:450px)]:gap-1.5">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#F3CF7A] uppercase tracking-widest border-b border-[#D9A441]/25 pb-1.5">
              Game Menu
            </h3>

            {/* Primary CTA: ONLY Resume is full-width */}
            <button
              onClick={() => setShowInGameMenu(false)}
              className="w-full min-h-[48px] py-2.5 bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] font-black uppercase rounded-xl text-xs tracking-widest transition-all active:scale-95 cursor-pointer">
              Resume Game
            </button>

            {/* Secondary Controls in compact 2-column grid */}
            <div className="w-full grid grid-cols-2 gap-2 [@media(max-height:450px)]:gap-1.5">
              {onToggleMusic && (
                <button
                  onClick={onToggleMusic}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/40 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  Music: {musicMuted ? 'Off' : 'On'}
                </button>
              )}

              {onToggleSfx && (
                <button
                  onClick={onToggleSfx}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/40 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  SFX: {sfxMuted ? 'Off' : 'On'}
                </button>
              )}

              <button
                onClick={() => setShowHowToPlay(true)}
                className="w-full min-h-[48px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/30 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                How to Play
              </button>

              <button
                onClick={() => {
                  setShowDebugHud((prev) => !prev);
                  setShowInGameMenu(false);
                }}
                className="w-full min-h-[48px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/30 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                {showDebugHud ? 'Hide Debug' : 'Debug HUD'}
              </button>

              {gameState.activePlayerIds.includes(myPlayerId || '') && (
                <button
                  onClick={() => {
                    setShowInGameMenu(false);
                    setShowForfeitModal(true);
                  }}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#3B131B] hover:bg-[#521A26] text-[#FFD5DB] border border-[#E0485A]/60 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  Forfeit Round
                </button>
              )}

              {isHost && (
                <button
                  onClick={() => {
                    setShowInGameMenu(false);
                    onRestartTournament();
                  }}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#2C2314] hover:bg-[#3C301B] text-[#F3CF7A] border border-[#D9A441]/50 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  Fresh Game
                </button>
              )}

              {isHost && onReturnToLobby && (
                <button
                  onClick={() => {
                    setShowInGameMenu(false);
                    onReturnToLobby();
                  }}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/30 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  Lobby
                </button>
              )}

              {isHost && (
                <button
                  onClick={() => {
                    setShowInGameMenu(false);
                    onEndLobby();
                  }}
                  className="w-full min-h-[48px] px-2 py-2 bg-[#3B131B] hover:bg-[#521A26] text-[#FFD5DB] border border-[#E0485A]/60 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 cursor-pointer">
                  End Room
                </button>
              )}
            </div>
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 7. HOW TO PLAY MODAL
       * ========================================== */}
      {showHowToPlay && (
        <ModalDialog
          className="bg-black/92 backdrop-blur-md animate-in fade-in duration-150"
          debugHud={activeModal === 'HOW_TO_PLAY' ? debugHudNode : null}>
          <div className="bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#D9A441]/60 p-4 sm:p-5 [@media(max-height:450px)]:p-3 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-left shadow-2xl flex flex-col gap-2.5">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#F3CF7A] uppercase tracking-widest border-b border-[#D9A441]/25 pb-1.5">
              How to Play Chits
            </h3>
            {howToPlayContent || (
              <div className="text-xs text-[#F5EAD6]/90 space-y-2 max-h-48 sm:max-h-64 overflow-y-auto pr-1">
                {howToPlayRules && howToPlayRules.length > 0 ? (
                  howToPlayRules.map((rule, idx) => <p key={idx}>• {rule}</p>)
                ) : (
                  <>
                    <p>
                      • Five folded chits hold Raja, Rani, Mantri, Police, and
                      Donga.
                    </p>
                    <p>
                      • Take turns tapping a chit to unfold it privately, fold
                      it back if needed, and confirm.
                    </p>
                    <p>
                      • Police is publicly revealed and gets ONE locked guess to
                      catch the Donga!
                    </p>
                  </>
                )}
              </div>
            )}
            <button
              onClick={() => setShowHowToPlay(false)}
              className="w-full min-h-[48px] py-2.5 bg-gradient-to-r from-[#D9A441] via-[#F3CF7A] to-[#D9A441] hover:brightness-110 text-[#1B130A] font-black uppercase rounded-xl text-xs tracking-widest transition-all cursor-pointer">
              Close
            </button>
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 8. FORFEIT CONFIRMATION MODAL
       * ========================================== */}
      {showForfeitModal && (
        <ModalDialog
          className="bg-black/92 backdrop-blur-md animate-in fade-in duration-150"
          debugHud={activeModal === 'FORFEIT' ? debugHudNode : null}>
          <div className="bg-gradient-to-b from-[#1E1924] to-[#131118] border-2 border-[#E0485A]/60 p-4 sm:p-5 rounded-2xl w-full max-w-sm max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl space-y-3">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#FF8C9A] uppercase tracking-wider">
              Forfeit Round?
            </h3>
            <p className="text-xs text-[#F5EAD6]/85">
              {forfeitModalText ||
                'Are you sure you want to forfeit this round? You will rotate to the queue and can join the next round.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowForfeitModal(false)}
                className="flex-1 min-h-[48px] py-2.5 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] font-bold uppercase rounded-xl text-xs tracking-wider transition-all cursor-pointer">
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowForfeitModal(false);
                  onForfeit();
                }}
                className="flex-1 min-h-[48px] py-2.5 bg-[#C53042] hover:bg-[#DF3B50] text-white font-bold uppercase rounded-xl text-xs tracking-wider transition-all cursor-pointer">
                Forfeit
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 9. DEBUG / PERFORMANCE HUD
       * ========================================== */}
      {!activeModal && debugHudNode}
    </>
  );
}
