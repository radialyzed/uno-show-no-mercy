// test_gameState.js
// Quick sanity check for gameState.js - run with: node test_gameState.js

const { createGame, topOfDiscard, getCurrentPlayer, isLegalPlay } = require('./gameState');

const state = createGame(['Alice', 'Bob', 'Charlie', 'Dave']);

console.log('--- New game created ---');
console.log('Starting card:', topOfDiscard(state));
console.log('Current color:', state.currentColor);
console.log('Draw pile size:', state.deck.length);
console.log('');

for (const p of state.players) {
  console.log(`${p.name}'s hand (${p.hand.length} cards):`, p.hand.map(c => `${c.color || 'black'}-${c.type}${c.value != null ? '-' + c.value : ''}`));
}

console.log('');
console.log('Current player:', getCurrentPlayer(state).name);

// Check legality of each card in current player's hand
const cur = getCurrentPlayer(state);
console.log('');
console.log('Legal plays for', cur.name + ':');
for (const card of cur.hand) {
  const legal = isLegalPlay(state, card);
  console.log(`  ${card.color || 'black'}-${card.type}${card.value != null ? '-' + card.value : ''} -> ${legal ? 'LEGAL' : 'not legal'}`);
}  