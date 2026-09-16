// specialEffects.js
// Resolves the effect of special cards once they've been legally played.
// Assumes the card has ALREADY been validated as legal and removed from
// the player's hand / placed on the discard pile by the caller.
//
// Each function takes (state, playerIndex, card, ...extra) and mutates
// state directly (players' hands, deck, direction, etc.).
// playerIndex = index into state.players of the player who played the card.

const { advanceTurn } = require('./gameState');

function activePlayers(state) {
  return state.players.filter(p => !p.eliminated);
}

// --- 0: everyone passes their hand to the next player in current direction ---
function applyZeroPass(state) {
  const n = state.players.length;
  // Collect current hands in order, then shift them according to direction.
  // We only rotate among non-eliminated players; eliminated players keep
  // their (already set-aside) hand untouched - though in practice an
  // eliminated player's hand was already removed from play.
  const activeIdxs = [];
  for (let i = 0; i < n; i++) {
    if (!state.players[i].eliminated) activeIdxs.push(i);
  }

  const hands = activeIdxs.map(i => state.players[i].hand);
  const m = activeIdxs.length;

  for (let k = 0; k < m; k++) {
    const fromPos = (k - state.direction + m) % m; // whoever passes TO position k
    state.players[activeIdxs[k]].hand = hands[fromPos];
  }
}

// --- 7: player swaps hands with a chosen other player ---
function applySevenSwap(state, playerIndex, targetPlayerIndex) {
  const a = state.players[playerIndex];
  const b = state.players[targetPlayerIndex];
  if (a.eliminated || b.eliminated) {
    throw new Error('Cannot swap with an eliminated player');
  }
  const tmp = a.hand;
  a.hand = b.hand;
  b.hand = tmp;
}

// --- Skip: next player loses their turn ---
function applySkip(state) {
  advanceTurn(state); // moves to next player
  advanceTurn(state); // skip them - moves to the one after
}

// --- Skip Everyone: all other players lose their turn, same player effectively goes again ---
function applySkipEveryone(state) {
  // currentPlayerIndex stays the same conceptually (same player acts again),
  // so we don't advance at all here. Caller should NOT call advanceTurn
  // after this effect for the normal "turn passes" step.
  // (No state change needed beyond this being a no-op for turn order.)
}

// --- Reverse: flips direction; acts as Skip in 2-player games ---
function applyReverse(state) {
  const active = activePlayers(state);
  state.direction *= -1;
  if (active.length === 2) {
    // In 2-player games, reverse also skips the next player (classic Uno rule)
    applySkip(state);
  }
}

// --- Discard All: discard every remaining card of the same color from hand ---
function applyDiscardAll(state, playerIndex, color, discardPile) {
  const player = state.players[playerIndex];
  const keep = [];
  const discarded = [];
  for (const c of player.hand) {
    if (c.color === color) {
      discarded.push(c);
    } else {
      keep.push(c);
    }
  }
  player.hand = keep;
  for (const c of discarded) discardPile.push(c);
  return discarded.length;
}

// --- Color Roulette: player playing card calls a color;
// cards are drawn and placed face-up into a visible reveal pile beside the deck
// until a card with the called color is revealed (Wild/black cards do NOT stop the draw);
// all revealed cards (including the matching card) are added to the next player's hand.
function applyColorRoulette(state, targetPlayerIndex, chosenColor) {
  const player = state.players[targetPlayerIndex];
  const revealed = [];

  while (state.deck.length > 0) {
    const c = state.deck.pop();
    revealed.push(c);
    // Only a card with the actual matching color stops the roulette.
    // Black / Wild cards do NOT stop the draw.
    if (c.color === chosenColor) break;
  }

  player.hand.push(...revealed);
  return revealed;
}

module.exports = {
  applyZeroPass,
  applySevenSwap,
  applySkip,
  applySkipEveryone,
  applyReverse,
  applyDiscardAll,
  applyColorRoulette,
};