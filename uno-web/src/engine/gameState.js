// gameState.js (ESM version for browser use)

import { buildDeck, shuffle } from './deck.js';

export function createGame(playerNames, playerIds = null) {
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

  for (let round = 0; round < 7; round++) {
    for (const player of players) {
      player.hand.push(deck.pop());
    }
  }

  let firstCard = deck.pop();
  while (firstCard.type !== 'number') {
    deck.unshift(firstCard);
    firstCard = deck.pop();
  }

  const discardPile = [firstCard];

  return {
    deck,
    discardPile,
    players,
    currentPlayerIndex: 0,
    direction: 1,
    currentColor: firstCard.color,
    drawStack: 0,
    drawStackTopCard: null,
    hasDrawnThisTurn: false,
    hasPlayedThisTurn: false,
    forcedPlayCardId: null,
    status: 'playing',
    winnerId: null,
  };
}

export function topOfDiscard(state) {
  return state.discardPile[state.discardPile.length - 1];
}

export function isLegalPlay(state, card) {
  const top = topOfDiscard(state);

  if (state.drawStack > 0) return false;

  const wildTypes = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
  if (wildTypes.includes(card.type)) return true;

  if (card.color === state.currentColor) return true;

  if (card.type === 'number' && top.type === 'number' && card.value === top.value) {
    return true;
  }

  if (card.type === top.type && card.type !== 'number') {
    return true;
  }

  return false;
}

export function getCurrentPlayer(state) {
  return state.players[state.currentPlayerIndex];
}

export function advanceTurn(state) {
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
