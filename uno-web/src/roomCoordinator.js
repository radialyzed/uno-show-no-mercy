// roomCoordinator.js
// Single-authoritative-processor coordinator for a room:
// - Atomic room-level host lease (acquire, heartbeat renew, expiration takeover)
// - Recoverable action claims with expiration TTL
// - Idempotent action deduplication (appliedActionIds) across crash-before-remove
// - Consistent server-synced clock reference for all timers

export const HOST_LEASE_TTL_MS = 10000;
export const ACTION_CLAIM_TTL_MS = 5000;
export const MAX_APPLIED_ACTION_IDS = 60;

export function recordAppliedActionId(state, actionId, appliedAt) {
  if (!state.appliedActionIds || typeof state.appliedActionIds !== 'object') {
    state.appliedActionIds = {};
  }
  state.appliedActionIds[actionId] = appliedAt;
  const entries = Object.entries(state.appliedActionIds);
  if (entries.length > MAX_APPLIED_ACTION_IDS) {
    entries.sort((a, b) => a[1] - b[1]);
    const toRemove = entries.length - MAX_APPLIED_ACTION_IDS;
    for (let i = 0; i < toRemove; i++) {
      delete state.appliedActionIds[entries[i][0]];
    }
  }
}

export function createHostCoordinator({
  hostId,
  getNow = () => Date.now(),
  transactLease,
  transactAction,
  reloadState,
  applyAction,
  pushState,
  removeAction,
  onError,
  onStateChange,
}) {
  let leaseExpiresAt = 0;
  let leaseActive = false;
  let lastKnownHolder = null;
  let needsReload = false;
  let isProcessing = false;
  let inactiveTurnPlayerId = null;
  let inactiveTurnStartTime = null;

  function hasValidLease() {
    return leaseActive && getNow() < leaseExpiresAt;
  }

  async function acquireOrRenewLease() {
    const now = getNow();
    let prevHolderBeforeTx = lastKnownHolder;
    const result = await transactLease((current) => {
      if (current && current.holderId !== hostId && current.expiresAt > now) {
        return; // another active host holds a valid lease
      }
      prevHolderBeforeTx = current ? current.holderId : null;
      return {
        holderId: hostId,
        acquiredAt: current && current.holderId === hostId ? current.acquiredAt : now,
        expiresAt: now + HOST_LEASE_TTL_MS,
      };
    });

    if (!result || !result.committed) {
      leaseActive = false;
      leaseExpiresAt = 0;
      return false;
    }

    const lease = result.val;
    leaseActive = lease && lease.holderId === hostId;
    leaseExpiresAt = lease ? lease.expiresAt : 0;

    if (leaseActive && prevHolderBeforeTx && prevHolderBeforeTx !== hostId) {
      needsReload = true;
    }
    lastKnownHolder = hostId;
    return leaseActive;
  }

  async function processActions(actionsMap, stateRef) {
    if (isProcessing) return { processed: 0, skippedReason: 'busy' };
    if (!actionsMap || typeof actionsMap !== 'object') return { processed: 0 };

    isProcessing = true;
    let processed = 0;
    try {
      const hasLease = await acquireOrRenewLease();
      if (!hasLease) {
        return { processed: 0, skippedReason: 'no_lease' };
      }

      if (needsReload && reloadState) {
        const fresh = await reloadState();
        if (fresh) {
          stateRef.current = fresh;
        }
        needsReload = false;
      }

      const actionIds = Object.keys(actionsMap).sort();
      for (const actionId of actionIds) {
        if (!hasValidLease()) {
          const renewed = await acquireOrRenewLease();
          if (!renewed) break;
        }

        const now = getNow();
        const claimTx = await transactAction(actionId, (current) => {
          if (!current) return; // already removed
          if (
            current._claimedBy &&
            current._claimedBy !== hostId &&
            current._claimExpiresAt &&
            current._claimExpiresAt > now
          ) {
            return; // claimed by another live host within TTL
          }
          return {
            ...current,
            _claimedBy: hostId,
            _claimExpiresAt: now + ACTION_CLAIM_TTL_MS,
          };
        });

        if (!claimTx || !claimTx.committed) continue;
        const claimedAction = claimTx.val;

        const state = stateRef.current;
        if (state.appliedActionIds && state.appliedActionIds[actionId]) {
          // Crash recovery: action was already applied & pushed before removal
          await removeAction(actionId);
          continue;
        }

        try {
          state._serverNow = getNow();
          applyAction(state, claimedAction);
          recordAppliedActionId(state, actionId, state._serverNow);
          await pushState(state);
          processed++;
          if (onStateChange) onStateChange(state);
        } catch (err) {
          if (onError) onError(claimedAction, err);
        }

        await removeAction(actionId);
      }

      return { processed };
    } finally {
      isProcessing = false;
    }
  }

  async function tickTimers(stateRef, engineTimers, presenceMap = {}) {
    if (!hasValidLease()) return false;
    const state = stateRef.current;
    if (!state) return false;

    const now = getNow();
    state._serverNow = now;
    let stateChanged = false;

    // 1. UNO Catch Opportunity expiry
    if (state.unoCatchOpportunity && now > state.unoCatchOpportunity.expiresAt) {
      state.unoCatchOpportunity = null;
      stateChanged = true;
    }

    // 2. Mercy Rule phase timers
    for (const [pid, proc] of Object.entries(state.mercyProcesses || {})) {
      if (proc.phaseExpiresAt && now >= proc.phaseExpiresAt) {
        if (proc.phase === 'digging_out') {
          engineTimers.expireDiggingOut(state, pid);
          stateChanged = true;
        } else if (proc.phase === 'voting') {
          engineTimers.expireVoting(state, pid);
          stateChanged = true;
        } else if (proc.phase === 'final_window') {
          engineTimers.expireFinalWindow(state, pid);
          stateChanged = true;
        }
      }
    }

    // 3. Disconnected player turn grace period (15s)
    if (state.status === 'playing') {
      const currentPlayer = state.players[state.currentPlayerIndex];
      if (currentPlayer && !currentPlayer.eliminated) {
        const pPresence = presenceMap[currentPlayer.id];
        const isOnline = Boolean(pPresence?.online) && (now - (pPresence?.lastSeen || 0) < 20000);
        if (!isOnline) {
          if (inactiveTurnPlayerId !== currentPlayer.id) {
            inactiveTurnPlayerId = currentPlayer.id;
            inactiveTurnStartTime = now;
          } else if (now - inactiveTurnStartTime >= 15000) {
            engineTimers.autoSkipInactivePlayer(state, state.currentPlayerIndex);
            inactiveTurnPlayerId = null;
            inactiveTurnStartTime = null;
            stateChanged = true;
          }
        } else {
          inactiveTurnPlayerId = null;
          inactiveTurnStartTime = null;
        }
      }
    }

    if (stateChanged) {
      await pushState(state);
      if (onStateChange) onStateChange(state);
    }
    return stateChanged;
  }

  return {
    hostId,
    hasValidLease,
    acquireOrRenewLease,
    processActions,
    tickTimers,
  };
}
