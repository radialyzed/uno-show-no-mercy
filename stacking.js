// stacking.js
// Handles the draw-stack mechanic: +2, +4 (colored + wildReverseDraw4),
// +6, +10, and Color Roulette (which never stacks).
//
// FAMILY RULES (confirmed):
// - '+2 family': draw2 only. Can be answered by draw2, draw4 (either kind),
//   wildDraw6, or wildDraw10 (equal or higher value).
// - '+4 family': draw4 (colored) and wildReverseDraw4 (black) are
//   MUTUALLY interchangeable - either can answer the other. Can also be
//   answered by wildDraw6 or wildDraw10 (higher value).
// - '+6 family': wildDraw6 only (always black). Can be answered by
//   wildDraw6 or wildDraw10.
// - '+10 family': wildDraw10 only. Can only be answered by wildDraw10.
// - colorRoulette: NOT stackable onto, and cannot stack onto an active
//   draw stack either. It's a completely separate, non-stacking mechanic.
//
// TURN-LOSS RULE (confirmed):
// When a player takes the accumulated stack (because they can't/won't
// respond), whether they still get to play afterward depends on the
// TYPE of the last (unanswered) card in the chain:
// - last card was a COLORED draw2 or draw4 -> drawer may still play a
//   legal card afterward (turn continues)
// - last card was BLACK (wildReverseDraw4, wildDraw6, wildDraw10) ->
//   drawer's turn ends immediately, no play

const DRAW_VALUES = {
    draw2: 2,
    draw4: 4,
    wildReverseDraw4: 4,
    wildDraw6: 6,
    wildDraw10: 10,
  };
  
  // Returns true if `card` is a draw-stack type card at all (not colorRoulette).
  function isStackableDrawCard(card) {
    return Object.prototype.hasOwnProperty.call(DRAW_VALUES, card.type);
  }
  
  // Returns true if `card` is black/wild (for the turn-loss rule).
  function isBlackCard(card) {
    return card.color === null;
  }
  
  // Can `card` be played to respond to (stack onto) the current top-of-stack card?
  // `topStackCard` is the last card that was added to the active draw stack
  // (or null if no stack is active yet).
  function canStackOnto(card, topStackCard) {
    if (!isStackableDrawCard(card)) return false;
    if (topStackCard === null) return true; // starting a fresh stack always OK
  
    const cardValue = DRAW_VALUES[card.type];
    const topValue = DRAW_VALUES[topStackCard.type];
  
    // Special case: +4 family (draw4 <-> wildReverseDraw4) are always
    // mutually compatible regardless of value comparison (both are value 4
    // anyway, but stated explicitly per the confirmed rule).
    const isFourFamily = (t) => t === 'draw4' || t === 'wildReverseDraw4';
    if (isFourFamily(card.type) && isFourFamily(topStackCard.type)) {
      return true;
    }
  
    // General rule: equal or higher value only.
    return cardValue >= topValue;
  }
  
  // Starts or adds to a draw stack in game state.
  // Call this when a player plays a stackable draw card.
  function playStackCard(state, card) {
    const topStackCard = state.drawStackTopCard || null;
    if (!canStackOnto(card, topStackCard)) {
      throw new Error(`Cannot stack ${card.type} onto ${topStackCard ? topStackCard.type : 'nothing'}`);
    }
  
    state.drawStack = (state.drawStack || 0) + DRAW_VALUES[card.type];
    state.drawStackTopCard = card; // remember the last card played, for turn-loss rule
  }
  
  // Resolves a player taking the current draw stack (they couldn't or chose
  // not to respond). Returns info about whether they still get to play.
  // Does NOT mutate hands/deck itself - caller should draw `amount` cards
  // for the player, then check `canPlayAfter` to decide if a follow-up
  // play is allowed this turn.
  function resolveStackTaken(state) {
    const amount = state.drawStack || 0;
    const lastCard = state.drawStackTopCard || null;
  
    const canPlayAfter = lastCard ? !isBlackCard(lastCard) : true;
  
    // Clear the stack now that it's been resolved.
    state.drawStack = 0;
    state.drawStackTopCard = null;
  
    return { amount, canPlayAfter };
  }
  
  module.exports = {
    DRAW_VALUES,
    isStackableDrawCard,
    isBlackCard,
    canStackOnto,
    playStackCard,
    resolveStackTaken,
  };