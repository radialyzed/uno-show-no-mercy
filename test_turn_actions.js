// test_turn_actions.js
// Tests the mandatory forced-draw, voluntary-draw, and turn-passing enforcement rules.
// Run with: node test_turn_actions.js

const assert = require('assert');
const engine = require('./engine');
const { topOfDiscard, isLegalPlay } = require('./gameState');

console.log('=== Testing Turn Action Rules ===');

// --- Test 1: Cannot pass turn without drawing or playing first ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  let errorCaught = false;
  try {
    engine.endTurnVoluntary(state, state.currentPlayerIndex);
  } catch (err) {
    errorCaught = true;
    assert(err.message.includes('Cannot pass without drawing or playing first'), err.message);
  }
  assert.strictEqual(errorCaught, true, 'Passing before any action should be rejected');
  console.log('PASS - Passing before drawing or playing is rejected');
}

// --- Test 2: Voluntary draw allows passing freely afterwards ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  const player = state.players[state.currentPlayerIndex];
  // Ensure player has at least one legal card
  const top = topOfDiscard(state);
  player.hand.push({ id: 'guaranteed_legal', type: 'number', color: top.color, value: 9 });

  assert.strictEqual(engine.hasLegalMove(state, state.currentPlayerIndex), true);
  const handBefore = player.hand.length;

  engine.drawVoluntary(state, state.currentPlayerIndex);
  assert.strictEqual(player.hand.length, handBefore + 1, 'Voluntary draw should draw exactly 1 card');
  assert.strictEqual(state.hasDrawnThisTurn, true);
  assert.strictEqual(state.forcedPlayCardId, null);

  // Now voluntary pass is allowed
  const prevPlayerIdx = state.currentPlayerIndex;
  engine.endTurnVoluntary(state, prevPlayerIdx);
  assert.notStrictEqual(state.currentPlayerIndex, prevPlayerIdx, 'Turn should advance on pass');
  assert.strictEqual(state.hasDrawnThisTurn, false, 'hasDrawnThisTurn should reset on next turn');
  console.log('PASS - Voluntary draw allows freely passing afterwards');
}

// --- Test 3: Forced draw triggers when player has 0 legal cards ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  const player = state.players[state.currentPlayerIndex];

  // Set top card to blue 5, currentColor = blue
  state.discardPile = [{ id: 'top_card', type: 'number', color: 'blue', value: 5 }];
  state.currentColor = 'blue';

  // Make Alice's hand contain only red 1s (0 legal moves)
  player.hand = [
    { id: 'red_1_a', type: 'number', color: 'red', value: 1 },
    { id: 'red_1_b', type: 'number', color: 'red', value: 1 },
  ];

  assert.strictEqual(engine.hasLegalMove(state, state.currentPlayerIndex), false);

  // Trying to pass should be rejected
  let passError = false;
  try {
    engine.endTurnVoluntary(state, state.currentPlayerIndex);
  } catch (err) {
    passError = true;
  }
  assert.strictEqual(passError, true, 'Cannot pass with 0 legal cards before drawing');

  // Put a few unplayable cards on deck, then a playable blue card
  state.deck = [
    { id: 'playable_blue', type: 'number', color: 'blue', value: 2 }, // drawn last
    { id: 'unplayable_green_9', type: 'number', color: 'green', value: 9 }, // drawn second
    { id: 'unplayable_yellow_8', type: 'number', color: 'yellow', value: 8 }, // drawn first
  ];

  engine.drawVoluntary(state, state.currentPlayerIndex);

  // Player should have drawn 3 cards: yellow 8, green 9, blue 2
  assert.strictEqual(player.hand.length, 5);
  assert.strictEqual(state.forcedPlayCardId, 'playable_blue');
  assert.strictEqual(state.hasDrawnThisTurn, true);

  // Now, passing MUST be rejected because forcedPlayCardId is set
  let passAfterForcedError = false;
  try {
    engine.endTurnVoluntary(state, state.currentPlayerIndex);
  } catch (err) {
    passAfterForcedError = true;
    assert(err.message.includes('must play the card drawn from the forced draw'), err.message);
  }
  assert.strictEqual(passAfterForcedError, true, 'Passing must be rejected when forcedPlayCardId is active');

  // Playing a different card must also be rejected
  let wrongCardError = false;
  try {
    engine.playCard(state, state.currentPlayerIndex, 'red_1_a');
  } catch (err) {
    wrongCardError = true;
    assert(err.message.includes('Must play the mandatory drawn card'), err.message);
  }
  assert.strictEqual(wrongCardError, true, 'Playing any card other than the mandatory card must be rejected');

  // Playing the mandatory card MUST succeed
  const curIdx = state.currentPlayerIndex;
  engine.playCard(state, curIdx, 'playable_blue');
  assert.strictEqual(state.forcedPlayCardId, null);
  assert.notStrictEqual(state.currentPlayerIndex, curIdx, 'Turn should advance after playing mandatory card');
  console.log('PASS - Forced draw draws until playable, enforces mandatory play, and rejects passing');
}

// --- Test 4: Cannot pass while draw stack is active ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.drawStack = 4;
  state.drawStackTopCard = { id: 'd4', type: 'draw4', color: 'red', value: 4 };

  let stackPassError = false;
  try {
    engine.endTurnVoluntary(state, state.currentPlayerIndex);
  } catch (err) {
    stackPassError = true;
    assert(err.message.includes('Cannot pass while a draw stack is active'), err.message);
  }
  assert.strictEqual(stackPassError, true, 'Passing during active stack must be rejected');
  console.log('PASS - Passing during draw stack is rejected');
}

// --- Test 5: Taking colored stack penalty allows follow-up play or voluntary pass ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.drawStack = 2;
  state.drawStackTopCard = { id: 'd2', type: 'draw2', color: 'red', value: 2 };
  const curIdx = state.currentPlayerIndex;

  engine.takeStackPenalty(state, curIdx);
  assert.strictEqual(state.currentPlayerIndex, curIdx, 'Turn should not advance after colored stack penalty');
  assert.strictEqual(state.hasDrawnThisTurn, true, 'hasDrawnThisTurn should be true after penalty');

  // Can pass voluntarily
  engine.endTurnVoluntary(state, curIdx);
  assert.notStrictEqual(state.currentPlayerIndex, curIdx, 'Turn advances on voluntary pass');
  console.log('PASS - Taking colored stack penalty allows voluntary pass afterward');
}

// --- Test 6: Cannot draw twice in one turn ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  const curIdx = state.currentPlayerIndex;
  const top = topOfDiscard(state);
  state.players[curIdx].hand.push({ id: 'legal_x', type: 'number', color: top.color, value: 0 });

  engine.drawVoluntary(state, curIdx);
  let doubleDrawError = false;
  try {
    engine.drawVoluntary(state, curIdx);
  } catch (err) {
    doubleDrawError = true;
    assert(err.message.includes('Already drawn this turn'), err.message);
  }
  assert.strictEqual(doubleDrawError, true, 'Drawing twice in the same turn should be rejected');
  console.log('PASS - Cannot draw twice in the same turn');
}

// --- Test 7: Taking black stack penalty immediately ends turn with no play allowed ---
{
  const state = engine.createGame(['Alice', 'Bob']);
  state.drawStack = 6;
  state.drawStackTopCard = { id: 'wd6', type: 'wildDraw6', color: null, value: 6 };
  const curIdx = state.currentPlayerIndex;

  engine.takeStackPenalty(state, curIdx);
  assert.notStrictEqual(state.currentPlayerIndex, curIdx, 'Turn should immediately advance after taking black stack penalty');
  console.log('PASS - Taking black stack penalty ends turn immediately');
}

// --- Test 8: Taking black stack penalty reaching >= 25 cards eliminates player immediately ---
{
  const state = engine.createGame(['Alice', 'Bob', 'Charlie']);
  const alice = state.players[0];
  // Give Alice 20 cards
  alice.hand = Array.from({ length: 20 }, (_, i) => ({ id: `card_${i}`, type: 'number', color: 'red', value: 1 }));
  state.drawStack = 10;
  state.drawStackTopCard = { id: 'wd10', type: 'wildDraw10', color: null, value: 10 };

  engine.takeStackPenalty(state, 0);
  assert.strictEqual(alice.eliminated, true, 'Alice should be eliminated after hitting 25+ cards from black stack');
  assert.strictEqual(alice.hand.length, 0, 'Eliminated player hand should be set aside');
  assert.strictEqual(alice.setAsideHand.length >= 25, true, 'Set aside hand has cards');
  assert.notStrictEqual(state.currentPlayerIndex, 0, 'Turn should advance to next player');
  console.log('PASS - Reaching >= 25 cards from black stack penalty immediately eliminates player');
}

// --- Test 9: Ending turn voluntarily while holding 25 cards is SAFE, while holding 26+ cards eliminates player ---
{
  const state = engine.createGame(['Alice', 'Bob', 'Charlie']);
  const alice = state.players[0];
  // Alice has exactly 25 cards (15 + 10 scenario) - should STILL BE SAFE!
  alice.hand = Array.from({ length: 25 }, (_, i) => ({ id: `c_${i}`, type: 'number', color: 'red', value: 1 }));
  state.hasDrawnThisTurn = true; // simulated voluntary draw

  engine.endTurnVoluntary(state, 0);
  assert.strictEqual(alice.eliminated, false, 'Alice should NOT be eliminated at exactly 25 cards (must exceed 25 to eliminate)');
  assert.strictEqual(state.currentPlayerIndex, 1, 'Turn should advance normally to next player');

  // Now give Alice 26 cards (exceeds 25)
  state.currentPlayerIndex = 0;
  alice.hand = Array.from({ length: 26 }, (_, i) => ({ id: `c26_${i}`, type: 'number', color: 'red', value: 1 }));
  state.hasDrawnThisTurn = true;
  engine.endTurnVoluntary(state, 0);
  assert.strictEqual(alice.eliminated, true, 'Alice should be eliminated after voluntary pass with 26+ cards');
  console.log('PASS - Exactly 25 cards is safe; strictly exceeding 25 (26+ cards) eliminates player');
}

console.log('\nALL TURN ACTION TESTS PASSED!');

