// test_concurrency.js
// Tests room-level host lease, recoverable action claims, crash-before-remove
// idempotency, duplicate Mercy vote rejection, and server-synced clock offsets.

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

// Simulated atomic Firebase RTDB store for a room
function createMockRoomDb() {
  return {
    hostLease: null,
    actions: {},
    persistedState: null,
    transactLease(updateFn) {
      const next = updateFn(clone(this.hostLease));
      if (next === undefined) return { committed: false, val: clone(this.hostLease) };
      this.hostLease = clone(next);
      return { committed: true, val: clone(this.hostLease) };
    },
    transactAction(actionId, updateFn) {
      const cur = this.actions[actionId] ? clone(this.actions[actionId]) : null;
      const next = updateFn(cur);
      if (next === undefined) return { committed: false, val: cur };
      this.actions[actionId] = clone(next);
      return { committed: true, val: clone(this.actions[actionId]) };
    },
  };
}

(async () => {
  const coordMod = await import(pathToFileURL(path.join(__dirname, 'uno-web/src/roomCoordinator.js')).href);
  const engine = await import(pathToFileURL(path.join(__dirname, 'uno-web/src/engine/engine.js')).href);
  const { createHostCoordinator, HOST_LEASE_TTL_MS, ACTION_CLAIM_TTL_MS } = coordMod;

  function makeState() {
    const s = engine.createGameWrapped(['Alice', 'Bob', 'Charlie']);
    s.currentPlayerIndex = 0;
    s.currentColor = 'red';
    s.discardPile = [{ id: 'top', color: 'red', type: 'number', value: 5 }];
    s.players[0].hand = [
      { id: 'a1', color: 'red', type: 'number', value: 1 },
      { id: 'a2', color: 'red', type: 'number', value: 2 },
    ];
    s.players[1].hand = [
      { id: 'b1', color: 'red', type: 'number', value: 3 },
      { id: 'b2', color: 'red', type: 'number', value: 4 },
    ];
    s.players[2].hand = [
      { id: 'c1', color: 'red', type: 'number', value: 6 },
      { id: 'c2', color: 'red', type: 'number', value: 8 },
    ];
    return s;
  }

  function applyTestAction(state, action) {
    if (action.type === 'playCard') {
      engine.playCard(state, action.playerIndex, action.cardId, action.options || {});
    } else if (action.type === 'castMercyVote') {
      engine.castMercyVote(state, action.targetPlayerId, action.voterId, action.vote);
    }
  }

  // 1. Two hosts processing different actions simultaneously: only lease holder processes
  {
    let clock = 100000;
    const db = createMockRoomDb();
    const sA = { current: makeState() };
    const sB = { current: clone(sA.current) };
    db.persistedState = clone(sA.current);
    db.actions = {
      act1: { type: 'playCard', playerIndex: 0, cardId: 'a1' },
      act2: { type: 'playCard', playerIndex: 1, cardId: 'b1' },
    };

    const hostA = createHostCoordinator({
      hostId: 'hostA',
      getNow: () => clock,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (st) => { db.persistedState = clone(st); },
      removeAction: (id) => { delete db.actions[id]; },
    });

    const hostB = createHostCoordinator({
      hostId: 'hostB',
      getNow: () => clock,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (st) => { db.persistedState = clone(st); },
      removeAction: (id) => { delete db.actions[id]; },
    });

    assert.strictEqual(await hostA.acquireOrRenewLease(), true);
    assert.strictEqual(await hostB.acquireOrRenewLease(), false, 'Host B must be denied lease while Host A is active');

    const [resA, resB] = await Promise.all([
      hostA.processActions(clone(db.actions), sA),
      hostB.processActions(clone(db.actions), sB),
    ]);

    assert.strictEqual(resA.processed, 2, 'Host A should process both actions');
    assert.strictEqual(resB.processed, 0, 'Host B must process 0 actions without lease');
    assert.strictEqual(resB.skippedReason, 'no_lease');
    assert.strictEqual(db.persistedState.currentPlayerIndex, 2);
    console.log('PASS - 1. Only lease holder processes room actions');
  }

  // 2. Two hosts claiming the same action atomically
  {
    const clock = 200000;
    const db = createMockRoomDb();
    db.actions = { act1: { type: 'playCard', playerIndex: 0, cardId: 'a1' } };
    const claimA = db.transactAction('act1', (cur) => (!cur || cur._claimedBy) ? undefined : { ...cur, _claimedBy: 'hostA', _claimExpiresAt: clock + ACTION_CLAIM_TTL_MS });
    const claimB = db.transactAction('act1', (cur) => (!cur || cur._claimedBy) ? undefined : { ...cur, _claimedBy: 'hostB', _claimExpiresAt: clock + ACTION_CLAIM_TTL_MS });
    assert.strictEqual(claimA.committed, true);
    assert.strictEqual(claimB.committed, false, 'Second claim on same action must abort');
    console.log('PASS - 2. Atomic action claim prevents duplicate claiming');
  }

  // 3. Host crash immediately after claiming an action -> claim expires -> Host B recovers & applies
  {
    let clock = 300000;
    const db = createMockRoomDb();
    db.persistedState = makeState();
    db.actions = {
      act1: {
        type: 'playCard',
        playerIndex: 0,
        cardId: 'a1',
        _claimedBy: 'hostA',
        _claimExpiresAt: clock + ACTION_CLAIM_TTL_MS,
      },
    };
    db.hostLease = { holderId: 'hostA', acquiredAt: clock, expiresAt: clock + HOST_LEASE_TTL_MS };

    const sB = { current: makeState() };
    const hostB = createHostCoordinator({
      hostId: 'hostB',
      getNow: () => clock,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (st) => { db.persistedState = clone(st); },
      removeAction: (id) => { delete db.actions[id]; },
    });

    // Advance past lease & claim TTL (Host A crashed)
    clock += HOST_LEASE_TTL_MS + 100;
    const resB = await hostB.processActions(clone(db.actions), sB);
    assert.strictEqual(resB.processed, 1, 'Host B should recover expired claim and apply action');
    assert.strictEqual(db.actions.act1, undefined, 'Action should be removed after recovery');
    assert.strictEqual(db.persistedState.currentPlayerIndex, 1);
    console.log('PASS - 3. Crash after claim recovers cleanly after TTL');
  }

  // 4. Host crash AFTER applying & pushing state, BEFORE removing action -> no double apply
  {
    let clock = 400000;
    const db = createMockRoomDb();
    const sA = { current: makeState() };
    db.persistedState = clone(sA.current);
    db.actions = {
      act1: { type: 'playCard', playerIndex: 0, cardId: 'a1' },
    };

    const hostA = createHostCoordinator({
      hostId: 'hostA',
      getNow: () => clock,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (st) => { db.persistedState = clone(st); },
      removeAction: () => { throw new Error('Simulated crash before remove!'); },
    });

    await assert.rejects(
      () => hostA.processActions(clone(db.actions), sA),
      /Simulated crash before remove/
    );
    assert.strictEqual(db.persistedState.moveCount, 1, 'Action was applied once before crash');
    assert.ok(db.actions.act1, 'Action still remains in queue');

    // Host B takes over after lease expires
    clock += HOST_LEASE_TTL_MS + 100;
    const sB = { current: makeState() }; // stale local state before reload
    const hostB = createHostCoordinator({
      hostId: 'hostB',
      getNow: () => clock,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (st) => { db.persistedState = clone(st); },
      removeAction: (id) => { delete db.actions[id]; },
    });

    const resB = await hostB.processActions(clone(db.actions), sB);
    assert.strictEqual(resB.processed, 0, 'Already-applied action must NOT be applied twice');
    assert.strictEqual(db.actions.act1, undefined, 'Stale action must be cleaned up');
    assert.strictEqual(db.persistedState.moveCount, 1, 'moveCount must remain 1 (no double apply)');
    console.log('PASS - 4. Crash before remove recovers without double-applying');
  }

  // 5. Host takeover after lease expiration reloads state and runs timers
  {
    let clock = 500000;
    const db = createMockRoomDb();
    const st = makeState();
    for (let i = 0; i < 26; i++) {
      st.players[0].hand.push({ id: `m_${i}`, color: 'blue', type: 'number', value: i % 10 });
    }
    st._serverNow = clock;
    engine.drawVoluntary(st, 0); // starts Mercy Rule digging_out with clock + 180000
    db.persistedState = clone(st);
    db.hostLease = { holderId: 'hostA', acquiredAt: clock, expiresAt: clock + HOST_LEASE_TTL_MS };

    // Simulate Host B having a stale state AND local clock skewed by -60s, but serverNow synced
    const clockOffset = 60000; // local = clock - 60000, so local + offset = clock
    let localClock = clock - clockOffset;
    const sB = { current: makeState() }; // stale!

    const hostB = createHostCoordinator({
      hostId: 'hostB',
      getNow: () => localClock + clockOffset,
      transactLease: (fn) => db.transactLease(fn),
      transactAction: (id, fn) => db.transactAction(id, fn),
      reloadState: () => clone(db.persistedState),
      applyAction: applyTestAction,
      pushState: (s) => { db.persistedState = clone(s); },
      removeAction: (id) => { delete db.actions[id]; },
    });

    // Lease expired; Host B takes over and processes an empty action or reloads
    localClock += HOST_LEASE_TTL_MS + 100;
    assert.strictEqual(await hostB.acquireOrRenewLease(), true);
    // Force reload via processActions({})
    await hostB.processActions({}, sB);
    assert.ok(sB.current.mercyProcesses['p0'], 'Host B should have reloaded Mercy process from DB');

    // Advance server-synced clock past 3-minute digging_out window (with lease heartbeat renewal)
    localClock += 3 * 60 * 1000 + 100;
    assert.strictEqual(await hostB.acquireOrRenewLease(), true, 'Host B lease heartbeat renewal');
    const changed = await hostB.tickTimers(sB, engine, { p0: { online: true, lastSeen: localClock + clockOffset } });
    assert.strictEqual(changed, true);
    assert.strictEqual(db.persistedState.mercyProcesses['p0'].phase, 'voting', 'Mercy phase should transition using server-synced clock');
    console.log('PASS - 5. Host takeover + server-synced Mercy timer expiration verified');
  }

  // 6. Duplicate Mercy Rule votes under the same voterId are rejected
  {
    const st = makeState();
    for (let i = 0; i < 26; i++) {
      st.players[0].hand.push({ id: `m_${i}`, color: 'blue', type: 'number', value: i % 10 });
    }
    engine.drawVoluntary(st, 0);
    engine.expireDiggingOut(st, 'p0');

    engine.castMercyVote(st, 'p0', 'p1', true);
    assert.throws(() => {
      engine.castMercyVote(st, 'p0', 'p1', true);
    }, /already cast a vote/i, 'Duplicate vote from same voterId must throw');
    assert.strictEqual(st.mercyProcesses['p0'].phase, 'voting', 'Single voter voting twice must not reach unanimous');
    console.log('PASS - 6. Duplicate Mercy Rule votes under same voterId rejected');
  }

  console.log('\nALL CONCURRENCY, RECOVERY, CLOCK & VOTE TESTS PASSED!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
