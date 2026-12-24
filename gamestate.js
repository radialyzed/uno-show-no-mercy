// gameState.js
// Core game state, turn order, and basic play validation for UNO No Mercy.
// This module builds up incrementally - this first version handles:
//   - creating a new game (dealing hands, starting discard pile)
//   - determining whose turn it is / direction of play
//   - basic legality check: can a given card be played on the current top card
// Special effects (skip, reverse, 0/7, discard-all, stacking, mercy rule)
// will be layered on in later files/functions.

const { buildDeck, shuffle } = require('./deck');

function createGame(playerNames, playerIds = null) {
  if (!Array.isArray(playerNames) || playerNames.length < 2) {
    throw new Error('Need at least 2 player names to start a game');
  }

  let deck = shuffle(buildDeck());

  const players = playerNames.map((name, i) => ({
    id: (Array.isArray(playerIds) && playerIds[i]) ? playerIds[i] : `p${i}`,
    name,
    hand: [],
    eliminated: false,
  }));

  // Deal 7 cards to each player
  for (let round = 0; round < 7; round++) {
    for (const player of players) {
      player.hand.push(deck.pop());
    }
  }

  // Flip first card for discard pile.
  // Per the rules discussed, if the first card is an action/wild card,
  // we just reveal another one instead (simplification: keep popping
  // until we get a plain number card).
  let firstCard = deck.pop();
  while (firstCard.type !== 'number') {
    deck.unshift(firstCard); // put it back at the bottom, reshuffle-ish
    firstCard = deck.pop();
  }

  const discardPile = [firstCard];

  const state = {
    deck,
    discardPile,
    players,
    currentPlayerIndex: 0,
    direction: 1, // 1 = clockwise/forward, -1 = reversed
    currentColor: firstCard.color,
    drawStack: 0,        // total pending forced draw amount
    drawStackFamily: null, // 'draw2' | 'draw4' | 'draw6' | 'draw10' | null
    lastStackCardWasBlack: false, // for the colored-vs-black turn-loss rule
    hasDrawnThisTurn: false,
    hasPlayedThisTurn: false,
    forcedPlayCardId: null,
    status: 'playing',   // 'playing' | 'finished'
    winnerId: null,
  };

  return state;
}

function topOfDiscard(state) {
  return state.discardPile[state.discardPile.length - 1];
}

// Is this card legal to play right now, ignoring stacking-specific rules?
// (Stacking legality is handled separately since it has its own family/value rules.)
function isLegalPlay(state, card) {
  const top = topOfDiscard(state);

  // If there's an active draw stack, only compatible draw cards can respond
  // (that logic lives in the stacking module we'll add next) - for now,
  // if drawStack > 0 this function defers (returns false) since normal
  // play isn't allowed until the stack is resolved.
  if (state.drawStack > 0) {
    return false; // stacking-specific check will replace this
  }

  // Wild-family cards (colorless) are always playable
  const wildTypes = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
  if (wildTypes.includes(card.type)) return true;

  // Colored cards: must match current color OR match value/type of top card
  if (card.color === state.currentColor) return true;

  if (card.type === 'number' && top.type === 'number' && card.value === top.value) {
    return true;
  }

  // Non-number action cards of the same type (e.g. skip on skip) are
  // traditionally also playable regardless of color in classic Uno.
  if (card.type === top.type && card.type !== 'number') {
    return true;
  }

  return false;
}

function getCurrentPlayer(state) {
  return state.players[state.currentPlayerIndex];
}

// Advances currentPlayerIndex by one step in the current direction,
// skipping eliminated players.
function advanceTurn(state) {
  const n = state.players.length;
  let idx = state.currentPlayerIndex;
  do {
    idx = (idx + state.direction + n) % n;
  } while (state.players[idx].eliminated);
  state.currentPlayerIndex = idx;
  state.hasDrawnThisTurn = false;
  state.hasPlayedThisTurn = false;
  state.forcedPlayCardId = null;
}

module.exports = {
  createGame,
  topOfDiscard,
  isLegalPlay,
  getCurrentPlayer,
  advanceTurn,
};