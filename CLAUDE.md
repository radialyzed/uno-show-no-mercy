# CLAUDE.md

@AGENTS.md

## Quick Summary for Claude
- **Active branch:** `main` (ignore `master` and `test-mercy-digout-fix`).
- **Rules spec:** [`PROJECT_SPEC.md`](./PROJECT_SPEC.md).
- **Dual engine:** Keep `engine.js` (CommonJS, root) and `uno-web/src/engine/engine.js` (ESM, web) in sync.
- **Backend:** Firebase Realtime Database (Spark free tier, no Cloud Functions) with a **host-authoritative** action queue in `uno-web/src/roomSync.js`.
- **UI style:** Strict black-and-white monochrome theme in `uno-web/src/index.css`; mobile-friendly; no page reloads for in-room rematches.
- **Verify changes:** Run `node test_uno_and_mercy.js` (and relevant `test_*.js` scripts) at root, plus `npm run build` inside `uno-web/`.
