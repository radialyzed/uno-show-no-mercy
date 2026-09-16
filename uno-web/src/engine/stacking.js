// stacking.js (ESM version for browser use)

export const DRAW_VALUES = {
  draw2: 2,
  draw4: 4,
  wildReverseDraw4: 4,
  wildDraw6: 6,
  wildDraw10: 10,
};

export function isStackableDrawCard(card) {
  return Object.prototype.hasOwnProperty.call(DRAW_VALUES, card.type);
}

export function isBlackCard(card) {
  return card.color === null;
}

export function canStackOnto(card, topStackCard) {
  if (!isStackableDrawCard(card)) return false;
  if (topStackCard === null) return true;

  const cardValue = DRAW_VALUES[card.type];
  const topValue = DRAW_VALUES[topStackCard.type];

  const isFourFamily = (t) => t === 'draw4' || t === 'wildReverseDraw4';
  if (isFourFamily(card.type) && isFourFamily(topStackCard.type)) {
    return true;
  }

  return cardValue >= topValue;
}

export function playStackCard(state, card) {
  const topStackCard = state.drawStackTopCard || null;
  if (!canStackOnto(card, topStackCard)) {
    throw new Error(`Cannot stack ${card.type} onto ${topStackCard ? topStackCard.type : 'nothing'}`);
  }

  state.drawStack = (state.drawStack || 0) + DRAW_VALUES[card.type];
  state.drawStackTopCard = card;
}

export function resolveStackTaken(state) {
  const amount = state.drawStack || 0;
  const lastCard = state.drawStackTopCard || null;

  const canPlayAfter = lastCard ? !isBlackCard(lastCard) : true;

  state.drawStack = 0;
  state.drawStackTopCard = null;

  return { amount, canPlayAfter };
}
