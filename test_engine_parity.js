// test_engine_parity.js
// Verifies 100% behavioral parity between root CommonJS engine.js and
// uno-web/src/engine/engine.js (ESM), plus state immutability on rejected actions.

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const cjsEngine = require('./engine.js');

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// Strip non-deterministic event IDs & timestamps before comparing states
function normalizeState(s) {
  const copy = clone(s);
  if (copy.lastEvent) {
    delete copy.lastEvent.id;
    delete copy.lastEvent.timestamp;
  }
  if (copy.unoCatchOpportunity) {
    delete copy.unoCatchOpportunity.expiresAt;
  }
  for (const proc of Object.values(copy.mercyProcesses || {})) {
    delete proc.phaseStartedAt;
    delete proc.phaseExpiresAt;
  }
  return copy;
}

function assertParity(label, s1, s2) {
  assert.deepStrictEqual(
    normalizeState(s1),
    normalizeState(s2),
    `Parity mismatch at: ${label}`
  );
}

function assertRejectedUnchanged(label, engineA, engineB, stateA, stateB, fn) {
  const beforeA = clone(stateA);
  const beforeB = clone(stateB);
  assert.throws(() => fn(engineA, stateA), `${label} should throw in CJS engine`);
  assert.throws(() => fn(engineB, stateB), `${label} should throw in ESM engine`);
  assert.deepStrictEqual(stateA, beforeA, `${label} mutated CJS state on error`);
  assert.deepStrictEqual(stateB, beforeB, `${label} mutated ESM state on error`);
}

(async () => {
  const esmUrl = pathToFileURL(path.join(__dirname, 'uno-web/src/engine/engine.js')).href;
  const esmEngine = await import(esmUrl);

  // Build deterministic shared starting state
  const baseState = cjsEngine.createGame(['Alice', 'Bob', 'Charlie'], ['p0', 'p2', 'p4']);
  baseState.discardPile = [{ id: 'start', color: 'red', type: 'number', value: 5 }];
  baseState.currentColor = 'red';
  baseState.currentPlayerIndex = 0;
  baseState.deck = [
    { id: 'd1', color: 'yellow', type: 'number', value: 9 },
    { id: 'd2', color: 'blue', type: 'number', value: 3 },
    { id: 'd3', color: 'green', type: 'number', value: 4 },
    { id: 'd4', color: 'red', type: 'number', value: 1 },
  ];
  baseState.players[0].hand = [
    { id: 'a_r7', color: 'red', type: 'number', value: 7 },
    { id: 'a_wd6', color: null, type: 'wildDraw6' },
    { id: 'a_cr', color: null, type: 'colorRoulette' },
  ];
  baseState.players[1].hand = [
    { id: 'b_wd10', color: null, type: 'wildDraw10' },
    { id: 'b_g2', color: 'green', type: 'number', value: 2 },
  ];
  baseState.players[2].hand = [
    { id: 'c_r8', color: 'red', type: 'number', value: 8 },
    { id: 'c_b9', color: 'blue', type: 'number', value: 9 },
  ];

  const sCjs = clone(baseState);
  const sEsm = clone(baseState);

  // 1. Rejected actions must throw & leave state completely unchanged
  assertRejectedUnchanged('Out-of-turn playCard', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.playCard(st, 1, 'b_wd10', { chosenColor: 'blue' });
  });
  assertRejectedUnchanged('Out-of-turn drawVoluntary', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.drawVoluntary(st, 1);
  });
  assertRejectedUnchanged('Invalid 7 swap target', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.playCard(st, 0, 'a_r7', {});
  });
  assertRejectedUnchanged('Invalid wild chosenColor', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.playCard(st, 0, 'a_wd6', { chosenColor: 'purple' });
  });
  assertRejectedUnchanged('Invalid rouletteColor', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.playCard(st, 0, 'a_cr', { rouletteColor: 'black' });
  });
  assertRejectedUnchanged('No active stack takeStackPenalty', cjsEngine, esmEngine, sCjs, sEsm, (eng, st) => {
    eng.takeStackPenalty(st, 0);
  });
  console.log('PASS - Rejected actions throw identically and leave state untouched');

  // 2. Valid 7 swap + stack + black stack penalty
  cjsEngine.playCard(sCjs, 0, 'a_r7', { swapTargetIndex: 2 });
  esmEngine.playCard(sEsm, 0, 'a_r7', { swapTargetIndex: 2 });
  assertParity('After 7 swap', sCjs, sEsm);

  cjsEngine.playCard(sCjs, 1, 'b_wd10', { chosenColor: 'blue' });
  esmEngine.playCard(sEsm, 1, 'b_wd10', { chosenColor: 'blue' });
  assertParity('After Wild Draw 10', sCjs, sEsm);

  cjsEngine.takeStackPenalty(sCjs, 2);
  esmEngine.takeStackPenalty(sEsm, 2);
  assertParity('After black +10 penalty', sCjs, sEsm);
  console.log('PASS - 7 swap, Wild Draw 10, and penalty parity verified');

  // 3. Mercy Rule voting parity
  const mercyBase = cjsEngine.createGame(['Alice', 'Bob', 'Charlie']);
  mercyBase.currentPlayerIndex = 0;
  for (let i = 0; i < 26; i++) {
    mercyBase.players[0].hand.push({ id: `m_${i}`, color: 'red', type: 'number', value: i % 10 });
  }
  const mCjs = clone(mercyBase);
  const mEsm = clone(mercyBase);

  cjsEngine.drawVoluntary(mCjs, 0);
  esmEngine.drawVoluntary(mEsm, 0);
  assertParity('Mercy process started', mCjs, mEsm);

  cjsEngine.expireDiggingOut(mCjs, 'p0');
  esmEngine.expireDiggingOut(mEsm, 'p0');
  assertParity('Mercy voting phase', mCjs, mEsm);

  cjsEngine.castMercyVote(mCjs, 'p0', 'p1', true);
  esmEngine.castMercyVote(mEsm, 'p0', 'p1', true);
  assertParity('Mercy first vote', mCjs, mEsm);

  cjsEngine.castMercyVote(mCjs, 'p0', 'p2', true);
  esmEngine.castMercyVote(mEsm, 'p0', 'p2', true);
  assertParity('Mercy unanimous elimination', mCjs, mEsm);
  console.log('PASS - Mercy Rule state machine parity verified');

  console.log('\nALL ENGINE PARITY & IMMUTABILITY TESTS PASSED!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
