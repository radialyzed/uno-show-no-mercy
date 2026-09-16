// deck.js (ESM version for browser use)
// Builds and shuffles the 168-card UNO No Mercy deck.
// Logic identical to the Node version - kept in sync manually.

export const COLORS = ['red', 'yellow', 'green', 'blue'];

let _idCounter = 0;
function makeCard(type, color, value = null) {
  _idCounter += 1;
  return { id: `c${_idCounter}`, type, color, value };
}

export function buildDeck() {
  _idCounter = 0;
  const deck = [];

  for (const color of COLORS) {
    for (let n = 0; n <= 9; n++) {
      deck.push(makeCard('number', color, n));
      deck.push(makeCard('number', color, n));
    }
    for (let i = 0; i < 2; i++) deck.push(makeCard('draw2', color, 2));
    for (let i = 0; i < 2; i++) deck.push(makeCard('draw4', color, 4));
    for (let i = 0; i < 3; i++) deck.push(makeCard('skip', color, null));
    for (let i = 0; i < 2; i++) deck.push(makeCard('skipEveryone', color, null));
    for (let i = 0; i < 3; i++) deck.push(makeCard('reverse', color, null));
    deck.push(makeCard('discardAll', color, null));
  }

  for (let i = 0; i < 8; i++) deck.push(makeCard('wildReverseDraw4', null, 4));
  for (let i = 0; i < 8; i++) deck.push(makeCard('colorRoulette', null, null));
  for (let i = 0; i < 10; i++) deck.push(makeCard('wildDraw6', null, 6));
  for (let i = 0; i < 10; i++) deck.push(makeCard('wildDraw10', null, 10));

  return deck;
}

export function shuffle(deck) {
  const arr = deck.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
