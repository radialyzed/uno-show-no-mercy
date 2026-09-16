# UNO No Mercy — Online Multiplayer — Project Spec

## Project Overview
Building an online, browser-based (NOT native Android app) version of UNO
Show 'Em No Mercy for 4 players, for personal use with friends (most on
Android phones). No prior Android/game dev experience.

## Tech Direction (decided)
- **Web app**, not native Android — works on any phone via browser, no app
  store friction, AI coding tools are much better at web stacks.
- Realtime sync: **Firebase (Spark free plan)** or **Supabase free tier**
  recommended — both fully free for 4-player scale (Firebase Spark: no
  credit card needed, unlimited reads/writes on Realtime DB, 100 concurrent
  connections vs our need of 4).
- Language: **JavaScript** (works client + server, avoids duplicating logic).
- Build order: **pure game engine first** (deck, rules, state machine) as
  plain testable JS functions — no server, no UI, no networking yet. Test
  via a terminal/console script. Networking and UI come after the engine
  is solid.
- Card art: don't need AI-generated art for functional card faces (keep
  simple/clean, consistent, own design language inspired by but not a
  pixel-copy of Mattel's UNO — copyright caution for public/commercial
  use, low risk for private friend group use). Use image models (e.g.
  nano banana) for flavor art (card backs, table background, avatars) —
  NOT for reproducing Mattel's actual copyrighted card graphics/logo.
- Local dev setup: Node.js + VS Code (or VSCodium/any editor) — just need
  folder browsing + terminal. Claude Code / AI-agent-in-editor requires a
  paid Claude plan or API credits (not available free) — user is using
  the **free chat-based route**: AI writes files in chat, user manually
  saves them into their project folder and runs via `node`.
- Project folder already created: `uno-no-mercy/`, opened in VS Code.

## Deck Composition — CONFIRMED against physical deck (168 cards total)

### Numbers (80 total)
- Per color (Red, Yellow, Green, Blue): 2 copies each of 0–9 = 20/color × 4 = 80

### Color Action Cards (132 total incl. numbers... see breakdown) — per color (×4 colors):
- Skip: 3
- Skip Everyone: 2
- Reverse: 3
- Draw Two (+2, colored): 2
- Draw Four (+4, colored): 2
- Discard All (color): 1
- (Per color subtotal incl. numbers: 20+3+2+3+2+2+1 = 33 → ×4 = 132)

### Wild Cards (colorless, 36 total)
- Wild Reverse Draw 4 (black): 8
- Color Roulette (a.k.a. "Sad Face"): 8
- Wild Draw 6 (black): 10
- Wild Draw 10 (black): 10

**Grand total: 132 + 36 = 168 ✅ (verified by user against physical deck)**

Note: There is **no plain colorless "Wild" card** (just color-change, no
draw) in this deck — confirmed by user. Color-changing without a draw
penalty is NOT possible in this deck; every wild-type card also forces
a draw/effect.

## Card Effects Reference
- **Number**: play if color or number matches top of discard pile
- **0**: special — everyone passes their entire hand to the next player
  in current play direction (all colors trigger this on the "0" value)
- **7**: special — player who plays it swaps hands with another player
  of their choice
- **Skip**: next player loses their turn
- **Skip Everyone**: all other players lose their turn (only the player
  who played it keeps going / effectively goes again)
- **Reverse**: flips play direction (acts as Skip in 2-player games)
- **Draw Two (+2, colored)**: next player draws 2 unless they stack
- **Draw Four (+4, colored)**: next player draws 4 unless they stack
- **Wild Reverse Draw 4 (black)**: flips direction AND adds +4 to any
  active stack; counts as part of the "+4 family" (interchangeable
  with colored +4 for stacking defense purposes)
- **Wild Draw 6 (black)**: next player draws 6 unless they stack
  with +6 or +10
- **Wild Draw 10 (black)**: next player draws 10 unless they stack
  with +10
- **Color Roulette / "Sad Face" (black)**: next player picks a color,
  then reveals cards from draw pile one at a time until they hit that
  color (all revealed cards go to their hand); no fixed draw value, so
  it CANNOT be stacked onto, and it cannot stack onto an active draw
  stack either. Uncapped, unpredictable draw amount.
- **Discard All (color)**: play it, then immediately discard every
  other card of that same color from your hand in one move

## Stacking Rules (CONFIRMED)
- Stacking requires **equal or higher value** (a +2 cannot be played on
  a +6, but a +6 can be played on a +2).
- **+2 family**: only +2, or higher (+4/+6/+10) can answer it.
- **+6 family**: black-only; can only be answered by +6 or +10.
- **+10**: can only be answered by +10.
- **+4 family (special)**: colored +4 and black Wild Reverse Draw 4 are
  MUTUALLY interchangeable as defenses against each other, regardless of
  color — e.g. colored red +4 → answered by Wild Reverse Draw 4 (flips
  direction, stack now effectively "sent back" doubled) → answered again
  by a plain colored +4, etc.
- **Color Roulette** has no draw value: cannot stack onto an active draw
  stack, and cannot be stacked upon.

### Turn-loss-on-taking-stack rule (IMPORTANT, subtle):
Whether the player who finally takes a draw stack also loses their play
this turn depends on what the LAST (unanswered) card in the stack was:
- If the stack-ending card was a **colored** draw card (colored +2 or
  colored +4) → drawer takes the stacked penalty, then MAY STILL PLAY a
  legal card afterward (their turn continues normally).
- If the stack-ending card was **black/wild** (+6, +10, or Wild Reverse
  Draw 4) → drawer takes the penalty and turn ends immediately, no play.

This applies specifically to +2 and +4 colored cards enabling a
follow-up play; +6/+10 are always black so this exception never applies
to them.

## Turn Structure (CONFIRMED) — no forced play
On any normal turn (no draw-stack active), a player may:
1. **Play a legal card** (matches color/number/symbol, or any wild-type
   per its own rule), OR
2. **Draw voluntarily**, even while holding a legal card — after drawing,
   they may freely CHOOSE to play the drawn card (if legal) or keep it
   and pass — entirely optional, never forced, even if the drawn card is
   very strong (e.g., drawing into a +10 and choosing not to play it is
   valid strategy), OR
3. **Forced draw** — only when they have NO legal card in hand at all:
   draw repeatedly from the pile until a playable card appears, then
   MUST play that card immediately (this is the one case where play is
   mandatory).

When a draw-stack is active and it's this player's turn to respond:
1. **Stack** a compatible equal-or-higher draw card (see stacking rules), OR
2. **Take the penalty** (draw the full stacked total), then:
   - Colored stack-ender → may play a legal card afterward, or pass
   - Black/wild stack-ender → turn ends immediately, no play

## Mercy Rule / Elimination (CONFIRMED, house-ruled version — v3 final)
Official baseline: if a player's hand reaches ≥25 cards, they'd normally
be eliminated instantly. This project uses a MODIFIED house version:

1. Player's hand crosses ≥25 mid-turn (typically via a big draw like
   Color Roulette or a stacked penalty) → NOT eliminated immediately.
2. Player gets a **3-minute action window** to try to legally chain
   plays (e.g. Skip Everyone → color shift → Discard All) to get back
   under 25 before voluntarily ending their turn. No engine-provided
   hints about whether a save is possible — purely on the player to
   figure out under time pressure.
3. If they succeed (hand <25 at voluntary turn-end within the window) →
   safe, turn passes normally, no elimination.
4. If the 3-minute window expires without them finishing →
   **1-minute VOTE window** opens among all OTHER (non-acting) players:
   - Vote to eliminate must be **UNANIMOUS** among all other players.
   - The acting player CAN SEE the vote and tally live as it happens.
   - Vote resolves EARLY/immediately once outcome is mathematically
     decided (don't wait out unused clock time) — either:
     (a) unanimous reached early → immediate elimination, or
     (b) becomes impossible to reach unanimous (even one "no") →
         vote fails immediately, moves to step 5.
   - If unanimous achieved (whether early or at the minute mark) →
     player is ELIMINATED immediately, turn passes to next player.
5. If vote fails (not unanimous) → player gets exactly **1 more minute**
   (final window, no further voting — single vote round only) to keep
   attempting to legally play their way under 25.
6. At the end of that final extra minute → HARD CHECK: if hand count is
   still ≥25 → eliminated. If somehow under 25 by then → safe, turn
   passes normally.
7. No arbiter/admin role for v1 (dropped — may revisit later; originally
   discussed as "winner of previous game" holding some tie-break power,
   but explicitly deferred, not in scope now).

### Elimination side-effects
- Eliminated player sets their entire hand aside (not mixed into the
  draw pile) — those cards stay set aside until the draw pile needs
  reshuffling.
- Remaining players continue.
- **Two win conditions**: (a) a player empties their hand normally, or
  (b) a player is the last one remaining after all others are
  eliminated via the Mercy Rule.

## Engine Architecture Plan (in progress)
- `deck.js` — DONE. Builds + shuffles the 168-card deck exactly per the
  confirmed composition above. Exports `buildDeck()`, `shuffle()`,
  `COLORS`. Card shape: `{ id, type, color, value }`.
  Card `type` values: 'number' | 'draw2' | 'draw4' | 'skip' |
  'skipEveryone' | 'reverse' | 'discardAll' | 'wildReverseDraw4' |
  'wildDraw6' | 'wildDraw10' | 'colorRoulette'.
  (No plain 'wild' type exists in this deck — confirmed.)
- `gameState.js` — NEXT TO BUILD. Needs to cover:
  - Game state shape (deck, discard pile, players[], hands, current
    player index, direction, current color, active draw stack + its
    "family"/last-card-type for the colored-vs-black turn-loss rule,
    turn phase state machine, pendingElimination state for Mercy Rule)
  - Turn resolution logic per "Turn Structure" section above
  - Stacking validation per "Stacking Rules" section above
  - Special effects: 0-pass-hands, 7-swap-hands, Skip, Skip Everyone,
    Reverse, Discard All, Color Roulette reveal-until-color
  - Mercy Rule state machine per section above (3min window → 1min
    vote → 1min final window → hard check), including vote collection
    from other players and early-resolution logic
  - Win condition checks (empty hand / last player standing)
- Testing approach: text-based interface in terminal to manually play
  through turns (chosen over just console-logging raw state) — build
  a simple CLI harness to simulate turns and print readable game state.
- After engine is solid: add networking (Firebase/Supabase realtime),
  then build the UI (image models for card art / branding), then
  deploy (still free-tier hosting, e.g. Firebase Hosting / Vercel).

## Still Open / Not Yet Decided
- Exact reconnection/AFK handling for players losing wifi mid-game
  (flagged as a concern earlier, not yet spec'd in detail)
- Whether "must play the target color from Color Roulette" interacts
  with the optional-voluntary-draw rule in any special way (not
  explicitly tested against each other yet)
- Hosting specifics for the finished app (Firebase Hosting vs Vercel
  vs other free options) — not yet chosen, low priority until later
- Arbiter/admin role — explicitly deferred, may revisit later
- Exact scoring system (if any beyond win/lose) — not discussed yet
- UI/visual design direction — not started, planned for after engine
  and networking are done, using image models for flavor art only

## ENGINE STATUS: CORE COMPLETE AND INTEGRATION-TESTED ✅

All core rules-engine modules are built, individually unit-tested, AND
integration-tested together via a full randomized game simulation.
Files (all in the project folder, all confirmed working via `node <file>`):

- `deck.js` — builds/shuffles the 168-card deck (composition confirmed
  against the physical deck). Run `node deck.js` to self-check totals.
- `gameState.js` — `createGame(names)`, turn/direction tracking, basic
  play legality (`isLegalPlay`), `advanceTurn` (skips eliminated
  players). Tested via `test_gameState.js`.
- `stacking.js` — draw-stack family/value compatibility rules
  (`canStackOnto`), stack accumulation (`playStackCard`), and stack
  resolution incl. the colored-vs-black turn-loss rule
  (`resolveStackTaken`). 15/15 tests pass via `test_stacking.js`.
- `specialEffects.js` — 0-pass-hands, 7-swap, Skip, Skip Everyone
  (no-op placeholder - see note below), Reverse (incl. 2-player-acts-
  as-skip), Discard All, Color Roulette reveal-until-color. 15/15 tests
  pass via `test_specialEffects.js`.
- `mercyRule.js` — pure state machine for the elimination process:
  digging_out (3min) -> voting (1min, unanimous, early-resolves) ->
  final_window (1min) -> hard check. 19/19 tests pass via
  `test_mercyRule.js`. NOTE: this is a pure state machine - it does NOT
  manage real wall-clock timers; a real server will need setTimeout
  calls that invoke `diggingOutTimeExpired`, `votingTimeExpired`, and
  `finalWindowTimeExpired` when real time elapses.
- `engine.js` — **the integration layer** tying all of the above
  together into one playable API:
  - `createGame(names)` - wraps gameState's createGame, adds
    `mercyProcesses` tracking
  - `playCard(state, playerIndex, cardId, options)` - main play action;
    `options` can include `chosenColor` (wild-family color pick),
    `swapTargetIndex` (for playing a 7), `rouletteColor` (for playing
    Color Roulette - sets what color the NEXT player must find)
  - `drawVoluntary(state, playerIndex)` - optional draw when no stack
    is active (per the "never forced to play" house rule)
  - `takeStackPenalty(state, playerIndex)` - resolves taking an active
    draw stack; returns via state whether a follow-up play is allowed
    (colored ender) or turn ends immediately (black ender)
  - `endTurnVoluntary(state, playerIndex)` - player passes/stops,
    including signaling "done" during a mercy dig-out window
  - `expireDiggingOut` / `castMercyVote` / `expireVoting` /
    `expireFinalWindow` - drive the Mercy Rule timers/votes (a real
    server calls these from setTimeout/socket events; simulate.js
    calls them immediately for testing)
  - `checkWinCondition(state)` - checks both win conditions (empty
    hand, or last player standing after eliminations)
- `simulate.js` — plays a full randomized 4-player game end-to-end
  using ONLY the engine.js API (no shortcuts), verifying:
  - No crashes across an entire game
  - Card conservation (exactly 168 cards accounted for across deck +
    discard + all hands + all set-aside eliminated hands, at all times)
  - Correct winner determination and elimination tracking
  CONFIRMED WORKING on user's machine, multiple runs (32-91 turns per
  game observed, varies since players play randomly).

### Known bug fixed during integration testing
A player could be eliminated by the Mercy Rule vote/timer while it was
NOT their own turn (e.g. their hand crossed 25 from a Color Roulette
hit while another player was acting), which could leave the turn
pointer stuck on an eliminated player. Fixed by adding
`ensureCurrentPlayerValid(state)`, called from inside
`finalizeEliminationIfNeeded`, which nudges the turn forward off any
eliminated player regardless of how/when the elimination happened.

### Known simplification / placeholder to revisit later
- `applySkipEveryone` in `specialEffects.js` is a no-op by design - the
  "skip everyone else, same player goes again" effect is implemented by
  the engine simply NOT advancing the turn (`state._skipTurnAdvance =
  true`), not by any state mutation inside the effect function itself.
  This works correctly but is worth remembering if this function is
  ever called in isolation outside the engine's turn-advance logic.
- The engine's `_skipTurnAdvance` flag is a slightly informal internal
  mechanism (a mutable flag on state used to signal "don't auto-advance
  turn this call") - functionally correct and tested, but if this
  project grows significantly, consider refactoring turn-advancement
  into a more explicit return-value-based signal instead of a side-
  channel flag, for clarity.

## Engine Testing Commands Reference (all confirmed working)
```
node deck.js                 # deck self-check: expect "Total cards: 168"
node test_gameState.js       # basic game creation + legality demo
node test_stacking.js        # 15 PASS expected
node test_specialEffects.js  # 15 PASS expected
node test_mercyRule.js       # 19 PASS expected
node simulate.js             # full random game; expect "Card conservation
                              # check PASSED" and a winner printed
```

## What's NOT Built Yet (remaining work)
1. **Networking layer** - wiring engine.js into Firebase (Spark free
   plan) or Supabase (free tier) for real-time multi-device play. This
   includes:
   - Room/lobby system with a join code for 4 friends to connect
   - Sending each player ONLY their own hand (server-authoritative
     state, hide other hands) - a real security/architecture concern,
     not yet addressed at all
   - Real setTimeout-based wiring for the Mercy Rule's three timer
     phases (currently only testable via manual/instant trigger
     functions in engine.js)
   - Turn timer / AFK handling (mentioned early in project, not yet
     specified in detail or built)
   - Reconnection handling for dropped wifi/locked phones mid-game
     (mentioned early, not yet addressed)
2. **UI** - no visual interface exists yet at all. Plan is a web app
   (not native Android), card art using own design language (NOT a
   pixel-copy of Mattel's copyrighted card art - see copyright note in
   spec history), flavor art (backgrounds, avatars, card backs) via
   image models like nano banana.
3. **Hosting** - not yet chosen/set up (Firebase Hosting / Vercel /
   similar free options all viable, low priority until UI + networking
   exist).
4. **Arbiter/admin role** - explicitly deferred from the Mercy Rule
   design (was going to be "winner of previous game" with some
   tie-break power) - dropped for v1, may revisit later.
5. **Scoring system** beyond win/lose - not discussed.
6. **Edge case**: Color Roulette interaction with the optional-
   voluntary-draw rule hasn't been explicitly stress-tested against
   each other (does the "must find this color" obligation override the
   general "never forced to play" rule for the person resolving Color
   Roulette specifically?) - current implementation treats Color
   Roulette as fully separate/automatic (not a player choice at all
   once triggered), which seems consistent with the original rule
   description, but hasn't been explicitly re-confirmed with the user
   since the general "optional draw" rule was locked in later in the
   conversation.

## NETWORKING LAYER STATUS (IN PROGRESS)

### Firebase setup — CONFIRMED WORKING
- Firebase project created: `uno-no-mercy-4730a`, Spark (free) plan, $0/month.
- Realtime Database created, region: Singapore (asia-southeast1).
- Database URL: `https://uno-no-mercy-4730a-default-rtdb.asia-southeast1.firebasedatabase.app`
- `firebase` npm package installed in the project (`npm install firebase`).
- `firebaseConfig.js` — created, contains the real project config
  (apiKey, databaseURL, etc. — not secret for a client-side Realtime DB
  app; security comes from database rules, not hiding this key).
- `test_firebase_connection.js` — **CONFIRMED WORKING on user's machine**:
  successfully wrote and read back a test value from the live database.
  Database currently still in **test mode** (open read/write) — MUST be
  locked down with real security rules before inviting friends to play,
  this has NOT been done yet.

### Architecture decisions (CONFIRMED)
- **Client-trust model** chosen over a fully server-authoritative model:
  simpler to build (no separate Node server to host), acceptable tradeoff
  since this is for a trusted friend group. A technically savvy friend
  COULD open browser dev tools and manually query Firebase to see other
  players' hands, but the UI/normal app flow never exposes this.
- **Host's browser runs the engine** (chosen over every client running
  it independently): avoids conflicting simultaneous state computation,
  only one source of truth, matches engine.js's single-caller design.
  Tradeoff: if the host's connection drops, game processing pauses until
  they reconnect (their own hand/cards aren't lost, just move processing
  stops). Host migration (someone else taking over) is a possible later
  improvement, not built yet.

### Database structure (CONFIRMED, implemented in roomSync.js)
```
/rooms/{roomCode}/
  meta/            { status, hostPlayerId, createdAt }
  players/         { [playerId]: { name, connected, eliminated, handCount } }
  publicState/     { discardPile, currentColor, currentPlayerIndex,
                     direction, drawStack, drawStackTopCard, deckCount,
                     status, winnerId }
  hands/           { [playerId]: [...cards] }   <- each client only reads
                                                    their OWN path in normal use
  mercy/           { [playerId]: { phase, votes } }  <- for vote/timer UI later
  actions/         { [pushId]: {type, playerIndex, ...fields} }  <- action
                     requests from any client; host listens, processes via
                     engine.js, then deletes each after handling
```
Key privacy point: `hands/` is a single flat object containing ALL
players' hands (not per-user auth-restricted paths, since there's no
Firebase Auth in this client-trust model) - but the app's own UI code
will only ever request `hands/{myOwnId}`, so hands stay effectively
hidden during normal play even though the data isn't cryptographically
protected. Revisit with Firebase Auth + real security rules if this
project ever expands beyond a trusted friend group.

### `roomSync.js` — built, NOT YET CONFIRMED WORKING (see below)
Bridges `engine.js` (pure logic, already fully tested) with Firebase.
Exports:
- `createRoom(playerNames, hostPlayerIndex)` - generates a 5-character
  room code (unambiguous charset, no 0/O/1/I), creates the engine game,
  writes initial state to Firebase via `pushFullState`. Returns
  `{ roomCode, state }` - host keeps `state` in memory as the live
  source of truth.
- `pushFullState(roomCode, state)` - serializes engine state into the
  publicState/players/hands/mercy split and writes to Firebase. Called
  after every processed action.
- `listenForActions(roomCode, state, { onError })` - HOST ONLY. Listens
  to `/rooms/{code}/actions`, processes each queued action in submission
  order through `applyAction` -> engine.js, pushes updated state, then
  deletes the processed action node.
- `applyAction(state, action)` - internal dispatcher mapping action
  `type` strings (`playCard`, `drawVoluntary`, `takeStackPenalty`,
  `endTurnVoluntary`, `castMercyVote`) to the matching engine.js function.
- `sendAction(roomCode, action)` - ANY client (including host's own UI)
  calls this to request a move; pushes onto `/rooms/{code}/actions`.
- `listenToPublicState(roomCode, callback)` - subscribe to shared table
  state (discard pile, whose turn, etc.) - safe for all clients.
- `listenToMyHand(roomCode, playerId, callback)` - subscribe to just
  one player's own hand path.
- `listenToPlayers(roomCode, callback)` - subscribe to public player
  metadata (names, hand counts, connection/elimination status).

### `test_roomSync.js` — built, run this (NOT `roomSync.js` directly!)
Simulates the full flow in one script: acts as host (creates room,
starts listening) AND as a separate simulated client (Alice's "browser",
subscribing to publicState + her own hand, then sending a playCard or
drawVoluntary action the way a real second device would). Verifies the
action round-trips through Firebase and the synced hand matches the
host's in-memory engine state.

**IMPORTANT - run `node test_roomSync.js`, NOT `node roomSync.js`.**
`roomSync.js` only exports functions (like gameState.js/stacking.js/etc.)
- it has no self-running code, so `node roomSync.js` does nothing and
prints no output. This tripped up testing on 2026-XX-XX - user ran the
wrong file. This note exists specifically to prevent repeating that
confusion in a future session.

**STATUS: CONFIRMED WORKING on user's machine (2026-09).** Full round
trip verified: simulated client action -> Firebase -> host's listener
picks it up -> processed through engine.js -> state pushed back ->
client's hand/publicState listeners received the correct update (turn
advanced, hand count decremented, discard pile updated). Test output
ended with "PASS - Firebase-synced hand matches host engine state."

## Engine Testing Commands Reference (all confirmed working)
```
node deck.js                    # deck self-check: expect "Total cards: 168"
node test_gameState.js          # basic game creation + legality demo
node test_stacking.js           # 15 PASS expected
node test_specialEffects.js     # 15 PASS expected
node test_mercyRule.js          # 19 PASS expected
node simulate.js                # full random game; expect "Card conservation
                                 # check PASSED" and a winner printed
node test_firebase_connection.js # CONFIRMED WORKING - Firebase write/read test
node test_roomSync.js           # CONFIRMED WORKING - full networked action round-trip
```

## What's NOT Built Yet (remaining work)
1. **Firebase security rules** - database is currently wide-open "test
   mode." Must be locked down before real friend gameplay, even under
   the accepted client-trust model (test mode allows literally anyone
   on the internet with the URL to read/write, not just your friends -
   at minimum should restrict to "must know the room code" style rules
   or add lightweight Firebase Auth).
3. **UI** - no visual interface exists yet at all. This is the biggest
   remaining chunk of work. Plan is a web app (not native Android), own
   card-face design (not a pixel-copy of Mattel's copyrighted art),
   flavor art via image models like nano banana for backgrounds/avatars/
   card backs.
4. **Wiring the browser side** - roomSync.js was written using the
   Firebase JS SDK in a way that works in both Node and browser, but it
   has ONLY been run/tested (attempted) from Node so far. The real app
   will need this same logic running inside actual browser tabs (one
   per player), which should work with minimal changes since the
   Firebase Web SDK is designed for both environments, but this is
   unverified.
5. **Real timers for the Mercy Rule** - `mercyRule.js`'s phases
   (digging_out/voting/final_window) still need real `setTimeout`-based
   triggers wired to `engine.expireDiggingOut` /
   `engine.expireVoting` / `engine.expireFinalWindow`, called from
   the host's browser at the correct real-world delays (3min/1min/1min).
   Not yet implemented - `simulate.js` and `test_mercyRule.js` only
   test this via instant/manual triggering.
6. **Turn timer / AFK handling** - not yet specified in detail or built.
7. **Reconnection handling** for dropped wifi/locked phones - not yet
   addressed.
8. **Host migration** - if the host disconnects, no fallback exists yet
   (flagged as a known tradeoff of the "host runs the engine" decision).
9. **Hosting** for the finished web app itself (Firebase Hosting /
   Vercel / similar) - not yet chosen or set up.
10. **Arbiter/admin role** - explicitly deferred from Mercy Rule design.
11. **Scoring system** beyond win/lose - not discussed.
12. **Edge case**: Color Roulette vs. optional-voluntary-draw interaction
    - flagged earlier, still not explicitly re-confirmed with user.

## How to Continue From Here
1. Ensure ALL files are saved in the `uno-no-mercy/` project folder:
   deck.js, gameState.js, stacking.js, specialEffects.js, mercyRule.js,
   engine.js, simulate.js, firebaseConfig.js, roomSync.js, plus all
   test_*.js counterparts (test_gameState.js, test_stacking.js,
   test_specialEffects.js, test_mercyRule.js, test_firebase_connection.js,
   test_roomSync.js), plus package.json / package-lock.json (from
   `npm init -y` and `npm install firebase`).
2. Save this updated `PROJECT_SPEC.md` into the same folder, replacing
   the old version.
3. **FIRST THING in the next session**: run `node test_roomSync.js`
   (not roomSync.js) and report the actual output/errors, since this is
   the one piece built but not yet confirmed working.
4. After that's confirmed, next priorities in rough order: (a) lock down
   Firebase security rules, (b) wire real setTimeout-based Mercy Rule
   timers into roomSync's host loop, (c) start building the actual
   browser-based UI that calls sendAction/listenToPublicState/
   listenToMyHand instead of the Node test-script simulation.
