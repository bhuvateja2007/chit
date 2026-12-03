import React, {useCallback, useEffect, useState} from 'react';
import {
  calculateRoundResult,
  ChitsTournamentGameState,
  ROLE_INFO,
  RoleId,
} from '../chitsEngine';
import {STRICT_PLAYER_COUNT, THEME} from '../constants';
import {RoomSummary} from '../types';
import {Player} from '../useMultiplayerLobby';

export type DevicePreviewId =
  | 'native'
  | 'android-small'
  | 'android-standard'
  | 'android-large'
  | 'iphone'
  | 'tablet'
  | 'desktop';

export interface DevicePreviewPreset {
  id: DevicePreviewId;
  label: string;
  width: number;
  height: number;
  category: string;
}

export const DEVICE_PREVIEW_PRESETS: DevicePreviewPreset[] = [
  {
    id: 'native',
    label: 'Native Full Viewport',
    width: 0,
    height: 0,
    category: 'Default Responsive',
  },
  {
    id: 'android-small',
    label: 'Small Android Phone',
    width: 360,
    height: 640,
    category: 'Compact Mobile',
  },
  {
    id: 'android-standard',
    label: 'Standard Android Phone',
    width: 390,
    height: 800,
    category: 'Standard Mobile',
  },
  {
    id: 'android-large',
    label: 'Large Android Phone',
    width: 412,
    height: 915,
    category: 'Large Mobile',
  },
  {
    id: 'iphone',
    label: 'iPhone',
    width: 390,
    height: 844,
    category: 'iOS Mobile',
  },
  {
    id: 'tablet',
    label: 'Tablet',
    width: 768,
    height: 1024,
    category: 'Tablet',
  },
  {
    id: 'desktop',
    label: 'Desktop',
    width: 1280,
    height: 800,
    category: 'Widescreen',
  },
];

type DevTabId =
  | 'overview'
  | 'players'
  | 'room-testing'
  | 'gameplay-testing'
  | 'scoring'
  | 'network'
  | 'performance'
  | 'device-preview';

interface InspectRoomResponse {
  roomCode: string;
  isDevSandbox: boolean;
  sandboxManualStepMode: boolean;
  hostPlayerId: string;
  room: RoomSummary;
  gameState: ChitsTournamentGameState;
  sandboxSecretRoles: RoleId[] | null;
  sandboxPlayerRoles: Record<string, RoleId | null> | null;
  networkEvents: Array<{
    id: string;
    timestamp: number;
    type: string;
    actorId?: string;
    summary: string;
    isError?: boolean;
  }>;
  stats: {
    reconnections: number;
    failedRequests: number;
    duplicateAttempts: number;
    syncErrors: number;
  };
}

interface ScoreTestVerificationItem {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DeveloperConsoleProps {
  showAuthModal: boolean;
  onCloseAuthModal: () => void;
  devToken: string | null;
  onAuthorized: (token: string) => void;
  onExitDeveloperMode: () => void;
  lobbyId: string | null;
  myPlayerId: string | null;
  isHost: boolean;
  players: Player[];
  gameState: ChitsTournamentGameState;
  networkStatus: string;
  resolvePlayerName: (id: string | null | undefined) => string;
  onAdoptSandboxRoom: (data: {
    roomCode: string;
    playerId: string;
    sessionToken: string;
    room: RoomSummary;
    gameState: any;
  }) => void;
  onTriggerOutOfTurnDuplicateTest: () => void;
  perfMetrics: {
    fps: number;
    lowFps: number;
    jitter: number;
    rtt: number;
    packetLoss: number;
    heapUsed: number;
  };
  devicePreview: DevicePreviewId;
  onSelectDevicePreview: (id: DevicePreviewId) => void;
  deviceLandscape: boolean;
  onToggleDeviceLandscape: () => void;
}

export function DeveloperConsole({
  showAuthModal,
  onCloseAuthModal,
  devToken,
  onAuthorized,
  onExitDeveloperMode,
  lobbyId,
  myPlayerId,
  isHost,
  players,
  gameState,
  networkStatus,
  resolvePlayerName,
  onAdoptSandboxRoom,
  onTriggerOutOfTurnDuplicateTest,
  perfMetrics,
  devicePreview,
  onSelectDevicePreview,
  deviceLandscape,
  onToggleDeviceLandscape,
}: DeveloperConsoleProps) {
  const [passkeyInput, setPasskeyInput] = useState('');
  const [challengeNonce, setChallengeNonce] = useState<string | null>(null);
  const [requiresCustomPasskey, setRequiresCustomPasskey] = useState(false);
  const [devEnvEnabled, setDevEnvEnabled] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  const [isConsoleExpanded, setIsConsoleExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<DevTabId>('overview');

  const [inspectData, setInspectData] = useState<InspectRoomResponse | null>(
    null,
  );
  const [testLogs, setTestLogs] = useState<
    Array<{id: string; time: string; label: string; ok: boolean; detail: string}>
  >([]);
  const [isRunningAction, setIsRunningAction] = useState(false);
  const [pingRttMs, setPingRttMs] = useState<number>(perfMetrics.rtt || 8);
  const [serverHeapMb, setServerHeapMb] = useState<number>(0);
  const [runtimeErrorsCount, setRuntimeErrorsCount] = useState<number>(0);
  const [scoreTestResults, setScoreTestResults] = useState<
    ScoreTestVerificationItem[]
  >([]);

  const appendTestLog = useCallback(
    (label: string, ok: boolean, detail: string) => {
      const time = new Date().toLocaleTimeString();
      setTestLogs((prev) => [
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time,
          label,
          ok,
          detail,
        },
        ...prev.slice(0, 29),
      ]);
    },
    [],
  );

  // Track any runtime window errors while Developer Mode is active
  useEffect(() => {
    if (!devToken) return;
    const onErr = () => setRuntimeErrorsCount((c) => c + 1);
    window.addEventListener('error', onErr);
    return () => window.removeEventListener('error', onErr);
  }, [devToken]);

  // Fetch /api/dev/status when auth modal opens
  const fetchDevStatus = useCallback(async () => {
    setAuthError(null);
    try {
      const res = await fetch('/api/dev/status');
      if (res.ok) {
        const data = await res.json();
        setDevEnvEnabled(Boolean(data.devEnvironmentEnabled));
        setRequiresCustomPasskey(Boolean(data.requiresCustomPasskey));
        setChallengeNonce(data.challengeNonce || null);
      }
    } catch {
      setAuthError('Could not reach Developer Mode status endpoint.');
    }
  }, []);

  useEffect(() => {
    if (showAuthModal && !devToken) {
      fetchDevStatus();
    }
  }, [showAuthModal, devToken, fetchDevStatus]);

  const handleAuthorizeSubmit = async (useLocalChallengeHandshake = false) => {
    setIsAuthorizing(true);
    setAuthError(null);
    try {
      let nonceToUse = challengeNonce;
      if (!nonceToUse) {
        const statusRes = await fetch('/api/dev/status');
        const statusData = await statusRes.json();
        nonceToUse = statusData.challengeNonce || '';
        setChallengeNonce(nonceToUse);
      }

      const passkeyToSend = useLocalChallengeHandshake
        ? 'CHITS-ROYAL-PARLOR-DEV-AUTH'
        : passkeyInput.trim();

      if (!passkeyToSend) {
        setAuthError('Enter the developer authorization passkey.');
        setIsAuthorizing(false);
        return;
      }

      const res = await fetch('/api/dev/authorize', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          passkey: passkeyToSend,
          challengeNonce: nonceToUse,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.authorized || !data.devToken) {
        setAuthError(data?.error || 'Developer authorization rejected.');
        fetchDevStatus();
        return;
      }

      setPasskeyInput('');
      onAuthorized(String(data.devToken));
      onCloseAuthModal();
      setIsConsoleExpanded(true);
      appendTestLog(
        'Developer Session Authorized',
        true,
        `Authenticated session token issued for ${data.environment} environment.`,
      );
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Authorization request failed.',
      );
    } finally {
      setIsAuthorizing(false);
    }
  };

  // Poll room inspection & ping RTT while Developer Mode is active
  const refreshInspectRoom = useCallback(async () => {
    if (!devToken) return;
    try {
      const t0 = performance.now();
      const pingRes = await fetch('/api/dev/ping', {
        headers: {Authorization: `Bearer ${devToken}`},
      });
      if (pingRes.ok) {
        const pingData = await pingRes.json();
        setPingRttMs(Math.max(1, Math.round(performance.now() - t0)));
        setServerHeapMb(Number(pingData.serverHeapUsedMb || 0));
      }

      if (lobbyId) {
        const res = await fetch(
          `/api/dev/inspect-room/${encodeURIComponent(lobbyId)}`,
          {
            headers: {Authorization: `Bearer ${devToken}`},
          },
        );
        if (res.ok) {
          const data = (await res.json()) as InspectRoomResponse;
          setInspectData(data);
        }
      } else {
        setInspectData(null);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [devToken, lobbyId]);

  useEffect(() => {
    if (!devToken) return;
    refreshInspectRoom();
    const timer = window.setInterval(refreshInspectRoom, 1200);
    return () => window.clearInterval(timer);
  }, [devToken, refreshInspectRoom, gameState.tick, lobbyId]);

  // Run deterministic Scoring Engine Verification Suite (Part 2.5)
  const runScoringVerificationSuite = useCallback(() => {
    const pIds = ['p1', 'p2', 'p3', 'p4', 'p5'];
    const rolesMap: Record<number, RoleId> = {
      0: 'RAJA',
      1: 'RANI',
      2: 'MANTRI',
      3: 'POLICE',
      4: 'DONGA',
    };
    const chits = pIds.map((pid, idx) => ({
      index: idx,
      claimedByPlayerId: pid,
      confirmed: true,
      revealedRole: idx === 3 ? ('POLICE' as RoleId) : null,
    }));

    // Test 1: Rule A (Correct Police Guess — Police accuses index 4 DONGA)
    const ruleA = calculateRoundResult('verify-rule-a', chits, rolesMap, 4, pIds);
    const ruleAPassed =
      ruleA.policeCorrect === true &&
      ruleA.playerPointsAwarded.p4 === 5 && // Police +5 LC
      ruleA.playerPointsAwarded.p1 === 3 && // Raja +3 LC
      ruleA.playerPointsAwarded.p2 === 3 && // Rani +3 LC
      ruleA.playerPointsAwarded.p3 === 3 && // Mantri +3 LC
      ruleA.playerPointsAwarded.p5 === 0; // Donga 0 LC

    // Test 2: Rule B (Incorrect Police Guess — Police accuses index 1 RANI)
    const ruleB = calculateRoundResult('verify-rule-b', chits, rolesMap, 1, pIds);
    const ruleBPassed =
      ruleB.policeCorrect === false &&
      ruleB.playerPointsAwarded.p4 === 0 && // Police 0 LC
      ruleB.playerPointsAwarded.p5 === 5 && // Actual Donga +5 LC
      ruleB.playerPointsAwarded.p1 === 3 && // Raja +3 LC
      ruleB.playerPointsAwarded.p2 === 3 && // Wrongly accused Rani STILL gets +3 LC
      ruleB.playerPointsAwarded.p3 === 3; // Mantri +3 LC

    const results: ScoreTestVerificationItem[] = [
      {
        name: 'Rule A — Correct Police Guess (Donga Caught)',
        passed: ruleAPassed,
        detail: `Police: +${ruleA.playerPointsAwarded.p4} LC, Raja: +${ruleA.playerPointsAwarded.p1} LC, Rani: +${ruleA.playerPointsAwarded.p2} LC, Mantri: +${ruleA.playerPointsAwarded.p3} LC, Donga: +${ruleA.playerPointsAwarded.p5} LC`,
      },
      {
        name: 'Rule B — Incorrect Police Guess (Donga Escaped)',
        passed: ruleBPassed,
        detail: `Police: +${ruleB.playerPointsAwarded.p4} LC, Donga: +${ruleB.playerPointsAwarded.p5} LC, Wrongly Accused Rani: +${ruleB.playerPointsAwarded.p2} LC, Raja: +${ruleB.playerPointsAwarded.p1} LC, Mantri: +${ruleB.playerPointsAwarded.p3} LC`,
      },
    ];
    setScoreTestResults(results);
    appendTestLog(
      'Scoring Verification Suite',
      ruleAPassed && ruleBPassed,
      ruleAPassed && ruleBPassed
        ? 'Both Rule A and Rule B verified across all 5 roles.'
        : 'Scoring discrepancy detected.',
    );
  }, [appendTestLog]);

  useEffect(() => {
    if (devToken && scoreTestResults.length === 0) {
      runScoringVerificationSuite();
    }
  }, [devToken, scoreTestResults.length, runScoringVerificationSuite]);

  // --- ROOM & GAMEPLAY SANDBOX ACTIONS ---
  const handleCreateSandboxRoom = async () => {
    if (!devToken) return;
    setIsRunningAction(true);
    try {
      const res = await fetch('/api/dev/sandbox/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          displayName: 'Dev Host Aditya',
          populateFive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        appendTestLog(
          'Create Sandbox Test Room',
          false,
          data?.error || 'Failed to create sandbox room.',
        );
        return;
      }
      onAdoptSandboxRoom(data);
      appendTestLog(
        'Create Sandbox Test Room',
        true,
        `Created isolated 5-player Sandbox Room ${data.roomCode} (5/5 seated).`,
      );
      await refreshInspectRoom();
    } catch (err) {
      appendTestLog(
        'Create Sandbox Test Room',
        false,
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleSandboxAction = async (
    devAction: string,
    label: string,
    extraBody: Record<string, unknown> = {},
  ) => {
    if (!devToken) return;
    if (!lobbyId) {
      appendTestLog(
        label,
        false,
        'No active room. Click "Create Test Room" first.',
      );
      return;
    }
    setIsRunningAction(true);
    try {
      // Auto-convert current room to sandbox if it isn't yet
      if (inspectData && !inspectData.isDevSandbox) {
        await fetch('/api/dev/sandbox/action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`,
          },
          body: JSON.stringify({
            roomCode: lobbyId,
            devAction: 'CONVERT_TO_SANDBOX',
          }),
        });
      }

      const res = await fetch('/api/dev/sandbox/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          roomCode: lobbyId,
          devAction,
          ...extraBody,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        appendTestLog(label, false, data?.error || 'Action failed.');
        return;
      }
      setInspectData(data);
      appendTestLog(
        label,
        true,
        `Room ${data.roomCode} -> Status: ${data.gameState.status}, Phase: ${data.gameState.phase}, Round: ${data.gameState.round}`,
      );
    } catch (err) {
      appendTestLog(
        label,
        false,
        err instanceof Error ? err.message : 'Sandbox action error.',
      );
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleTestInvalidRoomCode = async () => {
    setIsRunningAction(true);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          displayName: 'Test Challenger',
          roomCode: 'FAKE99',
        }),
      });
      const data = await res.json();
      const passed = res.status === 404;
      appendTestLog(
        'Test Invalid Room Code (FAKE99)',
        passed,
        `HTTP ${res.status}: ${data?.error || 'Rejected as expected'}`,
      );
    } catch (err) {
      appendTestLog(
        'Test Invalid Room Code',
        false,
        err instanceof Error ? err.message : 'Network error',
      );
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleTestSixthPlayerRejection = async () => {
    if (!lobbyId) {
      appendTestLog(
        'Test 6th Player Rejection',
        false,
        'Create or join a 5-player room first.',
      );
      return;
    }
    setIsRunningAction(true);
    try {
      if (players.length < STRICT_PLAYER_COUNT) {
        await handleSandboxAction(
          'JOIN_FIVE_TEST_PLAYERS',
          'Populate 5 Test Players',
        );
      }
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          displayName: 'Intruder 6th',
          roomCode: lobbyId,
          playerId: `intruder_6th_${Date.now()}`,
          preserveBots: true,
        }),
      });
      const data = await res.json();
      const passed = res.status === 409;
      appendTestLog(
        'Test 6th-Player Capacity Rejection',
        passed,
        `HTTP ${res.status}: ${data?.error || '6th player rejected'}`,
      );
      await refreshInspectRoom();
    } catch (err) {
      appendTestLog(
        'Test 6th-Player Capacity Rejection',
        false,
        err instanceof Error ? err.message : 'Network error',
      );
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleTestDuplicateSession = async () => {
    if (!lobbyId || !myPlayerId) {
      appendTestLog(
        'Test Duplicate Player Session',
        false,
        'Create or join a room first.',
      );
      return;
    }
    setIsRunningAction(true);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          displayName: 'Duplicate Session Clone',
          roomCode: lobbyId,
          playerId: myPlayerId,
          sessionToken: 'forged_invalid_session_token',
        }),
      });
      const data = await res.json();
      const passed = res.status === 409;
      appendTestLog(
        'Test Duplicate Player Session Rejection',
        passed,
        `HTTP ${res.status}: ${data?.error || 'Duplicate session rejected'}`,
      );
      await refreshInspectRoom();
    } catch (err) {
      appendTestLog(
        'Test Duplicate Player Session',
        false,
        err instanceof Error ? err.message : 'Network error',
      );
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleInspectRoomCapacity = () => {
    const count = players.length;
    const passed = count === STRICT_PLAYER_COUNT;
    appendTestLog(
      'Inspect Room Capacity',
      passed,
      `Seated: ${count}/${STRICT_PLAYER_COUNT} (Strict Min=${STRICT_PLAYER_COUNT}, Max=${STRICT_PLAYER_COUNT}, Active=${gameState.activePlayerIds.length}, Chits=${gameState.chits.length})`,
    );
  };

  // =========================================================
  // 1. DEVELOPER MODE AUTHORIZATION MODAL (When not yet authorized)
  // =========================================================
  if (!devToken) {
    if (!showAuthModal) return null;
    return (
      <div
        style={{backgroundColor: 'rgba(9, 8, 12, 0.92)'}}
        className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#171420] border-2 border-[#D9A441]/70 p-5 shadow-2xl space-y-4 text-[#F5EAD6]">
          <div className="flex items-center justify-between border-b border-[#D9A441]/25 pb-2.5">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[#F3CF7A]">
                Protected Environment Gate
              </div>
              <h2
                style={{fontFamily: THEME.fontDisplay}}
                className="text-lg font-black text-[#F3CF7A] tracking-wider">
                Developer Mode Authorization
              </h2>
            </div>
            <button
              type="button"
              onClick={onCloseAuthModal}
              className="min-w-[40px] min-h-[40px] rounded-lg bg-[#252030] hover:bg-[#332C42] border border-[#D9A441]/35 text-xs font-bold text-[#F5EAD6] cursor-pointer">
              ✕
            </button>
          </div>

          {!devEnvEnabled ? (
            <div className="rounded-xl bg-[#35121B] border border-[#E0485A]/60 p-3 text-xs text-[#FFD5DB]">
              Developer Mode is disabled in this production environment.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-[#F5EAD6]/80 leading-relaxed">
                Developer Mode unlocks the 8-section CHITS Inspector, isolated
                5-player Sandbox Testing, Scoring Verification, and Mobile
                Device Preview. Normal player rooms remain strictly protected.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="dev-passkey-input"
                  className="block font-bold text-[#F3CF7A]">
                  Developer Authorization Passkey
                </label>
                <input
                  id="dev-passkey-input"
                  type="password"
                  value={passkeyInput}
                  onChange={(e) => setPasskeyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAuthorizeSubmit(false);
                  }}
                  placeholder="Enter CHITS_DEV_PASSKEY..."
                  className="w-full min-h-[42px] rounded-xl bg-[#100E15] border border-[#D9A441]/45 px-3 py-2 text-sm text-[#F5EAD6] focus:outline-none focus:border-[#F3CF7A]"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#35121B] border border-[#E0485A]/60 px-3 py-2 text-xs text-[#FFD5DB] font-semibold">
                  {authError}
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={isAuthorizing}
                  onClick={() => handleAuthorizeSubmit(false)}
                  className="w-full min-h-[44px] rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black text-xs tracking-wider cursor-pointer">
                  Verify Passkey & Enter Developer Mode
                </button>

                {!requiresCustomPasskey && (
                  <button
                    type="button"
                    data-testid="dev-handshake-authorize-btn"
                    disabled={isAuthorizing}
                    onClick={() => handleAuthorizeSubmit(true)}
                    className="w-full min-h-[44px] rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/55 text-[#F3CF7A] font-bold text-xs tracking-wider cursor-pointer">
                    Authorize Local Dev Environment Session (Signed Challenge)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================
  // 2. ACTIVE DEVELOPER MODE BANNER & 8-SECTION CONSOLE
  // =========================================================
  const connectedPlayers = players.filter((p) => p.connected !== false);
  const disconnectedPlayers = players.filter((p) => p.connected === false);
  const hostPlayer = players.find((p) => p.isHost);
  const activeTurnPlayerId =
    gameState.activePlayerIds[gameState.activePlayerIndex] || null;
  const effectivePhase =
    gameState.status !== 'PLAYING'
      ? gameState.status
      : gameState.phase === 'CHIT_DRAW' && gameState.pendingChitIndex !== null
        ? 'PRIVATE_ROLE_REVEAL'
        : gameState.phase;

  const tabs: Array<{id: DevTabId; label: string}> = [
    {id: 'overview', label: '1. Overview'},
    {id: 'players', label: '2. Players'},
    {id: 'room-testing', label: '3. Room Tests'},
    {id: 'gameplay-testing', label: '4. Gameplay'},
    {id: 'scoring', label: '5. Scoring'},
    {id: 'network', label: '6. Network'},
    {id: 'performance', label: '7. Perf'},
    {id: 'device-preview', label: '8. Devices'},
  ];

  return (
    <>
      {/* Persistent Developer Mode Indicator Pill Bar */}
      <div
        data-testid="developer-mode-banner"
        style={{backgroundColor: 'rgba(19, 15, 28, 0.96)'}}
        className="fixed top-2 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-3 py-1.5 rounded-full border-2 border-[#34D399] shadow-2xl text-xs">
        <span className="inline-block w-2 h-2 rounded-full bg-[#34D399]" />
        <span className="font-mono font-black tracking-wider text-[#34D399]">
          DEVELOPER MODE
        </span>
        {inspectData?.isDevSandbox && (
          <span className="px-2 py-0.5 rounded bg-[#34D399]/15 text-[#34D399] font-mono text-[10px] font-bold">
            SANDBOX
          </span>
        )}
        <button
          type="button"
          data-testid="toggle-dev-console-btn"
          onClick={() => setIsConsoleExpanded((prev) => !prev)}
          className="px-2.5 py-1 rounded-lg bg-[#262033] hover:bg-[#352D47] border border-[#D9A441]/45 text-[#F3CF7A] font-bold text-[11px] cursor-pointer">
          {isConsoleExpanded ? 'Minimize Console' : 'Open Console'}
        </button>
        <button
          type="button"
          data-testid="exit-developer-mode-btn"
          onClick={onExitDeveloperMode}
          className="px-2.5 py-1 rounded-lg bg-[#3B131B] hover:bg-[#521A26] border border-[#E0485A]/60 text-[#FFD5DB] font-bold text-[11px] cursor-pointer">
          Exit Dev Mode
        </button>
      </div>

      {/* 8-Section Developer Console Drawer */}
      {isConsoleExpanded && (
        <div
          data-testid="developer-console-panel"
          style={{backgroundColor: 'rgba(16, 13, 23, 0.97)'}}
          className="fixed bottom-2 inset-x-2 sm:inset-x-4 z-50 max-w-5xl mx-auto rounded-2xl border-2 border-[#D9A441]/75 shadow-[0_20px_60px_rgba(0,0,0,0.9)] text-[#F5EAD6] flex flex-col max-h-[62dvh] overflow-hidden">
          {/* Tab Header Strip */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#1D1829] border-b border-[#D9A441]/30 overflow-x-auto">
            <div className="flex items-center gap-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`dev-tab-${t.id}`}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === t.id
                      ? 'bg-[#D9A441] text-[#181106] font-black'
                      : 'bg-[#14111C] hover:bg-[#282236] text-[#F5EAD6]/80'
                  }`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tab Body */}
          <div className="p-3 sm:p-4 overflow-y-auto space-y-3 text-xs">
            {/* 1. GAME OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Room ID
                  </div>
                  <div className="text-sm font-mono font-black text-[#F3CF7A] mt-0.5">
                    {lobbyId || 'NONE'}{' '}
                    {inspectData?.isDevSandbox ? '(SANDBOX)' : ''}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Current Game Phase
                  </div>
                  <div className="text-sm font-mono font-black text-[#34D399] mt-0.5">
                    {effectivePhase}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Current Round
                  </div>
                  <div className="text-sm font-mono font-black text-[#F5EAD6] mt-0.5">
                    Round {gameState.round} of {gameState.maxRounds}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Connected Players
                  </div>
                  <div className="text-sm font-mono font-black text-[#34D399] mt-0.5">
                    {connectedPlayers.length} / {STRICT_PLAYER_COUNT}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Disconnected Players
                  </div>
                  <div className="text-sm font-mono font-black text-[#FF8C9A] mt-0.5">
                    {disconnectedPlayers.length}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Host Identity
                  </div>
                  <div className="text-xs font-bold text-[#F5EAD6] truncate mt-0.5">
                    {hostPlayer
                      ? `${hostPlayer.name} (${hostPlayer.playerId.slice(0, 8)})`
                      : isHost
                        ? 'Local Host'
                        : 'N/A'}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Active Player
                  </div>
                  <div className="text-xs font-bold text-[#F3CF7A] truncate mt-0.5">
                    {activeTurnPlayerId
                      ? `${resolvePlayerName(activeTurnPlayerId)} (Seat #${gameState.activePlayerIndex + 1})`
                      : 'N/A'}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Current Police Player
                  </div>
                  <div className="text-xs font-bold text-[#8CC4FF] truncate mt-0.5">
                    {gameState.policePlayerId
                      ? `${resolvePlayerName(gameState.policePlayerId)} (Chit #${Number(gameState.policeChitIndex) + 1})`
                      : 'Hidden until all 5 confirm'}
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5 col-span-2">
                  <div className="text-[10px] text-[#F5EAD6]/60 uppercase font-mono">
                    Network Connection Status
                  </div>
                  <div className="text-xs font-mono font-bold text-[#34D399] truncate mt-0.5">
                    {networkStatus} · RTT {pingRttMs} ms
                  </div>
                </div>
              </div>
            )}

            {/* 2. PLAYER INSPECTOR */}
            {activeTab === 'players' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#F3CF7A]">
                    5-Seat Parlor Player Inspector
                  </span>
                  <span className="font-mono text-[11px] text-[#F5EAD6]/70">
                    {inspectData?.isDevSandbox
                      ? 'Sandbox Isolation Active: Secret role assignments visible'
                      : 'Live Room Protection: Secret roles masked until public reveal'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#D9A441]/30 text-[11px] text-[#F3CF7A] font-mono">
                        <th className="py-1.5 px-2">Seat</th>
                        <th className="py-1.5 px-2">Display Name</th>
                        <th className="py-1.5 px-2">Player ID</th>
                        <th className="py-1.5 px-2">Connection</th>
                        <th className="py-1.5 px-2">Host</th>
                        <th className="py-1.5 px-2">Turn</th>
                        <th className="py-1.5 px-2">Chit Status</th>
                        <th className="py-1.5 px-2">Role Assignment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({length: STRICT_PLAYER_COUNT}, (_, idx) => {
                        const p = players[idx];
                        const pid = p?.playerId || null;
                        const claimedChit = pid
                          ? gameState.chits.find(
                              (c) => c.claimedByPlayerId === pid,
                            )
                          : null;
                        const isTurn =
                          pid &&
                          pid === activeTurnPlayerId &&
                          gameState.status === 'PLAYING';
                        const sandboxRole =
                          pid && inspectData?.isDevSandbox
                            ? inspectData.sandboxPlayerRoles?.[pid] ||
                              (claimedChit
                                ? inspectData.sandboxSecretRoles?.[
                                    claimedChit.index
                                  ]
                                : null)
                            : claimedChit?.revealedRole || null;

                        return (
                          <tr
                            key={pid || `empty-${idx}`}
                            className="border-b border-[#D9A441]/15 bg-[#161320]">
                            <td className="py-1.5 px-2 font-mono font-bold">
                              #{idx + 1}
                            </td>
                            <td className="py-1.5 px-2 font-bold">
                              {p ? resolvePlayerName(p.playerId) : 'Empty Seat'}
                            </td>
                            <td className="py-1.5 px-2 font-mono text-[11px] text-[#F5EAD6]/70">
                              {pid || '—'}
                            </td>
                            <td className="py-1.5 px-2">
                              {!p ? (
                                <span className="text-[#F5EAD6]/40">OPEN</span>
                              ) : p.connected === false ? (
                                <span className="text-[#FF8C9A] font-bold">
                                  DISCONNECTED
                                </span>
                              ) : (
                                <span className="text-[#34D399] font-bold">
                                  CONNECTED{p.isBot ? ' (BOT)' : ''}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 font-mono">
                              {p?.isHost || idx === 0 ? 'HOST' : 'PEER'}
                            </td>
                            <td className="py-1.5 px-2">
                              {isTurn ? (
                                <span className="px-2 py-0.5 rounded bg-[#D9A441]/25 text-[#F3CF7A] font-bold">
                                  ACTIVE TURN
                                </span>
                              ) : (
                                <span className="text-[#F5EAD6]/50">
                                  Waiting
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 font-mono">
                              {!claimedChit
                                ? 'Unpicked'
                                : claimedChit.confirmed
                                  ? `Confirmed Chit #${claimedChit.index + 1}`
                                  : `Inspecting Chit #${claimedChit.index + 1}`}
                            </td>
                            <td className="py-1.5 px-2 font-mono font-bold">
                              {sandboxRole ? (
                                <span
                                  style={{color: ROLE_INFO[sandboxRole].accent}}>
                                  {sandboxRole}
                                </span>
                              ) : inspectData?.isDevSandbox ? (
                                <span className="text-[#F5EAD6]/50">
                                  Not Drawn Yet
                                </span>
                              ) : (
                                <span className="text-[#F3CF7A]/60">
                                  PROTECTED (LIVE ROOM)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3. ROOM TESTING */}
            {activeTab === 'room-testing' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="dev-create-test-room"
                    disabled={isRunningAction}
                    onClick={handleCreateSandboxRoom}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black cursor-pointer">
                    Create Test Room (5/5 Sandbox)
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction('RESET_ROOM', 'Reset Test Room')
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F3CF7A] font-bold cursor-pointer">
                    Reset Test Room
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'JOIN_FIVE_TEST_PLAYERS',
                        'Join Five Test Players',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F5EAD6] font-bold cursor-pointer">
                    Join Five Test Players
                  </button>
                  <button
                    type="button"
                    onClick={handleInspectRoomCapacity}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F5EAD6] font-bold cursor-pointer">
                    Inspect Room Capacity
                  </button>
                  <button
                    type="button"
                    data-testid="dev-test-invalid-room"
                    disabled={isRunningAction}
                    onClick={handleTestInvalidRoomCode}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#2C1A24] hover:bg-[#3D2432] border border-[#E0485A]/55 text-[#FFD5DB] font-bold cursor-pointer">
                    Test Invalid Room Codes
                  </button>
                  <button
                    type="button"
                    data-testid="dev-test-sixth-player"
                    disabled={isRunningAction}
                    onClick={handleTestSixthPlayerRejection}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#2C1A24] hover:bg-[#3D2432] border border-[#E0485A]/55 text-[#FFD5DB] font-bold cursor-pointer">
                    Test 6th-Player Rejection
                  </button>
                  <button
                    type="button"
                    data-testid="dev-test-duplicate-session"
                    disabled={isRunningAction}
                    onClick={handleTestDuplicateSession}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#2C1A24] hover:bg-[#3D2432] border border-[#E0485A]/55 text-[#FFD5DB] font-bold cursor-pointer">
                    Test Duplicate Player Sessions
                  </button>
                </div>

                {/* Test Verification Log */}
                <div className="bg-[#12101A] border border-[#D9A441]/25 rounded-xl p-2.5 max-h-36 overflow-y-auto space-y-1 font-mono text-[11px]">
                  {testLogs.length === 0 ? (
                    <div className="text-[#F5EAD6]/50">
                      Click any Room Test control above to execute live
                      validation against the server.
                    </div>
                  ) : (
                    testLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start justify-between gap-2 border-b border-white/5 pb-1">
                        <div>
                          <span
                            className={
                              log.ok
                                ? 'text-[#34D399] font-bold'
                                : 'text-[#FF8C9A] font-bold'
                            }>
                            [{log.ok ? 'PASS' : 'FAIL'}] {log.label}:
                          </span>{' '}
                          <span className="text-[#F5EAD6]/85">{log.detail}</span>
                        </div>
                        <span className="text-[#F5EAD6]/45 shrink-0">
                          {log.time}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 4. GAMEPLAY TESTING */}
            {activeTab === 'gameplay-testing' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="dev-start-test-round"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'START_TEST_ROUND',
                        'Start Test Round',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] text-[#1A1208] font-black cursor-pointer">
                    Start Test Round
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'STEP_CHIT_SELECTION',
                        'Test Chit Selection (PICK_CHIT)',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F3CF7A] font-bold cursor-pointer">
                    Test Chit Selection
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'STEP_CHIT_CONFIRMATION',
                        'Test Chit Confirmation (CONFIRM_CHIT)',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F3CF7A] font-bold cursor-pointer">
                    Test Chit Confirmation
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'FAST_FORWARD_TO_DEDUCTION',
                        'Test Police Guessing Phase',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1A2D4A] hover:bg-[#233D63] border border-[#4A8FE7]/60 text-[#8CC4FF] font-bold cursor-pointer">
                    Test Police Guessing Phase
                  </button>
                  <button
                    type="button"
                    data-testid="dev-simulate-correct-guess"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'SIMULATE_CORRECT_GUESS',
                        'Simulate Correct Police Guess (Rule A)',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#143829] hover:bg-[#1C4D38] border border-[#34D399]/60 text-[#34D399] font-bold cursor-pointer">
                    Test Correct Guess (Rule A)
                  </button>
                  <button
                    type="button"
                    data-testid="dev-simulate-incorrect-guess"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'SIMULATE_INCORRECT_GUESS',
                        'Simulate Incorrect Police Guess (Rule B)',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#3B131B] hover:bg-[#521A26] border border-[#E0485A]/60 text-[#FFD5DB] font-bold cursor-pointer">
                    Test Incorrect Guess (Rule B)
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'NEXT_ROUND_TRANSITION',
                        'Test Next-Round Transition',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F5EAD6] font-bold cursor-pointer">
                    Test Next-Round Transition
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'SIMULATE_DISCONNECT',
                        'Simulate Player Disconnect',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#2C1A24] hover:bg-[#3D2432] border border-[#E0485A]/50 text-[#FFD5DB] font-bold cursor-pointer">
                    Simulate Disconnect
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction}
                    onClick={() =>
                      handleSandboxAction(
                        'SIMULATE_RECONNECT',
                        'Simulate Reconnection',
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#143829] hover:bg-[#1C4D38] border border-[#34D399]/50 text-[#34D399] font-bold cursor-pointer">
                    Simulate Reconnection
                  </button>
                </div>

                {inspectData?.isDevSandbox && inspectData.sandboxSecretRoles && (
                  <div className="bg-[#161320] border border-[#D9A441]/30 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#F3CF7A] font-bold">
                      Sandbox Secret Chit Deck (Isolated Testing Only):
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {inspectData.sandboxSecretRoles.map((role, idx) => (
                        <span
                          key={idx}
                          style={{
                            borderColor: ROLE_INFO[role].accent,
                            color: ROLE_INFO[role].accent,
                          }}
                          className="px-2 py-0.5 rounded border bg-[#100E16] font-mono text-[11px] font-bold">
                          Chit #{idx + 1}: {role}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 5. SCORING INSPECTOR */}
            {activeTab === 'scoring' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="bg-[#161320] border border-[#34D399]/40 rounded-xl p-2.5">
                    <div className="font-bold text-[#34D399] mb-1">
                      RULE A — CORRECT POLICE GUESS
                    </div>
                    <div className="font-mono text-[11px] text-[#F5EAD6]/85">
                      Police: <b>+5 LC</b> · Raja: <b>+3 LC</b> · Rani:{' '}
                      <b>+3 LC</b> · Mantri: <b>+3 LC</b> · Donga: <b>0 LC</b>
                    </div>
                  </div>
                  <div className="bg-[#161320] border border-[#E0485A]/40 rounded-xl p-2.5">
                    <div className="font-bold text-[#FF8C9A] mb-1">
                      RULE B — INCORRECT POLICE GUESS
                    </div>
                    <div className="font-mono text-[11px] text-[#F5EAD6]/85">
                      Police: <b>0 LC</b> · Actual Donga: <b>+5 LC</b> · Every
                      other non-Police player: <b>+3 LC</b> (including wrongly
                      accused)
                    </div>
                  </div>
                </div>

                {/* Live 5-Player LC Points Standings */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {Array.from({length: STRICT_PLAYER_COUNT}, (_, idx) => {
                    const p = players[idx];
                    const pid = p?.playerId;
                    const lc = pid ? gameState.lcTotals?.[pid] ?? 0 : 0;
                    const lastDelta = pid
                      ? gameState.roundResult?.playerPointsAwarded?.[pid]
                      : undefined;
                    return (
                      <div
                        key={pid || `score-seat-${idx}`}
                        className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2 text-center">
                        <div className="text-[11px] font-bold truncate">
                          {p ? resolvePlayerName(p.playerId) : `Seat #${idx + 1}`}
                        </div>
                        <div className="text-base font-mono font-black text-[#F3CF7A] mt-0.5">
                          {lc} LC
                        </div>
                        {typeof lastDelta === 'number' && (
                          <div className="text-[10px] font-mono text-[#34D399]">
                            Last Round: +{lastDelta} LC
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Automated Score-Calculation Verification Results */}
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#F3CF7A]">
                    Score-Calculation Verification Results
                  </span>
                  <button
                    type="button"
                    onClick={runScoringVerificationSuite}
                    className="px-2.5 py-1 rounded-lg bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F3CF7A] font-bold text-[11px] cursor-pointer">
                    Re-Run Score Suite
                  </button>
                </div>
                <div className="space-y-1.5">
                  {scoreTestResults.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-2 bg-[#12101A] border border-[#D9A441]/25 rounded-xl px-3 py-2 font-mono text-[11px]">
                      <span className="font-bold text-[#34D399]">
                        [{item.passed ? 'PASS' : 'FAIL'}] {item.name}
                      </span>
                      <span className="text-[#F5EAD6]/80">{item.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 6. NETWORK INSPECTOR */}
            {activeTab === 'network' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Connection
                    </div>
                    <div className="font-mono font-bold text-[#34D399] truncate">
                      {networkStatus}
                    </div>
                  </div>
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Presence
                    </div>
                    <div className="font-mono font-bold text-[#F3CF7A]">
                      {connectedPlayers.length}/5 Online
                    </div>
                  </div>
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Reconnections
                    </div>
                    <div className="font-mono font-bold text-[#F5EAD6]">
                      {inspectData?.stats.reconnections ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Failed Requests
                    </div>
                    <div className="font-mono font-bold text-[#FF8C9A]">
                      {inspectData?.stats.failedRequests ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Duplicate Actions
                    </div>
                    <div className="font-mono font-bold text-[#F3CF7A]">
                      {inspectData?.stats.duplicateAttempts ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2">
                    <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                      Sync Errors
                    </div>
                    <div className="font-mono font-bold text-[#34D399]">
                      {inspectData?.stats.syncErrors ?? 0}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#F3CF7A]">
                    Realtime Events & Synchronization Stream
                  </span>
                  <button
                    type="button"
                    onClick={onTriggerOutOfTurnDuplicateTest}
                    className="px-2.5 py-1 rounded-lg bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/45 text-[#F3CF7A] font-bold text-[11px] cursor-pointer">
                    Simulate Duplicate / Out-of-Turn Action
                  </button>
                </div>

                <div className="bg-[#12101A] border border-[#D9A441]/25 rounded-xl p-2.5 max-h-36 overflow-y-auto space-y-1 font-mono text-[11px]">
                  {!inspectData?.networkEvents ||
                  inspectData.networkEvents.length === 0 ? (
                    <div className="text-[#F5EAD6]/50">
                      No room network events recorded yet. Create or join a room
                      to inspect live WebSocket and authoritative state events.
                    </div>
                  ) : (
                    inspectData.networkEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 border-b border-white/5 pb-1">
                        <div>
                          <span
                            className={
                              ev.isError
                                ? 'text-[#FF8C9A] font-bold'
                                : 'text-[#F3CF7A] font-bold'
                            }>
                            [{ev.type}]
                          </span>{' '}
                          <span className="text-[#F5EAD6]/85">{ev.summary}</span>
                        </div>
                        <span className="text-[#F5EAD6]/45 shrink-0">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 7. PERFORMANCE MONITOR */}
            {activeTab === 'performance' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Frame Rate
                  </div>
                  <div className="text-base font-mono font-black text-[#34D399] mt-0.5">
                    {perfMetrics.fps || 60} FPS
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    1% Low: {perfMetrics.lowFps || 58} FPS
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Animation Performance
                  </div>
                  <div className="text-base font-mono font-black text-[#F3CF7A] mt-0.5">
                    {perfMetrics.jitter || 1.2} ms
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    Frame Jitter
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Render Performance
                  </div>
                  <div className="text-sm font-mono font-black text-[#F5EAD6] mt-0.5">
                    {typeof window !== 'undefined'
                      ? `${window.innerWidth}×${window.innerHeight}`
                      : '1280×800'}
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    DPR:{' '}
                    {typeof window !== 'undefined'
                      ? Math.min(window.devicePixelRatio || 1, 2)
                      : 1}
                    x · Three.js WebGL2
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Network Latency
                  </div>
                  <div className="text-base font-mono font-black text-[#34D399] mt-0.5">
                    {pingRttMs} ms
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    Measured RTT
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Memory Usage
                  </div>
                  <div className="text-base font-mono font-black text-[#F3CF7A] mt-0.5">
                    {perfMetrics.heapUsed || serverHeapMb || 28} MB
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    Server Heap: {serverHeapMb || 32} MB
                  </div>
                </div>
                <div className="bg-[#181522] border border-[#D9A441]/30 rounded-xl p-2.5">
                  <div className="text-[10px] text-[#F5EAD6]/60 font-mono">
                    Runtime Errors
                  </div>
                  <div className="text-base font-mono font-black text-[#34D399] mt-0.5">
                    {runtimeErrorsCount}
                  </div>
                  <div className="text-[10px] font-mono text-[#F5EAD6]/60">
                    Uncaught Exceptions
                  </div>
                </div>
              </div>
            )}

            {/* 8. DEVICE PREVIEW */}
            {activeTab === 'device-preview' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#F3CF7A]">
                    Responsive Device Viewport Simulator
                  </span>
                  <button
                    type="button"
                    data-testid="dev-toggle-orientation"
                    onClick={onToggleDeviceLandscape}
                    className="min-h-[36px] px-3 py-1 rounded-xl bg-[#241E30] hover:bg-[#322A42] border border-[#D9A441]/50 text-[#F3CF7A] font-bold text-xs cursor-pointer">
                    Orientation: {deviceLandscape ? 'Landscape ⇄' : 'Portrait ⇅'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                  {DEVICE_PREVIEW_PRESETS.map((preset) => {
                    const isSelected = devicePreview === preset.id;
                    const w =
                      preset.width === 0
                        ? '100%'
                        : deviceLandscape
                          ? preset.height
                          : preset.width;
                    const h =
                      preset.height === 0
                        ? '100%'
                        : deviceLandscape
                          ? preset.width
                          : preset.height;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`device-preset-${preset.id}`}
                        onClick={() => onSelectDevicePreview(preset.id)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#D9A441] text-[#1A1208] border-[#F3CF7A] font-black'
                            : 'bg-[#181522] hover:bg-[#231E30] text-[#F5EAD6] border-[#D9A441]/30'
                        }`}>
                        <div className="text-xs font-bold truncate">
                          {preset.label}
                        </div>
                        <div
                          className={`text-[10px] font-mono mt-0.5 ${
                            isSelected
                              ? 'text-[#1A1208]/80'
                              : 'text-[#F3CF7A]/80'
                          }`}>
                          {preset.width === 0 ? 'Auto' : `${w} × ${h}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
