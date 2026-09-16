// simulate.js
// Plays a full randomized game using the integrated engine, to smoke-test
// that all modules work together without crashing across many turns.
// Run with: node simulate.js

const engine = require('./engine');
const { isLegalPlay } = require('./gameState');
const stacking = require('./stacking');

const COLORS = ['red', 'yellow', 'green', 'blue'];

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function legalHandCards(state, playerIndex) {
  const player = state.players[playerIndex];
  if (state.drawStack > 0) {
    return player.hand.filter(c => stacking.canStackOnto(c, state.drawStackTopCard));
  }
  const WILD_FAMILY = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
  return player.hand.filter(c => WILD_FAMILY.includes(c.type) || isLegalPlay(state, c));
}

function buildOptionsFor(state, playerIndex, card) {
  const options = {};
  if (['wildReverseDraw4', 'wildDraw6', 'wildDraw10'].includes(card.type)) {
    options.chosenColor = pickRandom(COLORS);
  }
  if (card.type === 'colorRoulette') {
    options.rouletteColor = pickRandom(COLORS);
  }
  if (card.type === 'number' && card.value === 7) {
    const others = state.players
      .map((p, i) => i)
      .filter(i => i !== playerIndex && !state.players[i].eliminated);
    if (others.length > 0) {
      options.swapTargetIndex = pickRandom(others);
    }
  }
  return options;
}

function resolveAnyMercyProcesses(state) {
  // For simulation purposes, force-expire any pending mercy timers
  // immediately so the game doesn't stall waiting on real time.
  for (const playerId of Object.keys(state.mercyProcesses)) {
    const proc = state.mercyProcesses[playerId];
    if (!proc) continue;
    if (proc.phase === 'digging_out') {
      engine.expireDiggingOut(state, playerId);
    }
    if (state.mercyProcesses[playerId] && state.mercyProcesses[playerId].phase === 'voting') {
      // simulate all other players voting to eliminate (worst case) or
      // randomly - for smoke-test purposes, vote randomly
      const proc2 = state.mercyProcesses[playerId];
      for (const voterId of proc2.otherPlayerIds) {
        if (proc2.phase !== 'voting') break;
        engine.castMercyVote(state, playerId, voterId, Math.random() < 0.5);
      }
    }
    if (state.mercyProcesses[playerId] && state.mercyProcesses[playerId].phase === 'final_window') {
      engine.expireFinalWindow(state, playerId);
    }
  }
}

function playOneTurn(state, turnCount) {
  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];

  const legal = legalHandCards(state, playerIndex);

  if (state.drawStack > 0) {
    if (legal.length > 0 && Math.random() < 0.7) {
      const card = pickRandom(legal);
      const options = buildOptionsFor(state, playerIndex, card);
      engine.playCard(state, playerIndex, card.id, options);
    } else {
      engine.takeStackPenalty(state, playerIndex);
      // if canPlayAfter, player might still have a card to play - try once
      const legalAfter = legalHandCards(state, playerIndex);
      if (state.status !== 'finished' && state.currentPlayerIndex === playerIndex && legalAfter.length > 0 && Math.random() < 0.5) {
        const card = pickRandom(legalAfter);
        const options = buildOptionsFor(state, playerIndex, card);
        engine.playCard(state, playerIndex, card.id, options);
      } else if (state.status !== 'finished' && state.currentPlayerIndex === playerIndex) {
        engine.endTurnVoluntary(state, playerIndex);
      }
    }
  } else if (legal.length > 0) {
    if (Math.random() < 0.85) {
      const card = pickRandom(legal);
      const options = buildOptionsFor(state, playerIndex, card);
      engine.playCard(state, playerIndex, card.id, options);
    } else {
      // Voluntary draw even though holding a legal card
      engine.drawVoluntary(state, playerIndex);
      const legalAfter = legalHandCards(state, playerIndex);
      if (state.status !== 'finished' && state.currentPlayerIndex === playerIndex && legalAfter.length > 0 && Math.random() < 0.5) {
        const card = pickRandom(legalAfter);
        const options = buildOptionsFor(state, playerIndex, card);
        engine.playCard(state, playerIndex, card.id, options);
      } else if (state.status !== 'finished' && state.currentPlayerIndex === playerIndex) {
        engine.endTurnVoluntary(state, playerIndex);
      }
    }
  } else {
    // Forced draw: player has no legal moves, must draw until a playable card appears
    engine.drawVoluntary(state, playerIndex);
    if (state.status !== 'finished' && state.currentPlayerIndex === playerIndex) {
      if (state.forcedPlayCardId) {
        const forcedCard = player.hand.find(c => c.id === state.forcedPlayCardId);
        const options = buildOptionsFor(state, playerIndex, forcedCard);
        engine.playCard(state, playerIndex, state.forcedPlayCardId, options);
      } else {
        // Deck completely exhausted and no playable card found
        engine.endTurnVoluntary(state, playerIndex);
      }
    }
  }

  resolveAnyMercyProcesses(state);
}

function totalCardsInPlay(state) {
  let total = state.deck.length + state.discardPile.length;
  for (const p of state.players) {
    total += p.hand.length;
    total += (p.setAsideHand || []).length;
  }
  return total;
}

console.log('=== Running full game simulation ===');
const state = engine.createGame(['Alice', 'Bob', 'Charlie', 'Dave']);
console.log('Initial total cards (should be 168):', totalCardsInPlay(state));

let turns = 0;
const MAX_TURNS = 5000;

try {
  while (state.status !== 'finished' && turns < MAX_TURNS) {
    playOneTurn(state, turns);
    turns++;
  }
} catch (err) {
  console.log('ERROR during simulation at turn', turns, ':', err.message);
  console.log(err.stack);
  process.exit(1);
}

console.log('');
console.log('=== Simulation finished ===');
console.log('Turns played:', turns);
console.log('Status:', state.status);
console.log('Winner:', state.winnerId, state.players.find(p => p.id === state.winnerId)?.name);
console.log('Final total cards (should still be 168):', totalCardsInPlay(state));
console.log('Players eliminated:', state.players.filter(p => p.eliminated).map(p => p.name));

if (totalCardsInPlay(state) !== 168) {
  console.log('WARNING: card conservation check FAILED - cards were lost or duplicated!');
} else {
  console.log('Card conservation check PASSED - exactly 168 cards accounted for throughout.');
}