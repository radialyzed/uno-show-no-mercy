// test_mercyRule.js
// Run with: node test_mercyRule.js

const {
    PHASE,
    startMercyCheck,
    checkHandRecovery,
    playerEndsTurn,
    diggingOutTimeExpired,
    castVote,
    votingTimeExpired,
    finalWindowTimeExpired,
    isResolved,
    isEliminated,
  } = require('./mercyRule');
  
  function check(label, actual, expected) {
    const pass = actual === expected;
    console.log(`${pass ? 'PASS' : 'FAIL'} - ${label} (expected ${expected}, got ${actual})`);
  }
  
  console.log('--- Scenario 1: player digs out successfully within 3 min ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    check('starts in digging_out', p.phase, PHASE.DIGGING_OUT);
    p = checkHandRecovery(p, 25); // mid-turn hand reaches 25 -> resolved immediately
    check('resolved safe immediately at 25 cards', p.phase, PHASE.RESOLVED_SAFE);
    check('isEliminated false', isEliminated(p), false);
  }
  
  console.log('');
  console.log('--- Scenario 2: player fails to dig out in time, still >=25 at pass ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p = playerEndsTurn(p, 30); // still too high, but digging_out doesn't auto-resolve on pass
    check('stays in digging_out (waiting for timer)', p.phase, PHASE.DIGGING_OUT);
    p = diggingOutTimeExpired(p);
    check('moves to voting after timer expiry', p.phase, PHASE.VOTING);
  }
  
  console.log('');
  console.log('--- Scenario 3: unanimous vote to eliminate (all three vote true) ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p = diggingOutTimeExpired(diggingOutTimeExpired(p)); // simulate reaching voting
    p = castVote(p, 'alice', true);
    check('still voting after 1 of 3', p.phase, PHASE.VOTING);
    p = castVote(p, 'charlie', true);
    check('still voting after 2 of 3', p.phase, PHASE.VOTING);
    p = castVote(p, 'dave', true);
    check('resolved eliminated on 3rd unanimous vote (early)', p.phase, PHASE.RESOLVED_ELIMINATED);
    check('isEliminated true', isEliminated(p), true);
  }
  
  console.log('');
  console.log('--- Scenario 4: one "spare" vote makes elimination impossible early ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.VOTING;
    p = castVote(p, 'alice', true);
    check('still voting after 1 eliminate vote', p.phase, PHASE.VOTING);
    p = castVote(p, 'charlie', false); // spare vote - now impossible to be unanimous
    check('moves to final_window immediately (impossible to reach unanimous)', p.phase, PHASE.FINAL_WINDOW);
  }
  
  console.log('');
  console.log('--- Scenario 5: vote timer expires with votes still outstanding, no spare cast ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.VOTING;
    p = castVote(p, 'alice', true); // only 1 of 3 voted, no spare yet
    check('still voting (incomplete)', p.phase, PHASE.VOTING);
    p = votingTimeExpired(p);
    check('moves to final_window on timeout (not unanimous)', p.phase, PHASE.FINAL_WINDOW);
  }
  
  console.log('');
  console.log('--- Scenario 6: final window - player recovers in time ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.FINAL_WINDOW;
    p = playerEndsTurn(p, 22); // got back under 25 during final window
    check('resolved safe (recovered in final window)', p.phase, PHASE.RESOLVED_SAFE);
  }
  
  console.log('');
  console.log('--- Scenario 7: final window - player still voluntarily passes but too high ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.FINAL_WINDOW;
    p = playerEndsTurn(p, 27); // still too high, ends turn anyway during final window
    check('resolved eliminated (voluntary pass while still >=25 in final window)', p.phase, PHASE.RESOLVED_ELIMINATED);
  }
  
  console.log('');
  console.log('--- Scenario 8: final window - timer expires, hard check fails (still >=25) ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.FINAL_WINDOW;
    p = finalWindowTimeExpired(p, 26);
    check('resolved eliminated on hard check', p.phase, PHASE.RESOLVED_ELIMINATED);
  }
  
  console.log('');
  console.log('--- Scenario 9: final window - timer expires, hard check passes (<=25) ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    p.phase = PHASE.FINAL_WINDOW;
    p = finalWindowTimeExpired(p, 25);
    check('resolved safe on hard check with 25 cards', p.phase, PHASE.RESOLVED_SAFE);
  }
  
  console.log('');
  console.log('--- isResolved helper sanity check ---');
  {
    let p = startMercyCheck('bob', ['alice', 'charlie', 'dave']);
    check('not resolved at start', isResolved(p), false);
    p.phase = PHASE.RESOLVED_SAFE;
    check('resolved once phase is terminal', isResolved(p), true);
  }