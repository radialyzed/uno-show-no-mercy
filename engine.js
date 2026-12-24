// engine.js
// Ties together deck.js, gameState.js, stacking.js, specialEffects.js,
// and mercyRule.js into one playable engine.
//
// This is still a NO-UI, NO-NETWORK engine - just pure functions you can
// drive from a script (see simulate.js) or later from a server.
//
// Main entry points:
//   createGame(names)              -> from gameState.js, re-exported
//   playCard(state, playerIdx, cardId, options)
//   drawVoluntary(state, playerIdx)
//   takeStackPenalty(state, playerIdx)
//   endTurnVoluntary(state, playerIdx)   // player chooses to stop/pass
//
// `options` for playCard can include:
//   chosenColor        - required when playing a wild-family card (sets currentColor)
//   swapTargetIndex     - required when playing a '7' card
//   rouletteColor       - required when playing colorRoulette (color the NEXT player must find)

const { createGame, topOfDiscard, isLegalPlay, getCurrentPlayer, advanceTurn } = require('./gameState');
const stacking = require('./stacking');
const effects = require('./specialEffects');
const mercy = require('./mercyRule');

const WILD_FAMILY = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
const VALID_COLORS = ['red', 'yellow', 'green', 'blue'];

function getNow(state) {
  return typeof state?._serverNow === 'number' ? state._serverNow : Date.now();
}

function reshuffleIfNeeded(state, need = 1) {
  while (state.deck.length < need) {
    if (state.discardPile.length <= 1) break; // nothing to reshuffle
    const top = state.discardPile.pop();
    const rest = state.discardPile.splice(0, state.discardPile.length);
    state.deck.push(...rest);
    state.deck = localShuffle(state.deck);
    state.discardPile = [top];
    state.lastEvent = {
      id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      type: 'deckReshuffle',
      recycledCount: rest.length,
    };
  }
}

function localShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawCards(state, playerIndex, count) {
  const player = state.players[playerIndex];
  for (let i = 0; i < count; i++) {
    reshuffleIfNeeded(state, 1);
    if (state.deck.length === 0) break; // truly out of cards, edge case
    player.hand.push(state.deck.pop());
  }
  checkAndStartMercy(state, playerIndex);
}

function checkAndStartMercy(state, playerIndex) {
  const player = state.players[playerIndex];
  if (player.eliminated) return;
  // Mercy rule triggers only if hand exceeds 25 cards (26 or more)
  if (player.hand.length >= 26 && !state.mercyProcesses[player.id]) {
    const others = state.players.filter(p => p.id !== player.id && !p.eliminated).map(p => p.id);
    state.mercyProcesses[player.id] = mercy.startMercyCheck(player.id, others, getNow(state));
  }
}

function finalizeEliminationIfNeeded(state, playerId) {
  const proc = state.mercyProcesses[playerId];
  if (proc && mercy.isEliminated(proc)) {
    const player = state.players.find(p => p.id === playerId);
    player.eliminated = true;
    player.eliminatedReason = 'mercy_rule';
    player.setAsideHand = player.hand;
    player.hand = [];
    delete state.mercyProcesses[playerId];
    if (!checkWinCondition(state)) {
      ensureCurrentPlayerValid(state);
    }
  } else if (proc && mercy.isResolved(proc)) {
    delete state.mercyProcesses[playerId];
  }
}

// If the player currently pointed to by currentPlayerIndex has since
// been eliminated (e.g. their own mercy process resolved outside of
// their own playCard flow), nudge the turn pointer to the next
// non-eliminated player instead of leaving it stuck on them.
function ensureCurrentPlayerValid(state) {
  const active = state.players.filter(p => !p.eliminated);
  if (active.length === 0) return;
  if (state.players[state.currentPlayerIndex].eliminated) {
    advanceTurn(state);
  }
}

function calculateFinalRankings(state) {
  const winner = state.players.find(p => p.id === state.winnerId);
  const otherActive = state.players.filter(p => !p.eliminated && p.id !== state.winnerId);
  otherActive.sort((a, b) => (a.hand?.length || 0) - (b.hand?.length || 0));

  const eliminated = state.players.filter(p => p.eliminated);

  const rankings = [];
  if (winner) {
    rankings.push({
      playerId: winner.id,
      name: winner.name,
      rank: 1,
      cardsLeft: winner.hand ? winner.hand.length : 0,
      disqualified: false,
    });
  }

  otherActive.forEach((p, idx) => {
    rankings.push({
      playerId: p.id,
      name: p.name,
      rank: idx + 2,
      cardsLeft: p.hand ? p.hand.length : 0,
      disqualified: false,
    });
  });

  // Players who exceeded 25 cards are strictly marked Disqualified, NOT awarded a podium rank!
  eliminated.forEach(p => {
    rankings.push({
      playerId: p.id,
      name: p.name,
      rank: null,
      cardsLeft: p.setAsideHand ? p.setAsideHand.length : (p.hand ? p.hand.length : 26),
      disqualified: true,
      reason: 'Exceeded 25 cards (Mercy Rule)',
    });
  });

  return rankings;
}

function checkWinCondition(state) {
  const active = state.players.filter(p => !p.eliminated);
  if (active.length === 1) {
    state.status = 'finished';
    state.winnerId = active[0].id;
    state.finalRankings = calculateFinalRankings(state);
    return true;
  }
  const emptyHand = state.players.find(p => !p.eliminated && p.hand.length === 0);
  if (emptyHand) {
    state.status = 'finished';
    state.winnerId = emptyHand.id;
    state.finalRankings = calculateFinalRankings(state);
    return true;
  }
  return false;
}

function removeFromHand(player, cardId) {
  const idx = player.hand.findIndex(c => c.id === cardId);
  if (idx === -1) throw new Error(`Card ${cardId} not found in ${player.name}'s hand`);
  return player.hand.splice(idx, 1)[0];
}

function playCard(state, playerIndex, cardId, options = {}) {
  if (state.status === 'finished') throw new Error('Game already finished');
  if (playerIndex !== state.currentPlayerIndex) throw new Error('Not your turn');
  const player = state.players[playerIndex];
  if (!player || player.eliminated) throw new Error('Eliminated players cannot play');

  if (state.forcedPlayCardId && cardId !== state.forcedPlayCardId) {
    throw new Error(`Must play the mandatory drawn card (${state.forcedPlayCardId})`);
  }

  const card = player.hand.find(c => c.id === cardId);
  if (!card) throw new Error('Card not in hand');

  if (state.rouletteActive) {
    throw new Error('Color Roulette in progress: you must click the deck to reveal cards until target color is found');
  }

  if (state.rouletteTargetColor) {
    if (!card.color || card.color !== state.rouletteTargetColor) {
      throw new Error(`Must play a ${state.rouletteTargetColor} card after Color Roulette, cannot play Wild or other colors`);
    }
  }

  const stackActive = state.drawStack > 0;

  // Validate card legality & required options BEFORE mutating hand or discardPile
  if (stackActive) {
    if (!stacking.canStackOnto(card, state.drawStackTopCard)) {
      throw new Error('Card cannot be stacked onto the current draw stack');
    }
  } else {
    if (!isLegalPlayForEngine(state, card)) {
      throw new Error('Illegal play');
    }
  }

  if (options && options.chosenColor != null && !VALID_COLORS.includes(options.chosenColor)) {
    throw new Error(`Invalid chosenColor: ${options.chosenColor}`);
  }
  if (!stackActive && player.hand.length > 1) {
    if (card.type === 'number' && card.value === 7) {
      if (options.swapTargetIndex == null || !state.players[options.swapTargetIndex] || state.players[options.swapTargetIndex].eliminated || options.swapTargetIndex === playerIndex) {
        throw new Error('7 requires a valid active swapTargetIndex');
      }
    }
    if (card.type === 'colorRoulette') {
      if (!options.rouletteColor || !VALID_COLORS.includes(options.rouletteColor)) {
        throw new Error('colorRoulette requires a valid rouletteColor');
      }
    }
  }

  if (stackActive) {
    removeFromHand(player, cardId);
    state.discardPile.push(card);
    stacking.playStackCard(state, card);
    if (options && options.chosenColor) {
      state.currentColor = options.chosenColor;
    } else if (card.color) {
      state.currentColor = card.color;
    }
    if (card.type === 'wildReverseDraw4') {
      state.direction *= -1;
    }
  } else {
    removeFromHand(player, cardId);
    state.discardPile.push(card);

    if (stacking.isStackableDrawCard(card)) {
      stacking.playStackCard(state, card);
      if (options && options.chosenColor) {
        state.currentColor = options.chosenColor;
      } else if (card.color) {
        state.currentColor = card.color;
      }
      if (card.type === 'wildReverseDraw4') {
        state.direction *= -1;
      }
    } else if (player.hand.length > 0) {
      applyNonStackEffect(state, playerIndex, card, options);
    } else {
      if (card.color) state.currentColor = card.color;
      if (WILD_FAMILY.includes(card.type) && card.type !== 'colorRoulette' && options?.chosenColor) {
        state.currentColor = options.chosenColor;
      }
    }
  }

  state.forcedPlayCardId = null;
  state.hasPlayedThisTurn = true;
  state.moveCount = (state.moveCount || 0) + 1;
  if (card.type !== 'colorRoulette') {
    state.rouletteTargetColor = null;
    state.roulettePile = [];
  }

  // Immediate win: if player emptied their hand, they win instantly!
  // No one can defend or stack against an empty hand.
  if (player.hand.length === 0) {
    state.status = 'finished';
    state.winnerId = player.id;
    state.finalRankings = calculateFinalRankings(state);
    state.drawStack = 0;
    state.drawStackTopCard = null;
    state.unoCatchOpportunity = null;
    return state;
  }

  // Option A UNO rule:
  // If player is now at exactly 1 card:
  // - If they called UNO while at <= 2 cards, they are safe! Clear their call.
  // - If they failed to call UNO, opponents have a 4-second opportunity window to catch them.
  if (player.hand.length === 1) {
    if (state.unoCalls && state.unoCalls[player.id]) {
      delete state.unoCalls[player.id];
      state.unoCatchOpportunity = null;
    } else {
      state.unoCatchOpportunity = {
        playerId: player.id,
        playerName: player.name,
        expiresAt: getNow(state) + 4000,
      };
    }
  } else if (player.hand.length > 2) {
    // If hand went above 2 cards (e.g. from picking up cards), reset their UNO call
    if (state.unoCalls && state.unoCalls[player.id]) {
      delete state.unoCalls[player.id];
    }
  }

  // Mid-turn recovery & Mercy check across ALL active players:
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.eliminated) continue;
    if (state.mercyProcesses[p.id]) {
      if (p.hand.length <= 25) {
        mercy.checkHandRecovery(state.mercyProcesses[p.id], p.hand.length);
        finalizeEliminationIfNeeded(state, p.id);
      }
    } else {
      checkAndStartMercy(state, i);
    }
    finalizeEliminationIfNeeded(state, p.id);
    if (state.status === 'finished') return state;
  }

  if (!state._skipTurnAdvance) {
    if (player.hand.length >= 26) {
      player.eliminated = true;
      player.eliminatedReason = 'mercy_rule';
      player.setAsideHand = player.hand;
      player.hand = [];
      delete state.mercyProcesses[player.id];
      if (!checkWinCondition(state)) {
        ensureCurrentPlayerValid(state);
      }
      return state;
    }
    advanceTurn(state);
  } else {
    state.hasDrawnThisTurn = false;
    state.hasPlayedThisTurn = false;
    state.forcedPlayCardId = null;
  }
  state._skipTurnAdvance = false;

  return state;
}

function isLegalPlayForEngine(state, card) {
  if (state.rouletteTargetColor) {
    return card.color === state.rouletteTargetColor;
  }
  if (WILD_FAMILY.includes(card.type)) return true;
  return isLegalPlay(state, card);
}

function applyNonStackEffect(state, playerIndex, card, options) {
  switch (card.type) {
    case 'number':
      if (card.value === 0) {
        effects.applyZeroPass(state);
        state.lastEvent = {
          id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          type: 'zeroPass',
          direction: state.direction,
          playerName: state.players[playerIndex].name,
        };
      } else if (card.value === 7) {
        if (options.swapTargetIndex == null) throw new Error('7 requires swapTargetIndex');
        effects.applySevenSwap(state, playerIndex, options.swapTargetIndex);
        state.lastEvent = {
          id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          type: 'sevenSwap',
          playerIndex,
          targetIndex: options.swapTargetIndex,
          sourceName: state.players[playerIndex].name,
          targetName: state.players[options.swapTargetIndex].name,
        };
      }
      state.currentColor = card.color;
      break;

    case 'skip':
      state.currentColor = card.color;
      effects.applySkip(state);
      state._skipTurnAdvance = true;
      break;

    case 'skipEveryone':
      state.currentColor = card.color;
      effects.applySkipEveryone(state);
      state._skipTurnAdvance = true;
      break;

    case 'reverse':
      state.currentColor = card.color;
      effects.applyReverse(state);
      if (state.players.filter(p => !p.eliminated).length === 2) {
        state._skipTurnAdvance = true;
      }
      break;

    case 'discardAll': {
      state.currentColor = card.color;
      const count = effects.applyDiscardAll(state, playerIndex, card.color, state.discardPile);
      state.lastEvent = {
        id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        type: 'discardAll',
        playerIndex,
        playerName: state.players[playerIndex].name,
        color: card.color,
        count,
      };
      break;
    }

    case 'colorRoulette': {
      if (!options.rouletteColor) throw new Error('colorRoulette requires rouletteColor');
      state.currentColor = options.rouletteColor;
      state.rouletteTargetColor = options.rouletteColor;
      state.rouletteActive = true;
      state.roulettePile = [];
      state.lastEvent = {
        id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        type: 'colorRouletteStarted',
        playerIndex,
        playerName: state.players[playerIndex].name,
        targetColor: options.rouletteColor,
      };
      break;
    }

    default:
      break;
  }

  if (WILD_FAMILY.includes(card.type) && card.type !== 'colorRoulette' && options.chosenColor) {
    state.currentColor = options.chosenColor;
  }
}

function peekNextPlayerIndex(state) {
  const n = state.players.length;
  let idx = state.currentPlayerIndex;
  do {
    idx = (idx + state.direction + n) % n;
  } while (state.players[idx].eliminated);
  return idx;
}

function hasLegalMove(state, playerIndex) {
  const player = state.players[playerIndex];
  if (!player || player.eliminated) return false;
  if (state.drawStack > 0) {
    return player.hand.some(c => stacking.canStackOnto(c, state.drawStackTopCard));
  }
  return player.hand.some(c => isLegalPlayForEngine(state, c));
}

function drawRouletteCard(state, playerIndex) {
  if (state.status === 'finished') throw new Error('Game already finished');
  if (playerIndex !== state.currentPlayerIndex) throw new Error('Not your turn');
  if (!state.rouletteActive) throw new Error('Color Roulette is not active');

  const player = state.players[playerIndex];
  if (player.eliminated) throw new Error('Player eliminated');

  reshuffleIfNeeded(state, 1);
  if (state.deck.length === 0) {
    state.rouletteActive = false;
    if (state.roulettePile && state.roulettePile.length > 0) {
      player.hand.push(...state.roulettePile);
    }
    state.hasDrawnThisTurn = true;
    state.lastRoulette = {
      victimName: player.name,
      victimId: player.id,
      targetColor: state.rouletteTargetColor,
      cards: [...(state.roulettePile || [])],
      drawnCount: state.roulettePile?.length || 0,
      timestamp: Date.now(),
    };
    checkAndStartMercy(state, playerIndex);
    finalizeEliminationIfNeeded(state, player.id);
    return state;
  }

  const card = state.deck.pop();
  if (!state.roulettePile) state.roulettePile = [];
  state.roulettePile.push(card);

  // Black / Wild cards do NOT stop the draw. Only matching target color stops it.
  const isMatch = Boolean(card.color && card.color === state.rouletteTargetColor);

  state.lastEvent = {
    id: 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    type: 'rouletteCardDrawn',
    playerIndex,
    playerName: player.name,
    card,
    isMatch,
    targetColor: state.rouletteTargetColor,
    count: state.roulettePile.length,
  };

  if (isMatch) {
    // Found target color!
    state.rouletteActive = false;
    // Add all cards from the roulette pile to the player's hand!
    player.hand.push(...state.roulettePile);
    state.hasDrawnThisTurn = true;
    state.lastRoulette = {
      victimName: player.name,
      victimId: player.id,
      targetColor: state.rouletteTargetColor,
      cards: [...state.roulettePile],
      drawnCount: state.roulettePile.length,
      timestamp: Date.now(),
    };
    checkAndStartMercy(state, playerIndex);
    finalizeEliminationIfNeeded(state, player.id);
  }

  return state;
}

function drawVoluntary(state, playerIndex) {
  if (state.status === 'finished') throw new Error('Game already finished');
  if (playerIndex !== state.currentPlayerIndex) throw new Error('Not your turn');
  if (state.rouletteActive) {
    return drawRouletteCard(state, playerIndex);
  }
  if (state.rouletteTargetColor) {
    throw new Error(`Cannot draw extra cards after finding target color in Color Roulette. You must play a ${state.rouletteTargetColor} card.`);
  }
  if (state.drawStack > 0) {
    throw new Error('A draw stack is active - use takeStackPenalty instead');
  }
  if (state.forcedPlayCardId) {
    throw new Error('You have already drawn and must play the mandatory legal card');
  }
  if (state.hasDrawnThisTurn) {
    throw new Error('Already drawn this turn');
  }

  const player = state.players[playerIndex];

  if (hasLegalMove(state, playerIndex)) {
    // Voluntary draw: holding at least one legal card, choose to draw 1 card.
    // Can freely choose to play or pass afterward.
    drawCards(state, playerIndex, 1);
    state.hasDrawnThisTurn = true;
    state.forcedPlayCardId = null;
  } else {
    // Forced draw: holding 0 legal cards. Must draw repeatedly until a playable card appears.
    let playableCard = null;
    while (true) {
      reshuffleIfNeeded(state, 1);
      if (state.deck.length === 0) break; // truly out of cards
      const card = state.deck.pop();
      player.hand.push(card);
      checkAndStartMercy(state, playerIndex);
      finalizeEliminationIfNeeded(state, player.id);
      if (player.eliminated || state.status === 'finished') break;
      if (isLegalPlayForEngine(state, card)) {
        playableCard = card;
        break;
      }
    }
    state.hasDrawnThisTurn = true;
    // Player is NOT forced to play the drawn card - they may play it or pass freely
    state.forcedPlayCardId = null;
  }

  return state;
}

function takeStackPenalty(state, playerIndex) {
  if (state.status === 'finished') throw new Error('Game already finished');
  if (playerIndex !== state.currentPlayerIndex) throw new Error('Not your turn');
  if (!state.drawStack || state.drawStack <= 0) throw new Error('No active draw stack to take');
  const { amount, canPlayAfter } = stacking.resolveStackTaken(state);
  drawCards(state, playerIndex, amount);
  state.lastEvent = {
    id: `penalty-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'penaltyDraw',
    targetPlayerId: state.players[playerIndex].id,
    targetPlayerName: state.players[playerIndex].name,
    count: amount,
  };
  finalizeEliminationIfNeeded(state, state.players[playerIndex].id);
  if (state.status === 'finished') return state;

  const player = state.players[playerIndex];

  if (!canPlayAfter) {
    // Stack ended with a black card (+6, +10, wildReverseDraw4):
    // The player loses their turn immediately, NO follow-up play allowed.
    if (player.hand.length >= 26) {
      // Exceeded 25 cards (26+) and has no follow-up play: eliminated!
      player.eliminated = true;
      player.eliminatedReason = 'mercy_rule';
      player.setAsideHand = player.hand;
      player.hand = [];
      delete state.mercyProcesses[player.id];
      if (!checkWinCondition(state)) {
        ensureCurrentPlayerValid(state);
      }
    } else {
      advanceTurn(state);
    }
  } else {
    // Stack ended with a colored card (+2 or colored +4):
    // Player took the penalty, now MAY play a legal card or pass.
    state.hasDrawnThisTurn = true;
    state.forcedPlayCardId = null;
  }
  return state;
}

function endTurnVoluntary(state, playerIndex) {
  if (state.status === 'finished') throw new Error('Game already finished');
  if (playerIndex !== state.currentPlayerIndex) throw new Error('Not your turn');
  if (state.rouletteActive) {
    throw new Error('Cannot pass during Color Roulette: click the deck to reveal cards until the target color is found');
  }
  if (state.rouletteTargetColor) {
    throw new Error(`Cannot pass: you must play a ${state.rouletteTargetColor} card from Color Roulette`);
  }
  if (state.drawStack > 0) {
    throw new Error('Cannot pass while a draw stack is active - you must stack a card or take the penalty first');
  }
  if (state.forcedPlayCardId) {
    throw new Error('Cannot pass: you must play the card drawn from the forced draw');
  }
  if (!state.hasDrawnThisTurn && !state.hasPlayedThisTurn) {
    throw new Error('Cannot pass without drawing or playing first');
  }

  const player = state.players[playerIndex];
  const proc = state.mercyProcesses[player.id];

  if (player.hand.length >= 26) {
    // Player voluntarily ends turn while still holding > 25 cards (26+): eliminated!
    player.eliminated = true;
    player.eliminatedReason = 'mercy_rule';
    player.setAsideHand = player.hand;
    player.hand = [];
    delete state.mercyProcesses[player.id];
    if (!checkWinCondition(state)) {
      ensureCurrentPlayerValid(state);
    }
  } else {
    if (proc) {
      mercy.playerEndsTurn(proc, player.hand.length);
      finalizeEliminationIfNeeded(state, player.id);
      if (state.status === 'finished') return state;
      delete state.mercyProcesses[player.id];
    }
    advanceTurn(state);
  }
  return state;
}

function expireDiggingOut(state, playerId) {
  const proc = state.mercyProcesses[playerId];
  if (proc) mercy.diggingOutTimeExpired(proc, getNow(state));
}

function castMercyVote(state, playerId, voterId, vote) {
  const proc = state.mercyProcesses[playerId];
  if (!proc) throw new Error('No active mercy process for this player');
  mercy.castVote(proc, voterId, vote, getNow(state));
  finalizeEliminationIfNeeded(state, playerId);
}

function expireVoting(state, playerId) {
  const proc = state.mercyProcesses[playerId];
  if (proc) mercy.votingTimeExpired(proc, getNow(state));
}

function expireFinalWindow(state, playerId) {
  const proc = state.mercyProcesses[playerId];
  if (!proc) return;
  const player = state.players.find(p => p.id === playerId);
  mercy.finalWindowTimeExpired(proc, player.hand.length);
  finalizeEliminationIfNeeded(state, playerId);
}

function callUno(state, playerIndex) {
  const player = state.players[playerIndex];
  if (!player || player.eliminated) throw new Error('Invalid player');
  if (player.hand.length > 2) throw new Error('Can only call UNO with 2 or fewer cards');
  if (player.hand.length === 2 && !hasLegalMove(state, playerIndex)) {
    throw new Error('Cannot call UNO without a legal card to play down to 1');
  }
  if (!state.unoCalls) state.unoCalls = {};
  state.unoCalls[player.id] = true;
  return state;
}

function catchUno(state, catcherPlayerIndex, targetPlayerId) {
  const catcher = state.players[catcherPlayerIndex];
  if (!catcher || catcher.eliminated) throw new Error('Invalid catcher');

  if (!state.unoCatchOpportunity || state.unoCatchOpportunity.playerId !== targetPlayerId) {
    throw new Error('No active UNO catch opportunity for this player');
  }

  if (getNow(state) > state.unoCatchOpportunity.expiresAt) {
    state.unoCatchOpportunity = null;
    throw new Error('UNO catch opportunity has expired');
  }

  const targetIdx = state.players.findIndex(p => p.id === targetPlayerId);
  if (targetIdx === -1) throw new Error('Target player not found');

  // Penalize target player: draw 2 penalty cards
  drawCards(state, targetIdx, 2);

  if (state.unoCalls) delete state.unoCalls[targetPlayerId];
  state.unoCatchOpportunity = null;

  return state;
}

function peekHand(state, playerIndex, targetPlayerId) {
  const player = state.players[playerIndex];
  if (!player || player.eliminated) throw new Error('Cannot peek');
  if (!state.peekCharges) state.peekCharges = {};
  const current = state.peekCharges[player.id] ?? 3;
  if (current <= 0) throw new Error('No peek charges remaining');
  state.peekCharges[player.id] = current - 1;
  return state;
}

function addLatePlayer(state, playerName, customId = null) {
  if (state.status !== 'playing') throw new Error('Game is not in progress');
  if (state.players.length >= 10) throw new Error('Maximum of 10 players reached.');
  const newIndex = state.players.length;
  const newId = customId || ('p' + newIndex);
  if (state.players.some(p => p.id === newId)) {
    throw new Error(`Player ID "${newId}" already exists.`);
  }
  const cleanName = (playerName || 'Player').trim() || 'Player';
  const newPlayer = {
    id: newId,
    name: cleanName,
    hand: [],
    eliminated: false,
  };
  for (let i = 0; i < 7; i++) {
    reshuffleIfNeeded(state, 1);
    if (state.deck.length > 0) newPlayer.hand.push(state.deck.pop());
  }
  state.players.push(newPlayer);
  if (!state.peekCharges) state.peekCharges = {};
  state.peekCharges[newId] = 3;
  if (!state.unoCalls) state.unoCalls = {};
  state.lastEvent = {
    id: 'latejoin_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
    type: 'playerLateJoined',
    playerId: newId,
    playerName: newPlayer.name,
  };
  return { state, newPlayerId: newId };
}

function wrapCreateGame(names, playerIds = null) {
  const state = createGame(names, playerIds);
  state.mercyProcesses = {};
  state.moveCount = 0;
  state._skipTurnAdvance = false;
  state.hasDrawnThisTurn = false;
  state.hasPlayedThisTurn = false;
  state.forcedPlayCardId = null;
  state.roulettePile = [];
  state.rouletteTargetColor = null;
  state.rouletteActive = false;
  state.lastRoulette = null;
  state.unoCalls = {};
  state.unoCatchOpportunity = null;
  state.peekCharges = {};
  for (const p of state.players) {
    state.peekCharges[p.id] = 3;
  }
  return state;
}

module.exports = {
  addLatePlayer,
  createGame: wrapCreateGame,
  playCard,
  drawVoluntary,
  drawRouletteCard,
  takeStackPenalty,
  endTurnVoluntary,
  callUno,
  catchUno,
  peekHand,
  expireDiggingOut,
  castMercyVote,
  expireVoting,
  expireFinalWindow,
  getCurrentPlayer,
  topOfDiscard,
  checkWinCondition,
  hasLegalMove,
};