// test_uno_and_mercy.js
// Validates:
// 1. Uno shoutout allowed ONLY when holding 2 cards AND holding a legal move to play down to 1
// 2. Drawing when holding unplayable cards never forces mandatory play
// 3. Digging out eliminates player immediately if turn ends with >25 cards
// 4. Digging out marks player safe if hand drops to <= 25 cards

const assert = require('assert');
const engine = require('./engine');
const mercy = require('./mercyRule');

function makeCard(type, color = null, value = null, id = 'c_' + Math.random().toString(36).substr(2, 6)) {
  return { id, type, color, value };
}

console.log('=== TEST 1: UNO Call Validation ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.status = 'playing';
  state.currentPlayerIndex = 0; // Alice's turn
  state.currentColor = 'green';
  state.discardPile = [makeCard('number', 'green', 4)];

  const alice = state.players[0];
  // Alice has 2 cards, but neither matches Green 4: Blue 0 and Yellow 0
  alice.hand = [
    makeCard('number', 'blue', 0, 'blue_0'),
    makeCard('number', 'yellow', 0, 'yellow_0'),
  ];

  // Attempting to call UNO without a legal move MUST throw
  let unoError = false;
  try {
    engine.callUno(state, 0);
  } catch (err) {
    unoError = true;
    assert(err.message.includes('Cannot call UNO without a legal card'), err.message);
  }
  assert.strictEqual(unoError, true, 'Alice cannot call UNO when she cannot play down to 1');
  console.log('PASS - Cannot call UNO with 2 cards when having no legal play');

  // Give Alice a legal green card
  alice.hand[1] = makeCard('number', 'green', 9, 'green_9');
  engine.callUno(state, 0);
  assert.strictEqual(state.unoCalls[alice.id], true, 'Alice should be able to call UNO when holding a legal play');
  console.log('PASS - Calling UNO succeeds when holding 2 cards with a legal play');
}

console.log('\n=== TEST 2: Drawing Card Does Not Force Play ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.status = 'playing';
  state.currentPlayerIndex = 0;
  state.currentColor = 'green';
  state.discardPile = [makeCard('number', 'green', 4)];

  const alice = state.players[0];
  alice.hand = [
    makeCard('number', 'blue', 0, 'blue_0'),
    makeCard('number', 'yellow', 0, 'yellow_0'),
  ];

  // Deck has a Wild Draw 10
  state.deck = [
    makeCard('wildDraw10', null, null, 'drawn_wd10')
  ];

  engine.drawVoluntary(state, 0);

  assert.strictEqual(alice.hand.length, 3, 'Hand size should be 3');
  assert.strictEqual(state.forcedPlayCardId, null, 'Forced play must NEVER be set on drawn card');
  assert.strictEqual(state.hasDrawnThisTurn, true);

  // Alice can choose to pass instead of being forced to play the +10!
  engine.endTurnVoluntary(state, 0);
  assert.strictEqual(state.currentPlayerIndex, 1, 'Turn successfully passed to Bob');
  console.log('PASS - Drawing a playable card gives freedom to play or pass without forced play');
}

console.log('\n=== TEST 3: Digging Out Elimination (Failed to Dig Out) ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.status = 'playing';
  state.currentPlayerIndex = 1; // Bob's turn
  state.currentColor = 'red';
  state.discardPile = [makeCard('number', 'red', 5)];

  const bob = state.players[1];
  bob.hand = [];
  for (let i = 0; i < 31; i++) bob.hand.push(makeCard('number', 'blue', 2, `b1_${i}`));
  bob.hand.push(makeCard('reverse', 'red', null, 'b1_rev_1'));
  bob.hand.push(makeCard('reverse', 'red', null, 'b1_rev_2'));
  bob.hand.push(makeCard('number', 'red', 8, 'b1_red_8')); // 34 cards

  const others = state.players.filter(p => p.id !== bob.id).map(p => p.id);
  state.mercyProcesses[bob.id] = mercy.startMercyCheck(bob.id, others);

  // Move 1: Reload
  engine.playCard(state, 1, 'b1_rev_1');
  // Move 2: Reload
  engine.playCard(state, 1, 'b1_rev_2');
  // Move 3: Red 8 (move ends, still 31 cards)
  engine.playCard(state, 1, 'b1_red_8');

  assert.strictEqual(bob.eliminated, true, 'Bob must be eliminated when move ends while holding >25 cards');
  assert.strictEqual(state.status, 'finished', 'Game should finish when opponent eliminated in 2-player');
  assert.strictEqual(state.winnerId, state.players[0].id, 'Alice wins');
  console.log('PASS - Bob eliminated immediately when move ended with >25 cards');
}

console.log('\n=== TEST 4: Digging Out Recovery (Successful Dig Out) ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.status = 'playing';
  state.currentPlayerIndex = 1; // Bob's turn
  state.currentColor = 'red';
  state.discardPile = [makeCard('number', 'red', 5)];

  const bob = state.players[1];
  bob.hand = [];
  for (let i = 0; i < 19; i++) bob.hand.push(makeCard('number', 'blue', 2, `b2_b_${i}`));
  for (let i = 0; i < 6; i++) bob.hand.push(makeCard('number', 'red', 3, `b2_r_${i}`));
  bob.hand.push(makeCard('reverse', 'red', null, 'b2_rev_1'));
  bob.hand.push(makeCard('discardAll', 'red', null, 'b2_discard_all')); // 27 cards total

  const others = state.players.filter(p => p.id !== bob.id).map(p => p.id);
  state.mercyProcesses[bob.id] = mercy.startMercyCheck(bob.id, others);

  // Move 1: Reload
  engine.playCard(state, 1, 'b2_rev_1');
  // Move 2: Discard All Red -> removes 6 cards -> drops to 19 cards (<= 25)
  engine.playCard(state, 1, 'b2_discard_all');

  assert.strictEqual(bob.eliminated, false, 'Bob should NOT be eliminated');
  assert.strictEqual(bob.hand.length, 19, 'Hand should be 19 cards');
  assert.strictEqual(state.mercyProcesses[bob.id], undefined, 'Mercy process should be cleared');
  assert.strictEqual(state.currentPlayerIndex, 0, 'Turn should pass to Alice');
  console.log('PASS - Bob successfully dug out, was marked safe, and turn passed to Alice');
}

console.log('\nALL UNO AND MERCY TESTS PASSED PERFECTLY!');
