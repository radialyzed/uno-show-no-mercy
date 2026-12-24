// mercyRule.js (ESM version for browser use)

export const PHASE = {
  NONE: 'none',
  DIGGING_OUT: 'digging_out',
  VOTING: 'voting',
  FINAL_WINDOW: 'final_window',
  RESOLVED_SAFE: 'resolved_safe',
  RESOLVED_ELIMINATED: 'resolved_eliminated',
};

export const DIGGING_OUT_MS = 3 * 60 * 1000;
export const VOTING_MS = 1 * 60 * 1000;
export const FINAL_WINDOW_MS = 1 * 60 * 1000;

export function startMercyCheck(playerId, otherPlayerIds, now = Date.now()) {
  return {
    playerId,
    phase: PHASE.DIGGING_OUT,
    phaseStartedAt: now,
    phaseExpiresAt: now + DIGGING_OUT_MS,
    votes: {},
    otherPlayerIds: otherPlayerIds.slice(),
  };
}

export function checkHandRecovery(process, handCount) {
  if (!process) return process;
  if (handCount <= 25) {
    process.phase = PHASE.RESOLVED_SAFE;
  }
  return process;
}

export function playerEndsTurn(process, handCount) {
  if (process.phase === PHASE.DIGGING_OUT || process.phase === PHASE.FINAL_WINDOW) {
    if (handCount <= 25) {
      process.phase = PHASE.RESOLVED_SAFE;
    } else if (process.phase === PHASE.FINAL_WINDOW) {
      process.phase = PHASE.RESOLVED_ELIMINATED;
    }
  }
  return process;
}

export function diggingOutTimeExpired(process, now = Date.now()) {
  if (process.phase === PHASE.DIGGING_OUT) {
    process.phase = PHASE.VOTING;
    process.phaseStartedAt = now;
    process.phaseExpiresAt = now + VOTING_MS;
    process.votes = {};
  }
  return process;
}

export function castVote(process, voterId, vote, now = Date.now()) {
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
    process.phase = PHASE.RESOLVED_ELIMINATED;
  } else if (spareVotes >= 1) {
    process.phase = PHASE.FINAL_WINDOW;
    process.phaseStartedAt = now;
    process.phaseExpiresAt = now + FINAL_WINDOW_MS;
    process.votes = {};
  }

  return process;
}

export function votingTimeExpired(process, now = Date.now()) {
  if (process.phase === PHASE.VOTING) {
    process.phase = PHASE.FINAL_WINDOW;
    process.phaseStartedAt = now;
    process.phaseExpiresAt = now + FINAL_WINDOW_MS;
    process.votes = {};
  }
  return process;
}

export function finalWindowTimeExpired(process, handCount) {
  if (process.phase === PHASE.FINAL_WINDOW) {
    process.phase = handCount > 25 ? PHASE.RESOLVED_ELIMINATED : PHASE.RESOLVED_SAFE;
  }
  return process;
}

export function isResolved(process) {
  return process.phase === PHASE.RESOLVED_SAFE || process.phase === PHASE.RESOLVED_ELIMINATED;
}

export function isEliminated(process) {
  return process.phase === PHASE.RESOLVED_ELIMINATED;
}
