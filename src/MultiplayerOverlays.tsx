import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {STRICT_PLAYER_COUNT, THEME} from './constants';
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
  lobbyId?: string | null;
  networkStatus?: string;
  roomError?: string | null;
  isBusyRoomAction?: boolean;
  onCreateRoom?: (
    displayName: string,
    autoFillBots?: boolean,
  ) => Promise<{ok: boolean; roomCode?: string; error?: string}>;
  onJoinRoom?: (
    displayName: string,
    roomCode: string,
  ) => Promise<{ok: boolean; roomCode?: string; error?: string}>;
  onFillBots?: () => Promise<void>;
  onClearBots?: () => Promise<void>;
  onLeaveRoom?: () => void;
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

  myDisplayName?: string;
  onUpdateDisplayName?: (name: string) => void;

  musicMuted?: boolean;
  onToggleMusic?: () => void;
  sfxMuted?: boolean;
  onToggleSfx?: () => void;

  showDebugHud?: boolean;
  setShowDebugHud?: React.Dispatch<React.SetStateAction<boolean>>;
  showInGameMenu?: boolean;
  setShowInGameMenu?: React.Dispatch<React.SetStateAction<boolean>>;
  showHowToPlay?: boolean;
  setShowHowToPlay?: React.Dispatch<React.SetStateAction<boolean>>;
  showForfeitModal?: boolean;
  setShowForfeitModal?: React.Dispatch<React.SetStateAction<boolean>>;

  hudMetrics?: {
    fps?: number;
    lowFps?: number;
    jitter?: number;
    rtt?: number;
    packetLoss?: number;
    heapUsed?: number;
  };

  gameTitle?: string;
  subtitle?: string;
  showDemoBadge?: boolean;
  howToPlayRules?: string[];
  howToPlayContent?: React.ReactNode;
  forfeitModalText?: string;
  topBarRightContent?: React.ReactNode;
  cameraPreset?: 'angled' | 'overview' | 'closeup';
  onSelectCameraPreset?: (preset: 'angled' | 'overview' | 'closeup') => void;
  onOpenRoyalArbiter?: () => void;
  onOpenDeveloperAuth?: () => void;
  isDeveloperMode?: boolean;
}

export function MultiplayerOverlays({
  appScreen,
  gameState,
  players,
  myPlayerId,
  isHost,
  lobbyId,
  roomError,
  isBusyRoomAction = false,
  onCreateRoom,
  onJoinRoom,
  onFillBots,
  onClearBots,
  onLeaveRoom,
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
  showInGameMenu: controlledShowInGameMenu,
  setShowInGameMenu: controlledSetShowInGameMenu,
  showHowToPlay: controlledShowHowToPlay,
  setShowHowToPlay: controlledSetShowHowToPlay,
  showForfeitModal: controlledShowForfeitModal,
  setShowForfeitModal: controlledSetShowForfeitModal,
  gameTitle,
  subtitle,
  howToPlayRules,
  howToPlayContent,
  forfeitModalText,
  cameraPreset = 'angled',
  onSelectCameraPreset,
  onOpenRoyalArbiter,
  onOpenDeveloperAuth,
  isDeveloperMode = false,
}: MultiplayerOverlaysProps) {
  const [internalShowInGameMenu, setInternalShowInGameMenu] = useState(false);
  const [internalShowHowToPlay, setInternalShowHowToPlay] = useState(false);
  const [internalShowForfeitModal, setInternalShowForfeitModal] =
    useState(false);

  const [nameInput, setNameInput] = useState(myDisplayName || '');
  const [joinCodeInput, setJoinCodeInput] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').trim().toUpperCase();
    }
    return '';
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (myDisplayName && !nameInput) {
      setNameInput(myDisplayName);
    }
  }, [myDisplayName, nameInput]);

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

  const effectiveRounds = customRounds !== null ? customRounds : defaultRounds;
  const isStrictFiveReady = players.length === STRICT_PLAYER_COUNT;
  const hasBots = players.some((p) => p.isBot);

  const isForfeited =
    !!myPlayerId &&
    ((gameState.isForfeit && gameState.forfeiterId === myPlayerId) ||
      !!gameState.forfeitedPlayerIds?.includes(myPlayerId));

  const isSpectating =
    appScreen === 'PLAYING' &&
    gameState.status === 'PLAYING' &&
    !!myPlayerId &&
    !gameState.activePlayerIds.includes(myPlayerId);

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameError('Enter a non-empty display name.');
      return;
    }
    setNameError(null);
    onUpdateDisplayName?.(trimmed.slice(0, 18));
  };

  const handleCreateRoomClick = async (autoFillBots = false) => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameError('Please enter your non-empty parlor display name first.');
      return;
    }
    setNameError(null);
    await onCreateRoom?.(trimmed.slice(0, 18), autoFillBots);
  };

  const handleJoinRoomClick = async () => {
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setNameError('Please enter your non-empty parlor display name first.');
      return;
    }
    const trimmedCode = joinCodeInput.trim().toUpperCase();
    if (!trimmedCode) {
      setNameError('Enter the exact 6-character room code.');
      return;
    }
    setNameError(null);
    await onJoinRoom?.(trimmedName.slice(0, 18), trimmedCode);
  };

  const handleCopyCode = async () => {
    if (!lobbyId) return;
    try {
      await navigator.clipboard.writeText(lobbyId);
      setCopyFeedback('Room code copied');
    } catch {
      setCopyFeedback(`Code: ${lobbyId}`);
    }
    window.setTimeout(() => setCopyFeedback(null), 2200);
  };

  const handleCopyInviteLink = async () => {
    if (!lobbyId || typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(lobbyId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopyFeedback('Invite link copied');
    } catch {
      setCopyFeedback(url);
    }
    window.setTimeout(() => setCopyFeedback(null), 2400);
  };

  return (
    <>
      {/* ==========================================
       * 3. STRICT 5-PLAYER LOBBY & ROOM CODE OVERLAY
       * ========================================== */}
      {appScreen === 'LOBBY' && !showHowToPlay && (
        <ModalDialog className="bg-[#0B0A0F]/92">
          <div className="bg-[#181520] border-2 border-[#D9A441]/65 p-4 sm:p-5 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col gap-3">
            <div className="flex flex-col items-center gap-0.5">
              <h1
                style={{fontFamily: THEME.fontDisplay}}
                className="text-2xl sm:text-3xl font-black tracking-[0.14em] text-[#F3CF7A] leading-tight">
                {gameTitle || 'CHITS'}
              </h1>
              <p className="text-xs text-[#F5EAD6]/70 tracking-wider">
                {subtitle || '5-Player Royal Parlor Deduction'}
              </p>
            </div>

            {!lobbyId ? (
              /* ==================================================
               * ROOM ENTRY GATE: Guest Name + Create or Join by Code
               * ================================================== */
              <div className="space-y-3 text-left">
                <div className="bg-[#110F17] border border-[#D9A441]/30 p-3 rounded-xl space-y-1.5">
                  <label
                    htmlFor="guest-display-name"
                    className="block text-xs font-bold text-[#F3CF7A]">
                    1. Your Guest Parlor Name
                  </label>
                  <input
                    id="guest-display-name"
                    type="text"
                    maxLength={18}
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    placeholder="Enter your display name..."
                    className="w-full min-h-[42px] bg-[#181520] border border-[#D9A441]/45 rounded-lg px-3 py-1.5 text-sm text-[#F5EAD6] placeholder-[#9A8E7A]/60 focus:outline-none focus:border-[#F3CF7A]"
                  />
                </div>

                <div className="bg-[#110F17] border border-[#D9A441]/30 p-3 rounded-xl space-y-2">
                  <div className="text-xs font-bold text-[#F3CF7A]">
                    2. Create a 5-Player Parlor Room
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusyRoomAction}
                      onClick={() => handleCreateRoomClick(false)}
                      className="min-h-[44px] py-2 px-3 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black text-xs tracking-wider cursor-pointer transition-colors whitespace-nowrap">
                      Create Room Code
                    </button>
                    <button
                      type="button"
                      disabled={isBusyRoomAction}
                      onClick={() => handleCreateRoomClick(true)}
                      className="min-h-[44px] py-2 px-3 rounded-xl bg-[#272030] hover:bg-[#352C42] border border-[#D9A441]/55 text-[#F3CF7A] font-bold text-xs tracking-wider cursor-pointer transition-colors whitespace-nowrap">
                      Create + 4 Royal Bots
                    </button>
                  </div>
                </div>

                <div className="bg-[#110F17] border border-[#D9A441]/30 p-3 rounded-xl space-y-2">
                  <label
                    htmlFor="join-room-code-input"
                    className="block text-xs font-bold text-[#F3CF7A]">
                    Or Join with Active 6-Character Room Code
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="join-room-code-input"
                      type="text"
                      maxLength={6}
                      value={joinCodeInput}
                      onChange={(e) => {
                        setJoinCodeInput(e.target.value.toUpperCase());
                        if (nameError) setNameError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleJoinRoomClick();
                      }}
                      placeholder="E.G. K9R4M2"
                      className="flex-1 min-w-0 min-h-[42px] bg-[#181520] border border-[#D9A441]/45 rounded-lg px-3 py-1.5 text-sm font-mono uppercase tracking-widest text-[#F3CF7A] placeholder-[#9A8E7A]/50 focus:outline-none focus:border-[#F3CF7A]"
                    />
                    <button
                      type="button"
                      disabled={isBusyRoomAction}
                      onClick={handleJoinRoomClick}
                      className="shrink-0 min-h-[42px] px-4 rounded-lg bg-[#2E2416] hover:bg-[#3F311D] border border-[#D9A441]/60 text-[#F3CF7A] text-xs font-bold tracking-wider cursor-pointer whitespace-nowrap">
                      Join Room
                    </button>
                  </div>
                </div>

                {(nameError || roomError) && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#E0485A]/60 bg-[#35121B] px-3 py-2 text-xs text-[#FFD5DB] font-semibold">
                    {nameError || roomError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowHowToPlay(true)}
                  className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/40 text-[#F5EAD6] text-xs font-bold tracking-wider transition-colors cursor-pointer">
                  How to Play & 5 Roles
                </button>
              </div>
            ) : (
              /* ==================================================
               * ACTIVE ROOM LOBBY: Room Code, Share Link & 5-Seat Roster
               * ================================================== */
              <>
                <div className="bg-[#110F17] border border-[#D9A441]/40 p-2.5 rounded-xl flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-left">
                      <div className="text-[11px] text-[#F5EAD6]/65 font-semibold">
                        Active Room Code
                      </div>
                      <div
                        data-testid="active-room-code"
                        className="text-lg font-mono font-black tracking-widest text-[#F3CF7A]">
                        {lobbyId}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#262030] hover:bg-[#332B40] border border-[#D9A441]/45 text-xs font-bold text-[#F3CF7A] cursor-pointer whitespace-nowrap">
                        Copy Code
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyInviteLink}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#262030] hover:bg-[#332B40] border border-[#D9A441]/45 text-xs font-bold text-[#F5EAD6] cursor-pointer whitespace-nowrap">
                        Invite Link
                      </button>
                    </div>
                  </div>
                  {copyFeedback && (
                    <div className="text-[11px] text-[#34D399] font-semibold text-left">
                      {copyFeedback}
                    </div>
                  )}
                </div>

                {/* Primary Start CTA — Strictly requires 5 players */}
                {isForfeited && gameState.status === 'PODIUM' ? (
                  <p className="text-xs text-[#FF8C9A] tracking-wider font-bold">
                    You forfeited this match. Spectating next round...
                  </p>
                ) : isHost ? (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      data-testid="start-button"
                      disabled={!isStrictFiveReady}
                      onClick={
                        gameState.round > 1
                          ? onStartNextRound
                          : onCommenceTournament
                      }
                      className={`w-full min-h-[48px] py-2.5 px-4 rounded-xl font-black tracking-wider text-sm transition-colors shadow-lg whitespace-nowrap ${
                        isStrictFiveReady
                          ? 'bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] cursor-pointer'
                          : 'bg-[#25212C] text-[#9A8E7A] cursor-not-allowed border border-[#D9A441]/25'
                      }`}>
                      {isStrictFiveReady
                        ? gameState.round > 1
                          ? `Start Round ${gameState.round} (5/5 Ready)`
                          : 'Deal 5 Folded Chits'
                        : `Waiting for 5 Players (${players.length}/${STRICT_PLAYER_COUNT} Seated)`}
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      {!isStrictFiveReady && onFillBots && (
                        <button
                          type="button"
                          disabled={isBusyRoomAction}
                          onClick={onFillBots}
                          className="min-h-[42px] py-2 px-2.5 rounded-xl bg-[#2A2215] hover:bg-[#3A2F1D] border border-[#D9A441]/55 text-[#F3CF7A] text-xs font-bold cursor-pointer whitespace-nowrap">
                          Fill Seats with Bots (5/5)
                        </button>
                      )}
                      {hasBots && onClearBots && (
                        <button
                          type="button"
                          disabled={isBusyRoomAction}
                          onClick={onClearBots}
                          className="min-h-[42px] py-2 px-2.5 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/35 text-[#F5EAD6] text-xs font-bold cursor-pointer whitespace-nowrap">
                          Clear Bot Seats
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowHowToPlay(true)}
                        className="min-h-[42px] py-2 px-2.5 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/40 text-[#F5EAD6] text-xs font-bold cursor-pointer whitespace-nowrap">
                        How to Play
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-[#F3CF7A] tracking-wider font-semibold">
                      {isStrictFiveReady
                        ? 'All 5 seats filled! Awaiting Host to deal the chits...'
                        : `Awaiting ${STRICT_PLAYER_COUNT - players.length} more player(s) to reach 5/5...`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowHowToPlay(true)}
                      className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-[#241F2B] hover:bg-[#312A3A] border border-[#D9A441]/40 text-[#F5EAD6] text-xs font-bold cursor-pointer">
                      How to Play & Roles
                    </button>
                  </div>
                )}

                {/* Guest Display Name Customization */}
                {onUpdateDisplayName && (
                  <div className="bg-[#110F17] border border-[#D9A441]/25 p-2.5 rounded-xl text-left space-y-1">
                    <label
                      htmlFor="lobby-display-name"
                      className="block text-[11px] font-bold text-[#F3CF7A]/90">
                      Your Parlor Name
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="lobby-display-name"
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
                        className="flex-1 min-w-0 min-h-[38px] bg-[#181520] border border-[#D9A441]/40 rounded-lg px-2.5 py-1 text-xs text-[#F5EAD6] focus:outline-none focus:border-[#F3CF7A]"
                      />
                      <button
                        type="button"
                        onClick={handleSaveName}
                        className="shrink-0 min-h-[38px] px-3 rounded-lg bg-[#2E2416] hover:bg-[#3F311D] border border-[#D9A441]/60 text-[#F3CF7A] text-xs font-bold cursor-pointer">
                        Set
                      </button>
                    </div>
                  </div>
                )}

                {(nameError || roomError) && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#E0485A]/60 bg-[#35121B] px-3 py-1.5 text-xs text-[#FFD5DB] font-semibold">
                    {nameError || roomError}
                  </div>
                )}

                {/* 5-Seat Parlor Table Roster */}
                <div className="space-y-1 text-left">
                  <div className="flex items-center justify-between text-xs font-bold text-[#F5EAD6]/75">
                    <span>
                      Parlor Table ({players.length}/{STRICT_PLAYER_COUNT} Seated)
                    </span>
                    <span className="text-[#F3CF7A]">5 Secret Roles</span>
                  </div>
                  <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
                    {Array.from({length: STRICT_PLAYER_COUNT}, (_, idx) => {
                      const p = players[idx];
                      return (
                        <div
                          key={p ? p.playerId : `empty-seat-${idx}`}
                          className="flex justify-between items-center bg-[#211D28] border border-[#D9A441]/25 px-3 py-1 rounded-xl">
                          {p ? (
                            <>
                              <span className="text-xs sm:text-sm font-bold text-[#F5EAD6] truncate">
                                {getPlayerName(p.playerId)}{' '}
                                {p.playerId === myPlayerId && (
                                  <span className="text-[#F3CF7A]">(You)</span>
                                )}
                              </span>
                              <span className="text-[11px] font-mono font-bold text-[#F3CF7A]">
                                {idx === 0
                                  ? 'HOST'
                                  : p.isBot
                                    ? `BOT · P${idx + 1}`
                                    : `SEAT ${idx + 1}`}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-xs text-[#F5EAD6]/45 italic">
                                Empty Parlor Seat #{idx + 1}
                              </span>
                              <span className="text-[11px] font-mono text-[#F5EAD6]/40">
                                OPEN
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Tournament Rounds Configuration & Switch Room */}
                <div className="bg-[#110F17] border border-[#D9A441]/25 px-3 py-2 rounded-xl flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F5EAD6]/75">
                    Match Rounds
                  </div>
                  {isHost ? (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease rounds"
                        onClick={() =>
                          onSetCustomRounds((prev) =>
                            Math.max(
                              1,
                              (prev !== null ? prev : defaultRounds) - 1,
                            ),
                          )
                        }
                        className="shrink-0 min-w-[40px] min-h-[40px] w-10 h-10 rounded-lg bg-[#241F2B] hover:bg-[#352E3F] border border-[#D9A441]/40 text-[#F5EAD6] font-bold cursor-pointer">
                        -
                      </button>
                      <span className="text-sm font-mono tabular-nums font-black text-[#F3CF7A] min-w-[74px]">
                        {effectiveRounds}{' '}
                        {effectiveRounds === 1 ? 'Round' : 'Rounds'}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase rounds"
                        onClick={() =>
                          onSetCustomRounds((prev) =>
                            Math.min(
                              10,
                              (prev !== null ? prev : defaultRounds) + 1,
                            ),
                          )
                        }
                        className="shrink-0 min-w-[40px] min-h-[40px] w-10 h-10 rounded-lg bg-[#241F2B] hover:bg-[#352E3F] border border-[#D9A441]/40 text-[#F5EAD6] font-bold cursor-pointer">
                        +
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm font-mono tabular-nums font-black text-[#F3CF7A]">
                      {effectiveRounds}{' '}
                      {effectiveRounds === 1 ? 'Round' : 'Rounds'}
                    </div>
                  )}
                </div>

                {onLeaveRoom && (
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="text-xs text-[#F5EAD6]/60 hover:text-[#F3CF7A] underline cursor-pointer self-center">
                    Leave Room / Enter Different Code
                  </button>
                )}
              </>
            )}
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 4. PODIUM SCREEN OVERLAY
       * ========================================== */}
      {appScreen === 'PODIUM' && (
        <ModalDialog className="bg-[#0B0A0F]/92">
          {gameState.tournamentWinnerId ? (
            <div className="bg-[#181520] border-2 border-[#D9A441]/70 p-4 sm:p-5 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-3">
              <div>
                <h2
                  style={{fontFamily: THEME.fontDisplay}}
                  className="text-xl sm:text-2xl font-black text-[#F3CF7A] tracking-wider">
                  Parlor Match Complete
                </h2>
                <p className="text-xs text-[#F5EAD6]/65">
                  Final LC Points & 5-Player Standings
                </p>
              </div>

              <div className="flex flex-col items-center bg-[#110F17] border border-[#D9A441]/40 p-3 rounded-xl">
                {gameState.tournamentWinnerId === 'TIE' ? (
                  <>
                    <span className="text-xs text-[#F5EAD6]/70 font-bold">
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
                    <span className="text-xs text-[#F3CF7A] font-bold">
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

              <div className="text-left bg-[#110F17] border border-[#D9A441]/25 p-3 rounded-xl">
                <h3 className="text-xs text-[#F3CF7A] mb-2 border-b border-[#D9A441]/20 pb-1 font-bold">
                  Match Standings
                </h3>
                <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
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
                              : 'bg-[#181520] border-zinc-800 text-[#F5EAD6]/85'
                          }`}>
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-xs font-mono tabular-nums font-bold w-5">
                              #{idx + 1}
                            </span>
                            <span className="text-xs sm:text-sm truncate font-bold">
                              {getPlayerName(playerId)}
                            </span>
                          </div>
                          <span className="text-xs font-black font-mono tabular-nums shrink-0">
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
                    type="button"
                    data-start="true"
                    onClick={onRestartTournament}
                    className="w-full min-h-[48px] py-2.5 bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] font-black rounded-xl transition-colors text-xs tracking-wider cursor-pointer">
                    Play Again
                  </button>
                  <button
                    type="button"
                    onClick={onEndLobby}
                    className="w-full min-h-[48px] py-2.5 bg-[#3B131B] hover:bg-[#521A26] border border-[#E0485A]/60 text-[#FFD5DB] font-bold rounded-xl transition-colors text-xs tracking-wider cursor-pointer">
                    Return to Lobby
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[#F3CF7A] tracking-wider">
                  Awaiting Host to start a fresh game...
                </p>
              )}
            </div>
          ) : (
            <div className="bg-[#181520] border-2 border-[#D9A441]/60 p-4 sm:p-5 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-3">
              <h2
                style={{fontFamily: THEME.fontDisplay}}
                className="text-xl sm:text-2xl font-black text-[#F3CF7A] tracking-wider">
                Round Complete
              </h2>

              <div className="flex flex-col items-center bg-[#110F17] border border-[#D9A441]/30 p-3 rounded-xl">
                {gameState.winnerId && gameState.winnerId !== 'DRAW' ? (
                  <>
                    <span className="text-xs text-[#F3CF7A] font-bold">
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
                    <span className="text-xs text-[#FF8C9A] font-bold">
                      Round Forfeited
                    </span>
                    <span className="text-base font-bold truncate text-[#F5EAD6]">
                      {getPlayerName(gameState.forfeiterId)} Forfeited
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-xs text-[#F5EAD6]/70 font-bold">
                      Round Result
                    </span>
                    <span className="text-base font-bold truncate text-[#F5EAD6]">
                      Evenly Matched Round
                    </span>
                  </>
                )}
              </div>

              <div className="bg-[#110F17] border border-[#D9A441]/25 rounded-xl p-2.5">
                <div className="text-xs text-[#F5EAD6]/65 mb-0.5 font-bold">
                  Next Round ({gameState.round} of {gameState.maxRounds})
                </div>
                <div className="text-xs sm:text-sm text-[#F3CF7A] font-bold">
                  {gameState.activePlayerIds.length === STRICT_PLAYER_COUNT
                    ? `${STRICT_PLAYER_COUNT} Players Ready for Fresh Chits`
                    : 'Awaiting 5 players...'}
                </div>
              </div>

              {isHost ? (
                <button
                  type="button"
                  data-start="true"
                  onClick={onStartNextRound}
                  className="w-full min-h-[48px] py-3 bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] font-black rounded-xl transition-colors text-xs tracking-wider cursor-pointer">
                  Deal Next Round
                </button>
              ) : (
                <p className="text-xs text-[#F3CF7A] tracking-wider">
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
        <div
          style={{backgroundColor: 'rgba(45, 33, 17, 0.94)'}}
          className="absolute bottom-20 left-1/2 -translate-x-1/2 border border-[#D9A441]/60 text-[#F3CF7A] px-4 py-2 rounded-lg text-xs font-black tracking-wider pointer-events-none z-40">
          {isForfeited && gameState.status === 'PLAYING'
            ? 'Spectating (Forfeited)'
            : 'Spectating (In Queue)'}
        </div>
      )}

      {/* ==========================================
       * 6. IN-GAME MENU MODAL (Camera Presets, Royal Arbiter, Audio, Rules, Forfeit)
       * ========================================== */}
      {showInGameMenu && !showHowToPlay && !showForfeitModal && (
        <ModalDialog className="bg-black/88">
          <div className="bg-[#181520] border-2 border-[#D9A441]/60 p-4 sm:p-5 rounded-2xl w-full max-w-sm max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl flex flex-col gap-3">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#F3CF7A] tracking-wider border-b border-[#D9A441]/25 pb-1.5">
              Parlor Menu
            </h3>

            <button
              type="button"
              onClick={() => setShowInGameMenu(false)}
              className="w-full min-h-[48px] py-2.5 bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] font-black rounded-xl text-xs tracking-wider transition-colors cursor-pointer">
              Resume Game
            </button>

            {/* Camera Angle Presets (Kept accessible inside Menu so gameplay HUD stays clean) */}
            {onSelectCameraPreset && (
              <div className="bg-[#110F17] border border-[#D9A441]/30 rounded-xl p-2.5 text-left space-y-1.5">
                <div className="text-[11px] font-bold text-[#F3CF7A]">
                  3D Table Camera View
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['angled', 'overview', 'closeup'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onSelectCameraPreset(preset)}
                      className={`min-h-[40px] py-1.5 px-2 rounded-lg text-xs font-bold capitalize cursor-pointer transition-colors ${
                        cameraPreset === preset
                          ? 'bg-[#D9A441] text-[#1A1208] font-black'
                          : 'bg-[#1D1926] text-[#F5EAD6]/80 hover:text-white border border-[#D9A441]/25'
                      }`}>
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Royal Arbiter (Gemini Decision-1) */}
            {onOpenRoyalArbiter && (
              <button
                type="button"
                onClick={() => {
                  setShowInGameMenu(false);
                  onOpenRoyalArbiter();
                }}
                className="w-full min-h-[44px] px-3 py-2 bg-[#231D2E] hover:bg-[#312840] border border-[#D9A441]/55 text-[#F3CF7A] rounded-xl text-xs font-bold cursor-pointer">
                Royal Arbiter (AI Parlor Analysis)
              </button>
            )}

            <div className="w-full grid grid-cols-2 gap-2">
              {onToggleMusic && (
                <button
                  type="button"
                  onClick={onToggleMusic}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/40 rounded-xl text-xs font-bold cursor-pointer">
                  Music: {musicMuted ? 'Off' : 'On'}
                </button>
              )}

              {onToggleSfx && (
                <button
                  type="button"
                  onClick={onToggleSfx}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/40 rounded-xl text-xs font-bold cursor-pointer">
                  SFX: {sfxMuted ? 'Off' : 'On'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowHowToPlay(true)}
                className="w-full min-h-[44px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/30 rounded-xl text-xs font-semibold cursor-pointer">
                How to Play
              </button>

              {gameState.activePlayerIds.includes(myPlayerId || '') && (
                <button
                  type="button"
                  onClick={() => {
                    setShowInGameMenu(false);
                    setShowForfeitModal(true);
                  }}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#3B131B] hover:bg-[#521A26] text-[#FFD5DB] border border-[#E0485A]/60 rounded-xl text-xs font-bold cursor-pointer">
                  Forfeit Round
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  onClick={() => {
                    setShowInGameMenu(false);
                    onRestartTournament();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#2C2314] hover:bg-[#3C301B] text-[#F3CF7A] border border-[#D9A441]/50 rounded-xl text-xs font-bold cursor-pointer">
                  Fresh Game
                </button>
              )}

              {isHost && onReturnToLobby && (
                <button
                  type="button"
                  onClick={() => {
                    setShowInGameMenu(false);
                    onReturnToLobby();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] border border-[#D9A441]/30 rounded-xl text-xs font-bold cursor-pointer">
                  Lobby
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  onClick={() => {
                    setShowInGameMenu(false);
                    onEndLobby();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 bg-[#3B131B] hover:bg-[#521A26] text-[#FFD5DB] border border-[#E0485A]/60 rounded-xl text-xs font-bold cursor-pointer">
                  End Room
                </button>
              )}
            </div>

            {onOpenDeveloperAuth && !isDeveloperMode && (
              <button
                type="button"
                data-testid="menu-open-dev-auth"
                onClick={() => {
                  setShowInGameMenu(false);
                  onOpenDeveloperAuth();
                }}
                className="mt-1 text-[11px] font-mono text-[#F5EAD6]/45 hover:text-[#F3CF7A] underline cursor-pointer self-center">
                Developer Console (Protected Auth)
              </button>
            )}
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 7. HOW TO PLAY MODAL
       * ========================================== */}
      {showHowToPlay && (
        <ModalDialog className="bg-black/92">
          <div className="bg-[#181520] border-2 border-[#D9A441]/60 p-4 sm:p-5 rounded-2xl w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto text-left shadow-2xl flex flex-col gap-2.5">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#F3CF7A] tracking-wider border-b border-[#D9A441]/25 pb-1.5">
              How to Play Chits (5-Player Rules)
            </h3>
            {howToPlayContent || (
              <div className="text-xs text-[#F5EAD6]/90 space-y-2 max-h-64 overflow-y-auto pr-1">
                {howToPlayRules && howToPlayRules.length > 0 ? (
                  howToPlayRules.map((rule, idx) => <p key={idx}>• {rule}</p>)
                ) : (
                  <>
                    <p>
                      • Exactly five players sit at the parlor table. Five folded
                      chits hold Raja, Rani, Mantri, Police, and Donga.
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
              type="button"
              onClick={() => setShowHowToPlay(false)}
              className="w-full min-h-[44px] py-2.5 bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1B130A] font-black rounded-xl text-xs tracking-wider transition-colors cursor-pointer">
              Close
            </button>
          </div>
        </ModalDialog>
      )}

      {/* ==========================================
       * 8. FORFEIT CONFIRMATION MODAL
       * ========================================== */}
      {showForfeitModal && (
        <ModalDialog className="bg-black/92">
          <div className="bg-[#181520] border-2 border-[#E0485A]/60 p-4 sm:p-5 rounded-2xl w-full max-w-sm max-h-[calc(100dvh-16px)] overflow-y-auto text-center shadow-2xl space-y-3">
            <h3
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-bold text-[#FF8C9A] tracking-wider">
              Forfeit Round?
            </h3>
            <p className="text-xs text-[#F5EAD6]/85">
              {forfeitModalText ||
                'Are you sure you want to forfeit this round? The round will conclude and award victory to the remaining parlor table.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowForfeitModal(false)}
                className="flex-1 min-h-[44px] py-2.5 bg-[#241F2B] hover:bg-[#312A3A] text-[#F5EAD6] font-bold rounded-xl text-xs tracking-wider transition-colors cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForfeitModal(false);
                  onForfeit();
                }}
                className="flex-1 min-h-[44px] py-2.5 bg-[#C53042] hover:bg-[#DF3B50] text-white font-bold rounded-xl text-xs tracking-wider transition-colors cursor-pointer">
                Forfeit
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </>
  );
}
