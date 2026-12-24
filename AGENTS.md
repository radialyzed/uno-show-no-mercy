# AGENTS.md — UNO Show 'Em No Mercy

Guidance for AI coding agents working in this repository.

## Project Overview
- **App:** Browser-based online multiplayer **UNO — Show 'Em No Mercy** (168-card custom deck).
- **Live URL:** https://uno-no-mercy-4730a.web.app/
- **Authoritative Game Rules:** Read [`PROJECT_SPEC.md`](./PROJECT_SPEC.md) before changing any card, stacking, UNO call, or Mercy Rule behavior.

## Branches (Important)
- **`main`**: The active, stable production branch. All new features and fixes belong here.
- **`master` / `test-mercy-digout-fix`**: Legacy/abandoned experimental branches (broken bots, tutorial, friends/profiles). **Do not base work on or merge from these branches.**

## Repository Layout
- **Root CommonJS Engine (for Node tests):**
  - `engine.js`, `deck.js`, `gamestate.js`, `mercyRule.js`, `specialEffects.js`, `stacking.js`, `roomSync.js`
- **Web Client (`uno-web/` — React 19 + Vite):**
  - `uno-web/src/engine/engine.js` — ES module engine bundled into the client. **Keep `engine.js` and `uno-web/src/engine/engine.js` in sync** whenever modifying game logic.
  - `uno-web/src/App.jsx` — Root shell switching between `Lobby` and `GameTable` (handles in-room return-to-lobby without page reload).
  - `uno-web/src/Lobby.jsx` — Create/join room, waiting room, ready lights, voice chat join.
  - `uno-web/src/GameTable.jsx` — Main table UI, locked single-perspective spectator mode, watcher badges, game-over standings.
  - `uno-web/src/roomSync.js` — Firebase Realtime Database sync + host-authoritative action loop.
  - `uno-web/src/audio/soundFX.js` — Procedural Web Audio API sound effects (zero external audio files).
  - `uno-web/src/voice/useAgoraVoice.js` — Agora RTC voice & celebration cam hook.
  - `uno-web/src/index.css` — Global styling.

## Architecture & Firebase Constraints
- **Firebase Spark (Free) Tier:** No Cloud Functions, no custom backend server. Everything runs client-side + Firebase Realtime Database (`uno-no-mercy-4730a`).
- **Host-Authoritative Model:** Clients never mutate game state directly. They push actions to `rooms/{roomCode}/actions`. Only the host runs `listenForActions()` in `uno-web/src/roomSync.js`, executes the engine, and writes updated state to Firebase.
- **Firebase RTDB Schema (`rooms/{roomCode}`):**
  - `meta` — `{ status: 'waiting' | 'playing' | 'finished' | 'cancelled', hostPlayerId, targetPlayers, ... }`
  - `lobbyPlayers/{id}` — `{ id, name, isHost, joinedAt, ready }`
  - `players/{id}` — `{ name, connected, eliminated, handCount }`
  - `hands/{id}` — private card array per player
  - `publicState` — shared table state (`discardPile`, `currentColor`, `drawStack`, `moveCount`, `lastEvent`, `winnerId`, `finalRankings`, etc.)
  - `mercy/{id}` — Mercy Rule phase & vote state
  - `spectators/{id}` — `{ id, name, targetPlayerId, updatedAt }`
  - `presence/{id}`, `claimedSlots/{id}`, `actions`, `engineState`
- **Voice Persistence:** Agora voice channels are keyed by `roomCode` so voice stays alive across game-over and return-to-lobby transitions.

## Design & Gameplay Invariants
- **Black & White Aesthetic:** Keep all UI monochrome (`#000`, `#fff`, dark glass `rgba(255,255,255,0.04–0.08)`, white borders/glows). Card colors only appear on the cards themselves and Color Roulette indicators.
- **No Page Reloads on Rematch:** Host clicking **Play Again (Same Room)** calls `returnRoomToLobby()` which sets `meta.status = 'waiting'`, preserves `lobbyPlayers` (including spectators), and transitions all clients back to `Lobby` via React state.
- **No Forced Play on Draw:** Drawing a card (`drawVoluntary`) does **not** force playing it (`forcedPlayCardId` remains `null`).
- **UNO Call Guard:** Players can only shout UNO when holding 2 cards with at least one legal play to go down to 1 card (or while holding 1 card before being caught).
- **Mercy Rule / Digging Out:** Ending a move with `>= 26` cards eliminates the player immediately.
- **Late Join vs. Locked Spectator:**
  - Early game (`moveCount <= 10` and `eliminatedCount === 0` and `< 8` players): late joiners are dealt 7 cards via `lateJoin`.
  - Deep game: late joiners enter as spectators. Both eliminated players and outside spectators are **locked to 1 active player's hand at a time** (no free switching; re-pick only when their followed player is eliminated). Active players see a watcher badge listing who is viewing their hand.

## Development, Testing & Deployment Commands

### Engine Tests (from repo root)
```bash
node test_uno_and_mercy.js
node test_turn_actions.js
node test_mercyRule.js
node test_stacking.js
node test_special_effects.js
node test_roomSync.js
```

### Web Client (from `uno-web/`)
```bash
npm install
npm run dev      # Vite dev server
npm run build    # Production bundle -> uno-web/dist
npm run lint     # oxlint check
```

### Deploy to Firebase Hosting (from repo root)
```bash
cd uno-web && npm run build && cd ..
npx firebase-tools deploy --only hosting
```
