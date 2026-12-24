// mercyRule.js
// State machine for the Mercy Rule elimination process (house-ruled v3).
//
// Flow:
//   1. Player's hand hits >=25 mid-turn -> enters 'digging_out' phase
//      (3-minute action window, player may keep playing legal cards).
//   2. If player voluntarily ends turn with hand <25 during this phase -> SAFE.
//   3. If the 3-minute window's time expires without them finishing ->
//      enters 'voting' phase (1-minute window). All other players may
//      cast a vote to eliminate. Unanimous = eliminate. Resolves early
//      if outcome is already decided (unanimous reached, or impossible).
//   4. If vote fails (not unanimous) -> enters 'final_window' phase
//      (1 more minute, player may keep playing, no more voting).
//   5. When final_window time expires -> hard check: hand >=25 ->
//      ELIMINATED. Otherwise -> SAFE.
//
// This module is a pure state machine - it does NOT manage real wall-clock
// timers itself. The caller (e.g. a server using setTimeout/setInterval,
// or a test script) tells it when time has elapsed via advanceTime-style
// calls, and tells it about votes/plays via explicit function calls.
// This makes it fully unit-testable without waiting real minutes.

const PHASE = {
    NONE: 'none',
    DIGGING_OUT: 'digging_out',
    VOTING: 'voting',
    FINAL_WINDOW: 'final_window',
    RESOLVED_SAFE: 'resolved_safe',
    RESOLVED_ELIMINATED: 'resolved_eliminated',
  };
  
  const DIGGING_OUT_MS = 3 * 60 * 1000;
  const VOTING_MS = 1 * 60 * 1000;
  const FINAL_WINDOW_MS = 1 * 60 * 1000;
  
  // Creates a fresh mercy-check process for a player whose hand just hit >=25.
  function startMercyCheck(playerId, otherPlayerIds, now = Date.now()) {
    return {
      playerId,
      phase: PHASE.DIGGING_OUT,
      phaseStartedAt: now,
      phaseExpiresAt: now + DIGGING_OUT_MS,
      votes: {}, // playerId -> true ('eliminate') | false ('spare') - only used during VOTING
      otherPlayerIds: otherPlayerIds.slice(),
    };
  }
  
  // Call when the player voluntarily ends their turn during DIGGING_OUT or
  // FINAL_WINDOW. `handCount` is their current hand size at that moment.
  function checkHandRecovery(process, handCount) {
    if (!process) return process;
    if (handCount <= 25) {
      process.phase = PHASE.RESOLVED_SAFE;
    }
    return process;
  }

  function playerEndsTurn(process, handCount) {
    if (process.phase === PHASE.DIGGING_OUT || process.phase === PHASE.FINAL_WINDOW) {
      if (handCount <= 25) {
        process.phase = PHASE.RESOLVED_SAFE;
      } else if (process.phase === PHASE.FINAL_WINDOW) {
        // Ending turn during final window with hand still > 25 (26+) -> hard check applies
        process.phase = PHASE.RESOLVED_ELIMINATED;
      }
      // Note: ending turn during DIGGING_OUT with hand still >=25 does NOT
      // auto-eliminate - the timer must expire first (per spec, digging_out
      // phase transitions only on time expiry, not on early voluntary pass
      // while still >=25). If this happens, phase stays DIGGING_OUT until
      // timeExpired() is called.
    }
    return process;
  }
  
  // Call when the digging-out window's 3 minutes have elapsed (and the
  // player hasn't already resolved safe via playerEndsTurn).
  function diggingOutTimeExpired(process, now = Date.now()) {
    if (process.phase === PHASE.DIGGING_OUT) {
      process.phase = PHASE.VOTING;
      process.phaseStartedAt = now;
      process.phaseExpiresAt = now + VOTING_MS;
      process.votes = {};
    }
    return process;
  }
  
  // Records a vote from another player during the VOTING phase.
  // `vote` = true (eliminate) or false (spare).
  // Automatically resolves early if outcome becomes decided.
  function castVote(process, voterId, vote, now = Date.now()) {
    if (process.phase !== PHASE.VOTING) {
      throw new Error('Not currently in voting phase');
    }
    if (!process.otherPlayerIds.includes(voterId)) {
      throw new Error('Voter is not an eligible voter for this process');
    }
    if (Object.prototype.hasOwnProperty.call(process.votes, voterId)) {
      throw new Error('Voter has already cast a vote in this round');
    }
    process.votes[voterId] = vote;
  
    const totalVoters = process.otherPlayerIds.length;
    const votesCast = Object.keys(process.votes).length;
    const eliminateVotes = Object.values(process.votes).filter(v => v === true).length;
    const spareVotes = Object.values(process.votes).filter(v => v === false).length;
  
    if (eliminateVotes === totalVoters) {
      // Unanimous to eliminate, reached (possibly early)
      process.phase = PHASE.RESOLVED_ELIMINATED;
    } else if (spareVotes >= 1 && votesCast === totalVoters) {
      // All votes in, but not unanimous (>=1 spare vote) -> vote fails
      process.phase = PHASE.FINAL_WINDOW;
      process.phaseStartedAt = now;
      process.phaseExpiresAt = now + FINAL_WINDOW_MS;
      process.votes = {};
    } else if (spareVotes >= 1) {
      // Impossible to reach unanimous now (at least one "spare" vote exists)
      // even if not everyone has voted yet -> fails immediately, no need to
      // wait for remaining voters.
      process.phase = PHASE.FINAL_WINDOW;
      process.phaseStartedAt = now;
      process.phaseExpiresAt = now + FINAL_WINDOW_MS;
      process.votes = {};
    }
    // Otherwise: still waiting on more votes, no spare votes yet, phase stays VOTING.
  
    return process;
  }
  
  // Call when the VOTING window's 1 minute elapses naturally without the
  // vote having already resolved (i.e. still missing some votes, but no
  // "spare" vote has been cast to make it impossible - edge case where
  // people just don't vote at all).
  function votingTimeExpired(process, now = Date.now()) {
    if (process.phase === PHASE.VOTING) {
      // Time's up and it wasn't unanimous -> treat as failed vote (same as
      // getting a spare vote) -> move to final window, per spec ("if not
      // unanimous by the time the 1 minute ends -> extra minute").
      process.phase = PHASE.FINAL_WINDOW;
      process.phaseStartedAt = now;
      process.phaseExpiresAt = now + FINAL_WINDOW_MS;
      process.votes = {};
    }
    return process;
  }
  
  // Call when the FINAL_WINDOW's 1 minute elapses. `handCount` = player's
  // hand size at that moment. This is the hard check.
  function finalWindowTimeExpired(process, handCount) {
    if (process.phase === PHASE.FINAL_WINDOW) {
      process.phase = handCount > 25 ? PHASE.RESOLVED_ELIMINATED : PHASE.RESOLVED_SAFE;
    }
    return process;
  }
  
  function isResolved(process) {
    return process.phase === PHASE.RESOLVED_SAFE || process.phase === PHASE.RESOLVED_ELIMINATED;
  }
  
  function isEliminated(process) {
    return process.phase === PHASE.RESOLVED_ELIMINATED;
  }
  
  module.exports = {
    PHASE,
    DIGGING_OUT_MS,
    VOTING_MS,
    FINAL_WINDOW_MS,
    startMercyCheck,
    checkHandRecovery,
    playerEndsTurn,
    diggingOutTimeExpired,
    castVote,
    votingTimeExpired,
    finalWindowTimeExpired,
    isResolved,
    isEliminated,
  };