// test_roomSync.js
// Run with: node test_roomSync.js
//
// Simulates:
//   - HOST creating a room and listening for actions
//   - A separate "client" (just another set of function calls, simulating
//     a different browser) sending action requests via Firebase
//   - Confirms the host processes them and state propagates back out
//     through publicState / hands, as a real second browser would see.

const roomSync = require('./roomSync');
const { isLegalPlay } = require('./gameState');
const stacking = require('./stacking');

function legalHandCards(state, playerIndex) {
  const player = state.players[playerIndex];
  const WILD_FAMILY = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
  if (state.drawStack > 0) {
    return player.hand.filter(c => stacking.canStackOnto(c, state.drawStackTopCard));
  }
  return player.hand.filter(c => WILD_FAMILY.includes(c.type) || isLegalPlay(state, c));
}

async function run() {
  console.log('--- HOST: creating room ---');
  const { roomCode, state } = await roomSync.createRoom(['Alice', 'Bob', 'Charlie', 'Dave'], 0);
  console.log('Room created:', roomCode);
  console.log('Current player:', state.players[state.currentPlayerIndex].name);

  console.log('');
  console.log('--- HOST: starting action listener ---');
  const unsubscribe = roomSync.listenForActions(roomCode, state, {
    onError: (action, err) => console.log('  [host] action failed:', action.type, '-', err.message),
  });

  console.log('');
  console.log('--- CLIENT (simulating Alice\'s browser): subscribing to public state + own hand ---');
  let latestPublicState = null;
  let latestAliceHand = null;
  roomSync.listenToPublicState(roomCode, (val) => { latestPublicState = val; });
  roomSync.listenToMyHand(roomCode, state.players[0].id, (val) => { latestAliceHand = val; });

  // give listeners a moment to attach
  await new Promise(r => setTimeout(r, 1000));

  console.log('');
  console.log('--- CLIENT: Alice sends a playCard (or draw) action via sendAction ---');
  const alicePlayerIndex = 0;
  const legal = legalHandCards(state, alicePlayerIndex);
  let action;
  if (legal.length > 0) {
    const card = legal[0];
    const options = {};
    if (['wildReverseDraw4', 'wildDraw6', 'wildDraw10'].includes(card.type)) options.chosenColor = 'red';
    if (card.type === 'colorRoulette') options.rouletteColor = 'red';
    if (card.type === 'number' && card.value === 7) options.swapTargetIndex = 1;
    action = { type: 'playCard', playerIndex: alicePlayerIndex, cardId: card.id, options };
    console.log('  sending playCard:', card.type, card.color, card.value ?? '');
  } else {
    action = { type: 'drawVoluntary', playerIndex: alicePlayerIndex };
    console.log('  sending drawVoluntary (no legal card)');
  }

  await roomSync.sendAction(roomCode, action);

  // wait for host to process it and push updated state
  await new Promise(r => setTimeout(r, 2000));

  console.log('');
  console.log('--- Verifying propagation back to "client" listeners ---');
  console.log('Public state currentPlayerIndex:', latestPublicState ? latestPublicState.currentPlayerIndex : '(not received)');
  console.log('Public state discardPile length:', latestPublicState ? latestPublicState.discardPile.length : '(not received)');
  console.log('Alice\'s hand (from Firebase, via her own path):', latestAliceHand ? latestAliceHand.length + ' cards' : '(not received)');
  console.log('Alice\'s hand (from host\'s in-memory state, for comparison):', state.players[0].hand.length + ' cards');

  const match = latestAliceHand && latestAliceHand.length === state.players[0].hand.length;
  console.log('');
  console.log(match ? 'PASS - Firebase-synced hand matches host engine state' : 'FAIL - mismatch between synced hand and host state');

  unsubscribe();
  process.exit(0);
}

run().catch(err => {
  console.log('Test failed with error:', err.message);
  process.exit(1);
});