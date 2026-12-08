# UNO — Show 'Em No Mercy 🔥

A **browser-based online multiplayer** version of UNO with a custom 168-card "Show 'Em No Mercy" deck, built for playing with friends — no app install, just open the link on your phone or desktop.

## 📸 Screenshots

<p align="center">
  <img src="https://github.com/radialyzed/uno-show-no-mercy/blob/main/uno-web/public/wild_bg_desktop.jpg" alt="Game table background" width="400"/>
  <img src="https://github.com/radialyzed/uno-show-no-mercy/blob/main/uno-web/public/cards/red_0.png" alt="Red 0 card" width="150"/>
</p>

*Left: Game table with custom background. Right: Example card from the 168-card custom deck.*

**UI Overview:**
- **Lobby screen** — Create or join a room, set your player name, see ready lights for all participants
- **Game table** — Custom card backgrounds, discard pile, current color indicator, turn indicator
- **Hand display** — Your cards shown with large touch-friendly hit areas; card types include numbers, actions (Skip, Reverse, Draw Two, Draw Four, Skip Everyone, Discard All), and special wild cards (Wild Draw 6, Wild Draw 10, Color Roulette/"Sad Face", Wild Reverse Draw 4)
- **Side panels** — Player hands (spectators see others' hands), chat/status area, vote timer during Mercy Rule
- **Card effects** — Animations for Skip (card vanishes), Reverse (direction flips), Draw cards pile onto hand, Discard All fans out, Color Roulette reveals cards until matching color

## Features

- **Real-time 4-player games** over the browser (works great on Android phones)
- **Custom 168-card deck** — no plain wilds, no plain skips; every card has teeth:
  - **0** — everyone passes their entire hand to the next player
  - **7** — swap hands with any player of your choice
  - **Skip Everyone** — all other players lose their turn
  - **Discard All** — dump the whole color from your hand in one move
  - **Color Roulette ("Sad Face")** — reveal the draw pile until you hit your chosen color (uncapped, unpredictable)
  - **Wild Draw 6 / Wild Draw 10** — end turns and pile on the pain
- **Stacking system** with color-family rules (colored +4 ↔ Wild Reverse Draw 4 are interchangeable, +6 needs +6/+10, +10 needs +10, etc.)
- **The Mercy Rule** 🏳️ — cross 25 cards in hand and you enter a **3-minute window** to chain your way back down. Fail it and the other players get a **1-minute unanimous vote** on your fate. No mercy.
- **Two win conditions**: empty your hand, or be the last player standing
- Spectator mode, ready lights, return-to-lobby, and sound effects
- **Pure-JS game engine** — the full rules engine (deck, state machine, stacking, Mercy Rule state machine) is unit-tested and completely UI-independent

## Tech Stack

| Layer | Tech |
|---|---|
| UI | React 19 + Vite |
| Real-time sync | Firebase Realtime Database |
| Game engine | Plain, dependency-free JavaScript (CommonJS) |
| Hosting | Firebase Hosting |
| Tests | Node.js test scripts (engine-level) |

## Project Structure

```
├── deck.js               # 168-card deck builder + shuffle
├── engine.js             # Core game engine (turns, stacking, effects)
├── gameState.js          # Game state shape & resolution logic
├── mercyRule.js          # Mercy Rule state machine (window → vote → hard check)
├── roomSync.js           # Firebase room sync layer
├── stacking.js           # Stacking family validation
├── specialEffects.js     # 0-pass, 7-swap, Roulette, Discard All, etc.
├── test_*.js             # Engine test suite (run: node test_<name>.js)
├── PROJECT_SPEC.md       # Full house-rules specification (the source of truth)
└── uno-web/              # React + Vite web client
    └── src/
        ├── App.jsx       # Game screen
        ├── Lobby.jsx     # Room lobby + ready lights
        └── engine/       # Engine bundled for the client
```

## Getting Started

### Run the web client

```bash
cd uno-web
npm install
npm run dev      # local dev server (Vite)
```

### Run the engine test suite

```bash
node test_mercyRule.js
node test_stacking.js
node test_roomSync.js
node test_special_effects.js
node test_uno_and_mercy.js
```

### Deploy to Firebase Hosting

```bash
cd uno-web
npm run build
cd ..
npx firebase deploy --only hosting
```

## Live Demo

Play the game instantly — no install, no clone, just open in your browser:

**🔗** https://uno-no-mercy-4730a.web.app/

*Works on phone, desktop, or tablet. Uses your room + player name to join multiplayer games.*

---

## Rules

The deck and Mercy Rule are a **house-ruled version** ("Show 'Em No Mercy") verified against the physical deck. The full, authoritative spec lives in [`PROJECT_SPEC.md`](./PROJECT_SPEC.md).

## Disclaimer

This is a fan-made project built for personal use with friends. **UNO® is a trademark of Mattel, Inc.** Card art in this project is original and does not reproduce Mattel's copyrighted graphics.
