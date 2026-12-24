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

// ─────────────────────────────────────────────────────────────────────────────
// TEST 5: Playing last card as 7 or 0 wins immediately (no swap/pass)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n=== TEST 5: Last Card 7/0 Immediate Win ===');
{
  const state = engine.createGame(['Alice', 'Bob'], ['p0', 'p2']);
  assert.strictEqual(state.players[0].id, 'p0');
  assert.strictEqual(state.players[1].id, 'p2', 'Custom player IDs should be preserved');
  state.currentPlayerIndex = 0;
  state.currentColor = 'red';
  state.discardPile = [{ id: 'top', color: 'red', type: 'number', value: 5 }];
  state.players[0].hand = [{ id: 'last_7', color: 'red', type: 'number', value: 7 }];
  state.players[1].hand = [
    { id: 'b1', color: 'blue', type: 'number', value: 1 },
    { id: 'b2', color: 'blue', type: 'number', value: 2 },
  ];

  engine.playCard(state, 0, 'last_7', { swapTargetIndex: 1 });
  assert.strictEqual(state.status, 'finished', 'Game should finish immediately');
  assert.strictEqual(state.winnerId, 'p0', 'Alice (p0) should be declared winner');
  assert.strictEqual(state.players[0].hand.length, 0, 'Winner hand should remain empty');
  assert.strictEqual(state.players[1].hand.length, 2, 'Bob hand should not be swapped with empty hand');
  console.log('PASS - Playing last card as 7 wins immediately without swapping empty hand');
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST 6: Mercy Rule triggers when 7 swap gives another player >= 26 cards
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n=== TEST 6: Mercy Rule on 7 Swap / 0 Pass ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.currentPlayerIndex = 0;
  state.currentColor = 'red';
  state.discardPile = [{ id: 'top', color: 'red', type: 'number', value: 5 }];
  state.players[0].hand = [{ id: 'a_7', color: 'red', type: 'number', value: 7 }];
  for (let i = 0; i < 26; i++) {
    state.players[0].hand.push({ id: `a_x_${i}`, color: 'blue', type: 'number', value: i % 10 });
  }
  state.players[1].hand = [{ id: 'b_1', color: 'green', type: 'number', value: 1 }];

  engine.playCard(state, 0, 'a_7', { swapTargetIndex: 1 });
  assert.strictEqual(state.players[1].hand.length, 26, 'Bob should now hold 26 cards');
  assert.ok(state.mercyProcesses['p1'], 'Bob should have an active Mercy Rule process after receiving 26 cards');
  console.log('PASS - Mercy Rule started for player receiving 26+ cards from a 7 swap');
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST 7: Turn enforcement and double-tap takeStackPenalty guard
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n=== TEST 7: Turn Enforcement & Double-Tap Stack Guard ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.currentPlayerIndex = 0;
  state.currentColor = 'red';
  state.discardPile = [{ id: 'top', color: 'red', type: 'number', value: 5 }];
  state.players[1].hand = [{ id: 'b_card', color: 'red', type: 'number', value: 2 }];

  assert.throws(() => {
    engine.playCard(state, 1, 'b_card');
  }, /Not your turn/, 'Out-of-turn playCard should throw');

  // Test black card stack with color: undefined (simulating Firebase stripping null)
  state.drawStack = 10;
  state.drawStackTopCard = { id: 'wd10', type: 'wildDraw10' }; // color omitted/undefined
  state.currentPlayerIndex = 1;
  engine.takeStackPenalty(state, 1);
  assert.strictEqual(state.currentPlayerIndex, 0, 'Black +10 (even with undefined color) must end victim turn');
  assert.throws(() => {
    engine.takeStackPenalty(state, 0);
  }, /No active draw stack/, 'Double-tap takeStackPenalty must throw instead of skipping');
  console.log('PASS - Out-of-turn rejected, undefined-color black card ends turn, double-tap guarded');
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST 8: Pre-mutation validation for 7 swap & wild/roulette colors
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n=== TEST 8: Pre-Mutation Option & Color Validation ===');
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.currentPlayerIndex = 0;
  state.currentColor = 'red';
  state.discardPile = [{ id: 'top', color: 'red', type: 'number', value: 5 }];
  state.players[0].hand = [
    { id: 'a_7', color: 'red', type: 'number', value: 7 },
    { id: 'a_wd6', color: null, type: 'wildDraw6' },
    { id: 'a_cr', color: null, type: 'colorRoulette' },
  ];

  // Missing swapTargetIndex must throw AND leave hand & discardPile untouched
  assert.throws(() => {
    engine.playCard(state, 0, 'a_7', {});
  }, /swapTargetIndex/);
  assert.strictEqual(state.players[0].hand.length, 3, 'Hand must not lose 7 on failed validation');
  assert.strictEqual(state.discardPile.length, 1, 'Discard pile must not gain 7 on failed validation');

  // Invalid wild chosenColor must throw AND leave hand & discardPile untouched
  assert.throws(() => {
    engine.playCard(state, 0, 'a_wd6', { chosenColor: 'purple' });
  }, /Invalid chosenColor/);
  assert.strictEqual(state.players[0].hand.length, 3, 'Hand must not lose wild on invalid color');
  assert.strictEqual(state.discardPile.length, 1, 'Discard pile must not gain wild on invalid color');

  // Invalid rouletteColor must throw AND leave hand & discardPile untouched
  assert.throws(() => {
    engine.playCard(state, 0, 'a_cr', { rouletteColor: 'black' });
  }, /rouletteColor/);
  assert.strictEqual(state.players[0].hand.length, 3, 'Hand must not lose roulette on invalid color');
  assert.strictEqual(state.discardPile.length, 1, 'Discard pile must not gain roulette on invalid color');

  console.log('PASS - Invalid 7/wild/roulette options throw without corrupting hand or discardPile');
}

console.log('\nALL UNO AND MERCY TESTS PASSED PERFECTLY!');
