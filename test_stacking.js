// test_stacking.js
// Run with: node test_stacking.js
// Manually constructs cards to test the stacking family rules and the
// colored-vs-black turn-loss rule, without needing a full game/deck.

const { canStackOnto, playStackCard, resolveStackTaken } = require('./stacking');

function card(type, color = null) {
  return { id: 'test', type, color };
}

function check(label, actual, expected) {
  const pass = actual === expected;
  console.log(`${pass ? 'PASS' : 'FAIL'} - ${label} (expected ${expected}, got ${actual})`);
}

console.log('--- Basic value rules ---');
check('draw2 on nothing', canStackOnto(card('draw2', 'red'), null), true);
check('draw2 on draw2', canStackOnto(card('draw2', 'blue'), card('draw2', 'red')), true);
check('draw2 on wildDraw6 (too low)', canStackOnto(card('draw2', 'blue'), card('wildDraw6')), false);
check('wildDraw6 on draw2 (higher, ok)', canStackOnto(card('wildDraw6'), card('draw2', 'red')), true);
check('wildDraw10 on wildDraw6 (higher, ok)', canStackOnto(card('wildDraw10'), card('wildDraw6')), true);
check('wildDraw6 on wildDraw10 (too low)', canStackOnto(card('wildDraw6'), card('wildDraw10')), false);

console.log('');
console.log('--- +4 family special case ---');
check('draw4(colored) on wildReverseDraw4(black)', canStackOnto(card('draw4', 'red'), card('wildReverseDraw4')), true);
check('wildReverseDraw4 on draw4(colored)', canStackOnto(card('wildReverseDraw4'), card('draw4', 'blue')), true);
check('draw4 on draw4', canStackOnto(card('draw4', 'green'), card('draw4', 'red')), true);
check('draw2 on draw4 (too low)', canStackOnto(card('draw2', 'red'), card('draw4', 'blue')), false);
check('wildDraw6 on wildReverseDraw4 (higher, ok)', canStackOnto(card('wildDraw6'), card('wildReverseDraw4')), true);

console.log('');
console.log('--- Full stack + take scenario: colored ender ---');
{
  const state = {};
  playStackCard(state, card('draw2', 'red'));      // stack = 2
  playStackCard(state, card('draw4', 'blue'));      // stack = 6 (4-family ok vs draw2? let's use a valid chain)
  console.log('Stack total so far:', state.drawStack, 'top:', state.drawStackTopCard.type);
  const result = resolveStackTaken(state);
  console.log('Drawer takes:', result.amount, '| can play after:', result.canPlayAfter);
  check('colored ender allows play after', result.canPlayAfter, true);
}

console.log('');
console.log('--- Full stack + take scenario: black ender ---');
{
  const state = {};
  playStackCard(state, card('draw2', 'red'));           // stack = 2
  playStackCard(state, card('wildDraw6'));               // stack = 8 (black, higher, ok)
  console.log('Stack total so far:', state.drawStack, 'top:', state.drawStackTopCard.type);
  const result = resolveStackTaken(state);
  console.log('Drawer takes:', result.amount, '| can play after:', result.canPlayAfter);
  check('black ender blocks play after', result.canPlayAfter, false);
}

console.log('');
console.log('--- Color Roulette should never be stackable ---');
check('colorRoulette on nothing', canStackOnto(card('colorRoulette'), null), false);
check('draw2 on colorRoulette', canStackOnto(card('draw2', 'red'), card('colorRoulette')), false);