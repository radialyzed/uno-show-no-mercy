// deck.js
// Builds and shuffles the 168-card UNO No Mercy deck.

const COLORS = ['red', 'yellow', 'green', 'blue'];

/**
 * Each card is represented as an object:
 * { id, type, color, value }
 *
 * type: 'number' | 'draw2' | 'draw4' | 'skip' | 'skipEveryone' | 'reverse'
 *       | 'discardAll' | 'wild' | 'wildDraw4' | 'wildReverseDraw4'
 *       | 'wildDraw6' | 'wildDraw10' | 'colorRoulette'
 *
 * color: 'red' | 'yellow' | 'green' | 'blue' | null (null = wild/colorless)
 * value: number (for number cards, 0-9) or draw amount (for draw cards) or null
 */

let _idCounter = 0;
function makeCard(type, color, value = null) {
  _idCounter += 1;
  return { id: `c${_idCounter}`, type, color, value };
}

function buildDeck() {
  _idCounter = 0;
  const deck = [];

  for (const color of COLORS) {
    // Number cards 0-9, two of each (20 per color)
    for (let n = 0; n <= 9; n++) {
      deck.push(makeCard('number', color, n));
      deck.push(makeCard('number', color, n));
    }

    // Draw 2 x2 per color (8 total)
    for (let i = 0; i < 2; i++) deck.push(makeCard('draw2', color, 2));

    // Draw 4 (colored, not wild) x2 per color (8 total)
    for (let i = 0; i < 2; i++) deck.push(makeCard('draw4', color, 4));

    // Skip x3 per color (12 total)
    for (let i = 0; i < 3; i++) deck.push(makeCard('skip', color, null));

    // Skip Everyone x2 per color (8 total)
    for (let i = 0; i < 2; i++) deck.push(makeCard('skipEveryone', color, null));

    // Reverse x3 per color (12 total)
    for (let i = 0; i < 3; i++) deck.push(makeCard('reverse', color, null));

    // Discard All x1 per color (4 total)
    deck.push(makeCard('discardAll', color, null));
  }

  // Wild cards (colorless) - 36 total
  for (let i = 0; i < 8; i++) deck.push(makeCard('wildReverseDraw4', null, 4));
  for (let i = 0; i < 8; i++) deck.push(makeCard('colorRoulette', null, null));
  for (let i = 0; i < 10; i++) deck.push(makeCard('wildDraw6', null, 6));
  for (let i = 0; i < 10; i++) deck.push(makeCard('wildDraw10', null, 10));

  // Confirmed distribution (168 total):
  // Numbers: 80 (20/color x4)
  // Color Actions: 52 (13/color x4: draw2=2, draw4=2, skip=3, skipEveryone=2, reverse=3, discardAll=1)
  // Wilds: 36 (wildReverseDraw4=8, colorRoulette=8, wildDraw6=10, wildDraw10=10)
  // NOTE: there is no plain colorless "Wild" card in this distribution -
  // color changing in this deck happens via the wild action cards above.

  return deck;
}

function shuffle(deck) {
  const arr = deck.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

module.exports = { buildDeck, shuffle, COLORS };

// Quick self-check when run directly: node deck.js
if (require.main === module) {
  const deck = buildDeck();
  console.log('Total cards:', deck.length);
  const counts = {};
  for (const c of deck) counts[c.type] = (counts[c.type] || 0) + 1;
  console.log(counts);
}