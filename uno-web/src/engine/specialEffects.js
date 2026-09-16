// specialEffects.js (ESM version for browser use)

import { advanceTurn } from './gameState.js';

function activePlayers(state) {
  return state.players.filter(p => !p.eliminated);
}

export function applyZeroPass(state) {
  const n = state.players.length;
  const activeIdxs = [];
  for (let i = 0; i < n; i++) {
    if (!state.players[i].eliminated) activeIdxs.push(i);
  }

  const hands = activeIdxs.map(i => state.players[i].hand);
  const m = activeIdxs.length;

  for (let k = 0; k < m; k++) {
    const fromPos = (k - state.direction + m) % m;
    state.players[activeIdxs[k]].hand = hands[fromPos];
  }
}

export function applySevenSwap(state, playerIndex, targetPlayerIndex) {
  const a = state.players[playerIndex];
  const b = state.players[targetPlayerIndex];
  if (a.eliminated || b.eliminated) {
    throw new Error('Cannot swap with an eliminated player');
  }
  const tmp = a.hand;
  a.hand = b.hand;
  b.hand = tmp;
}

export function applySkip(state) {
  advanceTurn(state);
  advanceTurn(state);
}

export function applySkipEveryone(state) {
  // no-op: engine.js handles turn-advance suppression
}

export function applyReverse(state) {
  const active = activePlayers(state);
  state.direction *= -1;
  if (active.length === 2) {
    applySkip(state);
  }
}

export function applyDiscardAll(state, playerIndex, color, discardPile) {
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
export function applyColorRoulette(state, targetPlayerIndex, chosenColor) {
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
