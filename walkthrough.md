# CHITS (Raja · Rani · Mantri · Police · Donga) — Acceptance Walkthrough

## Overview
Full source recovery, Developer Mode + 8-Section Developer Console, and mobile-first responsive UI/UX upgrade for the 5-player turn-based parlor deduction game **CHITS (Raja · Rani · Mantri · Police · Donga)**.

## Acceptance Checks
1. **Strict 5-Player Lobby & Zero Bot Substitution (`STRICT_PLAYER_COUNT = 5`)**:
   - Creating a room (`POST /api/rooms/create`) initializes a room with capacity 5 and `status: 'LOBBY'`.
   - Joining players (`POST /api/rooms/join`) rejects a 6th distinct player with HTTP 409 (`Room is full (maximum 5 players)`), rejects duplicate active sessions with HTTP 409, and rejects `POST /api/rooms/start` until all 5 seats are connected.
   - `Bot Match (Offline)` provides an explicit 5-Player Local Parlor sandbox that initializes 5 seats immediately (`You` + 4 AI parlor guests).
2. **Server-Authoritative Secret Deck & Sanitized Broadcasts**:
   - The server maintains `secretDeck` (`HostSecretDeck`) inside `ServerRoomRecord` and strips all secret roles before returning `sanitizeRoomForPlayer(room, playerId)`.
   - Only `POLICE` is publicly revealed once all 5 chits are confirmed and `phase === 'DEDUCTION'`.
   - `privateReveal` is returned exclusively to the active drawing player who picked their folded chit.
3. **Rule A & Rule B Scoring Integrity & Idempotent Round Scoring**:
   - **Rule A (Police Guesses Donga Correctly)**: Police `+5 LC`, Raja `+3 LC`, Rani `+3 LC`, Mantri `+3 LC`, Donga `0 LC`.
   - **Rule B (Police Guesses Wrongly)**: Police `0 LC`, Actual Donga `+5 LC`, all other non-Police players (including the wrongly accused player) `+3 LC`.
   - `scoredRoundIds` prevents duplicate scoring on re-renders or repeated dispatches.
4. **Protected Developer Mode & 8-Section Developer Console**:
   - Normal players never see developer controls, debug HUDs, testing buttons, or hidden role assignments.
   - Server-protected Developer Handshake (`GET /api/dev/status`, `POST /api/dev/authorize`, `POST /api/dev/revoke`) issues a cryptographic bearer token required by `requireDevAuth` on all `/api/dev/*` routes.
   - Strict sandbox isolation (`room.isDevSandbox === true`): secret role assignments (`sandboxSecretRoles`) and sandbox state simulation (`/api/dev/sandbox/action`) are blocked on normal rooms.
   - 8 Console Tabs: Game Overview, Player Inspector, Room Testing, Gameplay Testing, Scoring Inspector, Network Inspector, Performance Monitor, and Device Preview (`360×640`, `390×800`, `412×915`, `390×844`, `768×1024`, `1280×800` with Portrait/Landscape toggle).
5. **Mobile-First Responsive Gameplay UI & 3D Tabletop**:
   - Ultra-compact safe-area top header bar with collapsible 5-player leaderboard drawer (`[data-testid="toggle-leaderboard-btn"]`) that auto-closes during private reveal and round result.
   - Secondary controls (`Angled`, `Overview`, `Closeup` camera presets, Royal Arbiter `gemini-decision-1`, Forfeit Round, and Developer Auth trigger) reside in the Parlor Menu (`≡`).
   - Portrait-optimized 2-1-2 3D folded chit arrangement (`CHIT_3D_SLOTS_PORTRAIT`), responsive FOV/camera pullback, adaptive mobile pixelRatio (`1.5x`), enlarged touch targets (`1.38x`), and phase-aware bottom cards (`CHIT_DRAW`, `PRIVATE_ROLE_REVEAL`, `DEDUCTION`, `RESULT`).
