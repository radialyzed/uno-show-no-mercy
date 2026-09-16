// test_specialEffects.js
// Run with: node test_specialEffects.js

const {
    applyZeroPass,
    applySevenSwap,
    applySkip,
    applyReverse,
    applyDiscardAll,
    applyColorRoulette,
  } = require('./specialEffects');
  
  function check(label, actual, expected) {
    const pass = JSON.stringify(actual) === JSON.stringify(expected);
    console.log(`${pass ? 'PASS' : 'FAIL'} - ${label}`);
    if (!pass) {
      console.log('  expected:', JSON.stringify(expected));
      console.log('  actual  :', JSON.stringify(actual));
    }
  }
  
  function makeTestState() {
    return {
      players: [
        { id: 'p0', name: 'Alice', hand: ['A1', 'A2'], eliminated: false },
        { id: 'p1', name: 'Bob', hand: ['B1', 'B2'], eliminated: false },
        { id: 'p2', name: 'Charlie', hand: ['C1', 'C2'], eliminated: false },
        { id: 'p3', name: 'Dave', hand: ['D1', 'D2'], eliminated: false },
      ],
      currentPlayerIndex: 0,
      direction: 1,
      deck: [],
    };
  }
  
  console.log('--- 0: pass hands forward (direction = 1) ---');
  {
    const state = makeTestState();
    applyZeroPass(state);
    // direction 1: everyone passes to the next player, so player k receives
    // from player (k-1). Alice(0) receives from Dave(3), Bob(1) receives from Alice(0), etc.
    check('Alice receives Dave\'s hand', state.players[0].hand, ['D1', 'D2']);
    check('Bob receives Alice\'s hand', state.players[1].hand, ['A1', 'A2']);
    check('Charlie receives Bob\'s hand', state.players[2].hand, ['B1', 'B2']);
    check('Dave receives Charlie\'s hand', state.players[3].hand, ['C1', 'C2']);
  }
  
  console.log('');
  console.log('--- 0: pass hands reversed (direction = -1) ---');
  {
    const state = makeTestState();
    state.direction = -1;
    applyZeroPass(state);
    // direction -1: everyone passes to the previous player, so player k
    // receives from player (k+1). Alice(0) receives from Bob(1), etc.
    check('Alice receives Bob\'s hand', state.players[0].hand, ['B1', 'B2']);
    check('Dave receives Alice\'s hand', state.players[3].hand, ['A1', 'A2']);
  }
  
  console.log('');
  console.log('--- 7: swap hands ---');
  {
    const state = makeTestState();
    applySevenSwap(state, 0, 2); // Alice swaps with Charlie
    check('Alice gets Charlie\'s hand', state.players[0].hand, ['C1', 'C2']);
    check('Charlie gets Alice\'s hand', state.players[2].hand, ['A1', 'A2']);
  }
  
  console.log('');
  console.log('--- Skip: skips next player ---');
  {
    const state = makeTestState();
    state.currentPlayerIndex = 0; // Alice's turn
    applySkip(state);
    // Skip should move past Bob(1) straight to Charlie(2)
    check('Turn lands on Charlie (index 2) after skipping Bob', state.currentPlayerIndex, 2);
  }
  
  console.log('');
  console.log('--- Reverse: flips direction (4 players, no auto-skip) ---');
  {
    const state = makeTestState();
    applyReverse(state);
    check('Direction flips from 1 to -1', state.direction, -1);
  }
  
  console.log('');
  console.log('--- Reverse: acts as skip in 2-player game ---');
  {
    const state = makeTestState();
    state.players = state.players.slice(0, 2); // only Alice & Bob
    state.currentPlayerIndex = 0;
    applyReverse(state);
    check('Direction still flips', state.direction, -1);
    check('Turn skips back to Alice (acts as skip)', state.currentPlayerIndex, 0);
  }
  
  console.log('');
  console.log('--- Discard All ---');
  {
    const state = makeTestState();
    state.players[0].hand = [
      { color: 'red', type: 'number', value: 3 },
      { color: 'blue', type: 'number', value: 5 },
      { color: 'red', type: 'skip' },
      { color: 'red', type: 'discardAll' },
    ];
    const discardPile = [];
    const count = applyDiscardAll(state, 0, 'red', discardPile);
    check('3 red cards discarded', count, 3);
    check('Only blue card remains in hand', state.players[0].hand, [{ color: 'blue', type: 'number', value: 5 }]);
    check('Discard pile has the 3 red cards', discardPile.length, 3);
  }
  
  console.log('');
  console.log('--- Color Roulette ---');
  {
    const state = makeTestState();
    state.players[1].hand = [];
    state.deck = [
      { color: 'red', type: 'number', value: 1 },
      { color: 'blue', type: 'number', value: 2 },
      { color: 'green', type: 'number', value: 3 },
      { color: 'yellow', type: 'number', value: 9 }, // this will be "drawn first" since we pop from end
    ];
    // deck.pop() takes from the END of the array, so order drawn will be:
    // yellow-9, green-3, blue-2, red-1 (popped in that order)
    const revealed = applyColorRoulette(state, 1, 'blue');
    // Should reveal yellow-9, green-3, blue-2 and stop (blue matches)
    check('Revealed 3 cards until blue found', revealed.length, 3);
    check('Bob\'s hand now has those 3 cards', state.players[1].hand.length, 3);
    check('Remaining deck has 1 card left', state.deck.length, 1);
  }