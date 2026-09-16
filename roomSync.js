// roomSync.js
// Bridges engine.js (pure game logic) with Firebase Realtime Database.
//
// Responsibilities:
//   - HOST side: create a room, push full engine state to Firebase in the
//     publicState/hands/players split, listen for action requests from
//     other players, process them through engine.js, push updated state.
//   - NON-HOST side: send action requests, listen to publicState + own hand.
//
// This does NOT run in the browser yet - it's plain Node.js using the
// Firebase JS SDK, so you can test the sync logic from the terminal
// before wiring up any actual UI.

const { db } = require('./firebaseConfig');
const { ref, set, get, push, onValue, remove, update } = require('firebase/database');
const engine = require('./engine');

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars (0/O, 1/I)
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// --- HOST SIDE ---

// Creates a new room, initializes the engine game, and writes the initial
// state to Firebase. Returns { roomCode, state } - the host keeps `state`
// in memory as the source of truth and mutates it via engine.js calls.
async function createRoom(playerNames, hostPlayerIndex = 0) {
  const roomCode = generateRoomCode();
  const state = engine.createGame(playerNames);

  await set(ref(db, `rooms/${roomCode}/meta`), {
    status: 'playing',
    hostPlayerId: state.players[hostPlayerIndex].id,
    createdAt: Date.now(),
  });

  await pushFullState(roomCode, state);

  return { roomCode, state };
}

// Serializes the current engine state into the publicState/hands/players
// split and writes it all to Firebase. Call this after every engine
// action so all clients see the update.
async function pushFullState(roomCode, state) {
  const publicState = {
    discardPile: state.discardPile,
    currentColor: state.currentColor,
    currentPlayerIndex: state.currentPlayerIndex,
    direction: state.direction,
    drawStack: state.drawStack,
    drawStackTopCard: state.drawStackTopCard || null,
    deckCount: state.deck.length,
    status: state.status,
    winnerId: state.winnerId || null,
    hasDrawnThisTurn: Boolean(state.hasDrawnThisTurn),
    forcedPlayCardId: state.forcedPlayCardId || null,
  };

  const players = {};
  const hands = {};
  for (const p of state.players) {
    players[p.id] = {
      name: p.name,
      connected: true, // presence tracking can be added later
      eliminated: p.eliminated,
      handCount: p.hand.length,
    };
    hands[p.id] = p.hand;
  }

  // mercy process public info (so clients can show the vote UI/timer)
  const mercy = {};
  for (const [pid, proc] of Object.entries(state.mercyProcesses || {})) {
    mercy[pid] = { phase: proc.phase, votes: proc.votes };
  }

  await update(ref(db, `rooms/${roomCode}`), {
    publicState,
    players,
    hands,
    mercy,
  });
}

// Host listens for action requests submitted by any player (including
// itself, for consistency) and processes them one at a time through
// engine.js, then pushes the updated state.
function listenForActions(roomCode, state, { onError } = {}) {
  const actionsRef = ref(db, `rooms/${roomCode}/actions`);
  let isProcessing = false;

  const unsubscribe = onValue(actionsRef, async (snapshot) => {
    if (isProcessing) return;
    if (!snapshot.exists()) return;

    isProcessing = true;
    try {
      while (true) {
        const snap = await get(actionsRef);
        if (!snap.exists()) break;
        const actions = snap.val();
        const actionIds = Object.keys(actions).sort();
        if (actionIds.length === 0) break;

        for (const actionId of actionIds) {
          const action = actions[actionId];
          try {
            applyAction(state, action);
            await pushFullState(roomCode, state);
          } catch (err) {
            if (onError) onError(action, err);
            else console.log('Action failed:', action, err.message);
          }
          await remove(ref(db, `rooms/${roomCode}/actions/${actionId}`));
        }
      }
    } finally {
      isProcessing = false;
    }
  });
  return unsubscribe;
}

// Dispatches a single action object to the right engine.js function.
// Action shape: { type, playerIndex, ...typeSpecificFields }
function applyAction(state, action) {
  switch (action.type) {
    case 'playCard':
      engine.playCard(state, action.playerIndex, action.cardId, action.options || {});
      break;
    case 'drawVoluntary':
      engine.drawVoluntary(state, action.playerIndex);
      break;
    case 'takeStackPenalty':
      engine.takeStackPenalty(state, action.playerIndex);
      break;
    case 'endTurnVoluntary':
      engine.endTurnVoluntary(state, action.playerIndex);
      break;
    case 'castMercyVote':
      engine.castMercyVote(state, action.targetPlayerId, action.voterId, action.vote);
      break;
    default:
      throw new Error(`Unknown action type: ${action.type}`);
  }
}

// --- NON-HOST (and host, for its own UI) SIDE ---

// Any player submits an action request. The host's listener (above) will
// pick it up, validate/apply it via engine.js, and update Firebase.
async function sendAction(roomCode, action) {
  const actionsRef = ref(db, `rooms/${roomCode}/actions`);
  await push(actionsRef, { ...action, submittedAt: Date.now() });
}

// Subscribe to the shared public state (discard pile, whose turn, etc.)
function listenToPublicState(roomCode, callback) {
  return onValue(ref(db, `rooms/${roomCode}/publicState`), (snap) => {
    callback(snap.val());
  });
}

// Subscribe to just this player's own hand.
function listenToMyHand(roomCode, playerId, callback) {
  return onValue(ref(db, `rooms/${roomCode}/hands/${playerId}`), (snap) => {
    callback(snap.val() || []);
  });
}

// Subscribe to the public players list (names, hand counts, elimination status).
function listenToPlayers(roomCode, callback) {
  return onValue(ref(db, `rooms/${roomCode}/players`), (snap) => {
    callback(snap.val());
  });
}

module.exports = {
  generateRoomCode,
  createRoom,
  pushFullState,
  listenForActions,
  sendAction,
  listenToPublicState,
  listenToMyHand,
  listenToPlayers,
};