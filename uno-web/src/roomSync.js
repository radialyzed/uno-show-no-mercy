// roomSync.js (browser version)
import { db } from './firebaseConfig.js';
import { ref, push, onValue, remove, update, off, get, set, onDisconnect, serverTimestamp, runTransaction } from 'firebase/database';
import * as engine from './engine/engine.js';

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export async function createRoom(playerNames, hostPlayerIndex = 0) {
  const roomCode = generateRoomCode();
  const state = engine.createGameWrapped(playerNames);

  await set(ref(db, `rooms/${roomCode}/meta`), {
    status: 'playing',
    hostPlayerId: state.players[hostPlayerIndex].id,
    createdAt: Date.now(),
  });

  await set(ref(db, `rooms/${roomCode}/claimedSlots`), {
    [state.players[hostPlayerIndex].id]: true,
  });

  await pushFullState(roomCode, state);

  return { roomCode, state };
}

export async function createLobbyRoom(hostName, targetPlayers = 4) {
  const roomCode = generateRoomCode();
  const hostId = 'p0';

  await set(ref(db, `rooms/${roomCode}/meta`), {
    status: 'waiting',
    hostPlayerId: hostId,
    targetPlayers: Number(targetPlayers) || 4,
    createdAt: Date.now(),
  });

  await set(ref(db, `rooms/${roomCode}/lobbyPlayers`), {
    [hostId]: {
      id: hostId,
      name: hostName.trim(),
      isHost: true,
      joinedAt: Date.now(),
    }
  });

  return { roomCode, hostId };
}

export async function joinLobbyRoom(roomCode, playerName) {
  const code = roomCode.trim().toUpperCase();
  const metaSnap = await get(ref(db, `rooms/${code}/meta`));
  if (!metaSnap.exists()) {
    throw new Error('Room not found. Please check the 5-letter code.');
  }

  const meta = metaSnap.val();
  if (meta.status === 'finished') {
    throw new Error('This game has concluded.');
  }
  if (meta.status === 'cancelled') {
    throw new Error('This room was cancelled by the host.');
  }

  const cleanName = playerName.trim();

  // If game is ALREADY in progress: check if player is reconnecting into their existing seat!
  if (meta.status === 'playing') {
    const playersSnap = await get(ref(db, `rooms/${code}/players`));
    const players = playersSnap.val() || {};
    const matchedEntry = Object.entries(players).find(
      ([id, p]) => p.name && p.name.trim().toLowerCase() === cleanName.toLowerCase()
    );

    if (matchedEntry) {
      const [matchedPlayerId] = matchedEntry;
      const claimedSnap = await get(ref(db, `rooms/${code}/claimedSlots/${matchedPlayerId}`));
      const claimedToken = claimedSnap.val();
      let myToken = null;
      try {
        myToken = sessionStorage.getItem('uno_tab_token') || localStorage.getItem('uno_tab_token');
      } catch {}
      if (claimedToken && claimedToken !== true && claimedToken !== myToken) {
        throw new Error(`Seat "${cleanName}" is already claimed on another device. Use a different name to join or spectate.`);
      }
      return {
        roomCode: code,
        myPlayerId: matchedPlayerId,
        isReconnected: true,
        isHost: meta.hostPlayerId === matchedPlayerId,
      };
    }

    const pubSnap = await get(ref(db, `rooms/${code}/publicState`));
    const pub = pubSnap.val() || {};
    const eliminatedCount = Object.values(players).filter(p => p.eliminated).length;
    const isEarlyGame = (pub.moveCount || 0) <= 10 && eliminatedCount === 0;

    if (isEarlyGame && Object.keys(players).length < 8) {
      let slotIdx = 0;
      while (players[`p${slotIdx}`]) slotIdx++;
      const newPlayerId = `p${slotIdx}`;
      await push(ref(db, `rooms/${code}/actions`), {
        type: 'lateJoin',
        playerName: cleanName,
        playerId: newPlayerId,
        createdAt: Date.now(),
      });
      return {
        roomCode: code,
        myPlayerId: newPlayerId,
        isLateJoined: true,
        isHost: false,
      };
    }

    // Deep game: Join as locked single-perspective spectator
    const specId = `spec_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    await set(ref(db, `rooms/${code}/spectators/${specId}`), {
      id: specId,
      name: cleanName,
      targetPlayerId: null,
      joinedAt: Date.now(),
    });
    return {
      roomCode: code,
      myPlayerId: specId,
      isSpectator: true,
      isHost: false,
      spectatorName: cleanName,
    };
  }

  const playersSnap = await get(ref(db, `rooms/${code}/lobbyPlayers`));
  const lobbyPlayers = playersSnap.val() || {};
  const currentCount = Object.keys(lobbyPlayers).length;

  if (currentCount >= 8) {
    throw new Error(`Room is full (maximum 8 players reached).`);
  }

  const duplicate = Object.values(lobbyPlayers).some(
    p => p.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`A player named "${cleanName}" is already in this room. Please choose another name.`);
  }

  // Find next available slot p0, p1, p2, p3...
  let slotIdx = 0;
  while (lobbyPlayers[`p${slotIdx}`]) {
    slotIdx++;
  }
  const newPlayerId = `p${slotIdx}`;

  await set(ref(db, `rooms/${code}/lobbyPlayers/${newPlayerId}`), {
    id: newPlayerId,
    name: cleanName,
    isHost: false,
    joinedAt: Date.now(),
  });

  try {
    onDisconnect(ref(db, `rooms/${code}/lobbyPlayers/${newPlayerId}`)).remove();
  } catch (e) {}

  return { roomCode: code, myPlayerId: newPlayerId };
}

export async function leaveLobbyRoom(roomCode, playerId) {
  if (!roomCode || !playerId) return;
  const pSnap = await get(ref(db, `rooms/${roomCode}/lobbyPlayers/${playerId}`));
  if (pSnap.exists() && pSnap.val().isHost) {
    await update(ref(db, `rooms/${roomCode}/meta`), { status: 'cancelled' });
  }
  await remove(ref(db, `rooms/${roomCode}/lobbyPlayers/${playerId}`));
}

function comparePlayerIds(aId, bId, metaMap = null) {
  const aIsP = /^p\d+$/.test(aId);
  const bIsP = /^p\d+$/.test(bId);
  if (aIsP && bIsP) return Number(aId.slice(1)) - Number(bId.slice(1));
  if (aIsP) return -1;
  if (bIsP) return 1;
  if (metaMap) {
    return (metaMap[aId]?.joinedAt || 0) - (metaMap[bId]?.joinedAt || 0);
  }
  return aId.localeCompare(bId);
}

export async function startLobbyGame(roomCode) {
  const playersSnap = await get(ref(db, `rooms/${roomCode}/lobbyPlayers`));
  if (!playersSnap.exists()) {
    throw new Error('No players found in room.');
  }
  const lobbyPlayers = playersSnap.val();
  const sortedPlayers = Object.values(lobbyPlayers).sort((a, b) =>
    comparePlayerIds(a.id, b.id, lobbyPlayers)
  );

  if (sortedPlayers.length < 2) {
    throw new Error('At least 2 players are needed to start the game.');
  }

  const playerNames = sortedPlayers.map(p => p.name);
  const playerIds = sortedPlayers.map(p => p.id);
  const state = engine.createGameWrapped(playerNames, playerIds);

  // Push full initial state
  await pushFullState(roomCode, state);

  // Update meta to playing
  await update(ref(db, `rooms/${roomCode}/meta`), {
    status: 'playing',
    startedAt: Date.now(),
  });

  return { state };
}

export async function pushFullState(roomCode, state) {
  const publicState = {
    discardPile: state.discardPile,
    currentColor: state.currentColor,
    currentPlayerIndex: state.currentPlayerIndex,
    direction: state.direction,
    drawStack: state.drawStack,
    drawStackTopCard: state.drawStackTopCard || null,
    deckCount: state.deck.length,
    status: state.status,
    winnerId: state.winnerId || null,
    hasDrawnThisTurn: Boolean(state.hasDrawnThisTurn),
    forcedPlayCardId: state.forcedPlayCardId || null,
    roulettePile: state.roulettePile || [],
    rouletteTargetColor: state.rouletteTargetColor || null,
    rouletteActive: Boolean(state.rouletteActive),
    lastRoulette: state.lastRoulette || null,
    unoCalls: state.unoCalls || {},
    unoCatchOpportunity: state.unoCatchOpportunity || null,
    peekCharges: state.peekCharges || {},
    lastEvent: state.lastEvent || null,
    finalRankings: state.finalRankings || null,
    moveCount: state.moveCount || 0,
    allowEarlyJoin: (state.moveCount || 0) <= 10 && state.players.filter(p => p.eliminated).length === 0,
  };

  const players = {};
  const hands = {};
  for (const p of state.players) {
    players[p.id] = {
      name: p.name,
      connected: true,
      eliminated: p.eliminated,
      handCount: p.hand.length,
    };
    hands[p.id] = p.hand;
  }

  const mercy = {};
  for (const [pid, proc] of Object.entries(state.mercyProcesses || {})) {
    mercy[pid] = {
      phase: proc.phase,
      phaseStartedAt: proc.phaseStartedAt,
      phaseExpiresAt: proc.phaseExpiresAt,
      votes: proc.votes,
    };
  }

  const engineState = {
    deck: state.deck || [],
    drawStackTopCard: state.drawStackTopCard || null,
    hasDrawnThisTurn: Boolean(state.hasDrawnThisTurn),
    hasPlayedThisTurn: Boolean(state.hasPlayedThisTurn),
    forcedPlayCardId: state.forcedPlayCardId || null,
    rouletteActive: Boolean(state.rouletteActive),
    rouletteTargetColor: state.rouletteTargetColor || null,
    roulettePile: state.roulettePile || [],
    direction: state.direction,
    currentPlayerIndex: state.currentPlayerIndex,
    currentColor: state.currentColor,
    discardPile: state.discardPile,
    status: state.status,
    winnerId: state.winnerId || null,
  };

  await update(ref(db, `rooms/${roomCode}`), {
    publicState,
    players,
    hands,
    mercy: Object.keys(mercy).length ? mercy : null,
    engineState,
  });

  if (state.status === 'finished') {
    await update(ref(db, `rooms/${roomCode}/meta`), {
      status: 'finished',
      winnerId: state.winnerId || null,
      endedAt: Date.now(),
    });
  }
}

export async function reconstructEngineState(roomCode) {
  const [pubSnap, engineSnap, playersSnap, handsSnap, mercySnap] = await Promise.all([
    get(ref(db, `rooms/${roomCode}/publicState`)),
    get(ref(db, `rooms/${roomCode}/engineState`)),
    get(ref(db, `rooms/${roomCode}/players`)),
    get(ref(db, `rooms/${roomCode}/hands`)),
    get(ref(db, `rooms/${roomCode}/mercy`)),
  ]);

  if (!pubSnap.exists() || !playersSnap.exists()) return null;
  const publicState = pubSnap.val();
  const engineData = engineSnap.val() || {};
  const playersData = playersSnap.val();
  const handsData = handsSnap.val() || {};
  const mercyData = mercySnap.val() || {};

  const sortedPlayerIds = Object.keys(playersData).sort((a, b) => comparePlayerIds(a, b));

  const players = sortedPlayerIds.map(id => ({
    id,
    name: playersData[id].name,
    eliminated: Boolean(playersData[id].eliminated),
    hand: handsData[id] || [],
  }));

  const mercyProcesses = {};
  for (const [pid, m] of Object.entries(mercyData)) {
    mercyProcesses[pid] = {
      playerId: pid,
      phase: m.phase,
      phaseStartedAt: m.phaseStartedAt,
      phaseExpiresAt: m.phaseExpiresAt,
      votes: m.votes || {},
      otherPlayerIds: sortedPlayerIds.filter(id => id !== pid && !playersData[id]?.eliminated),
    };
  }

  const reconstructed = {
    players,
    discardPile: engineData.discardPile || publicState.discardPile || [],
    deck: engineData.deck || [],
    currentColor: engineData.currentColor || publicState.currentColor,
    currentPlayerIndex: engineData.currentPlayerIndex ?? publicState.currentPlayerIndex ?? 0,
    direction: engineData.direction ?? publicState.direction ?? 1,
    drawStack: publicState.drawStack || 0,
    drawStackTopCard: engineData.drawStackTopCard || publicState.drawStackTopCard || null,
    hasDrawnThisTurn: Boolean(engineData.hasDrawnThisTurn),
    hasPlayedThisTurn: Boolean(engineData.hasPlayedThisTurn),
    forcedPlayCardId: engineData.forcedPlayCardId || null,
    rouletteActive: Boolean(engineData.rouletteActive ?? publicState.rouletteActive),
    rouletteTargetColor: engineData.rouletteTargetColor || publicState.rouletteTargetColor || null,
    roulettePile: engineData.roulettePile || publicState.roulettePile || [],
    lastRoulette: publicState.lastRoulette || null,
    status: publicState.status || 'playing',
    winnerId: publicState.winnerId || null,
    moveCount: publicState.moveCount || 0,
    unoCalls: publicState.unoCalls || {},
    unoCatchOpportunity: publicState.unoCatchOpportunity || null,
    peekCharges: publicState.peekCharges || {},
    lastEvent: publicState.lastEvent || null,
    finalRankings: publicState.finalRankings || null,
    mercyProcesses,
  };

  return reconstructed;
}

export function listenForActions(roomCode, state, { onError, onStateChange } = {}) {
  const actionsRef = ref(db, `rooms/${roomCode}/actions`);
  const presenceRef = ref(db, `rooms/${roomCode}/presence`);
  const offsetRef = ref(db, '.info/serverTimeOffset');
  let isProcessing = false;
  let presenceMap = {};
  let serverTimeOffset = 0;

  const presenceListener = onValue(presenceRef, (snap) => {
    presenceMap = snap.val() || {};
  });
  const offsetListener = onValue(offsetRef, (snap) => {
    serverTimeOffset = snap.val() || 0;
  });

  let inactiveTurnPlayerId = null;
  let inactiveTurnStartTime = null;
  const hostInstanceId = 'host_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now();

  // Background timer ticker for Mercy Rule, UNO Catch, and Inactive Player Auto-Skip
  const timerInterval = setInterval(() => {
    let stateChanged = false;
    const now = Date.now();
    const serverNow = now + serverTimeOffset;

    // 1. Check UNO Catch Opportunity expiry
    if (state.unoCatchOpportunity && serverNow > state.unoCatchOpportunity.expiresAt) {
      state.unoCatchOpportunity = null;
      stateChanged = true;
    }

    // 2. Check Mercy Rule phase timers (using server-synced time)
    for (const [pid, proc] of Object.entries(state.mercyProcesses || {})) {
      if (proc.phaseExpiresAt && serverNow >= proc.phaseExpiresAt) {
        if (proc.phase === 'digging_out') {
          engine.expireDiggingOut(state, pid);
          stateChanged = true;
        } else if (proc.phase === 'voting') {
          engine.expireVoting(state, pid);
          stateChanged = true;
        } else if (proc.phase === 'final_window') {
          engine.expireFinalWindow(state, pid);
          stateChanged = true;
        }
      }
    }

    // 3. Check for Inactive Player on their turn (15-second grace period after true disconnect)
    if (state.status === 'playing') {
      const currentPlayer = state.players[state.currentPlayerIndex];
      if (currentPlayer && !currentPlayer.eliminated) {
        const pPresence = presenceMap[currentPlayer.id];
        const isOnline = Boolean(pPresence?.online) && (serverNow - (pPresence?.lastSeen || 0) < 20000);
        if (!isOnline) {
          if (inactiveTurnPlayerId !== currentPlayer.id) {
            inactiveTurnPlayerId = currentPlayer.id;
            inactiveTurnStartTime = now;
          } else if (now - inactiveTurnStartTime >= 15000) {
            // Advance past the disconnected player so other players are never permanently blocked
            engine.autoSkipInactivePlayer(state, state.currentPlayerIndex);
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
      pushFullState(roomCode, state).catch(err => console.error('Timer sync error:', err));
      if (onStateChange) onStateChange(state);
    }
  }, 250);

  const listener = onValue(actionsRef, async (snapshot) => {
    if (isProcessing) return;
    if (!snapshot.exists()) return;

    isProcessing = true;
    try {
      while (true) {
        const snap = await get(actionsRef);
        if (!snap.exists()) break;
        const actions = snap.val();
        const actionIds = Object.keys(actions).sort();
        if (actionIds.length === 0) break;

        for (const actionId of actionIds) {
          const actionRef = ref(db, `rooms/${roomCode}/actions/${actionId}`);
          let claimedAction = null;
          try {
            const txResult = await runTransaction(actionRef, (current) => {
              if (!current || current._claimedBy) return;
              return { ...current, _claimedBy: hostInstanceId };
            });
            if (!txResult.committed) continue;
            claimedAction = txResult.snapshot.val();
          } catch (txErr) {
            console.warn('Action claim transaction failed:', actionId, txErr?.message);
            continue;
          }

          try {
            applyAction(state, claimedAction);
            await pushFullState(roomCode, state);
            if (onStateChange) onStateChange(state);
          } catch (err) {
            if (onError) onError(claimedAction, err);
            else console.log('Action failed:', claimedAction, err.message);
          }
          await remove(actionRef);
        }
      }
    } finally {
      isProcessing = false;
    }
  });

  return () => {
    clearInterval(timerInterval);
    off(actionsRef, 'value', listener);
    off(presenceRef, 'value', presenceListener);
    off(offsetRef, 'value', offsetListener);
  };
}

function applyAction(state, action) {
  const pIdx = action.playerId
    ? state.players.findIndex(p => p.id === action.playerId)
    : action.playerIndex;

  switch (action.type) {
    case 'playCard':
      engine.playCard(state, pIdx, action.cardId, action.options || {});
      break;
    case 'drawVoluntary':
      engine.drawVoluntary(state, pIdx);
      break;
    case 'takeStackPenalty':
      engine.takeStackPenalty(state, pIdx);
      break;
    case 'endTurnVoluntary':
      engine.endTurnVoluntary(state, pIdx);
      break;
    case 'callUno':
      engine.callUno(state, pIdx);
      break;
    case 'catchUno':
      engine.catchUno(state, pIdx, action.targetPlayerId);
      break;
    case 'castMercyVote': {
      const resolvedVoterId = action.playerId || (pIdx >= 0 && state.players[pIdx]?.id) || action.voterId;
      if (action.playerId && action.voterId && action.voterId !== action.playerId) {
        throw new Error('Unauthorized vote: voterId does not match playerId');
      }
      engine.castMercyVote(state, action.targetPlayerId, resolvedVoterId, action.vote);
      break;
    }
    case 'peekHand':
      engine.peekHand(state, pIdx, action.targetPlayerId);
      break;
    case 'drawRouletteCard':
      engine.drawRouletteCard(state, pIdx);
      break;
    case 'lateJoin':
      engine.addLatePlayer(state, action.playerName, action.playerId);
      break;
    default:
      throw new Error(`Unknown action type: ${action.type}`);
  }
}

export async function sendAction(roomCode, action) {
  const actionsRef = ref(db, `rooms/${roomCode}/actions`);
  await push(actionsRef, { ...action, submittedAt: Date.now() });
}

export function listenToPublicState(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/publicState`);
  const listener = onValue(r, (snap) => callback(snap.val()));
  return () => off(r, 'value', listener);
}

export function listenToMyHand(roomCode, playerId, callback) {
  const r = ref(db, `rooms/${roomCode}/hands/${playerId}`);
  const listener = onValue(r, (snap) => callback(snap.val() || []));
  return () => off(r, 'value', listener);
}

export function listenToPlayers(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/players`);
  const listener = onValue(r, (snap) => callback(snap.val()));
  return () => off(r, 'value', listener);
}

export function listenToMercy(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/mercy`);
  const listener = onValue(r, (snap) => callback(snap.val() || {}));
  return () => off(r, 'value', listener);
}

export function listenToClaimedSlots(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/claimedSlots`);
  const listener = onValue(r, (snap) => callback(snap.val() || {}));
  return () => off(r, 'value', listener);
}

export function setupPresence(roomCode, playerId) {
  if (!roomCode || !playerId) return () => {};
  const connectedRef = ref(db, '.info/connected');
  const userPresenceRef = ref(db, `rooms/${roomCode}/presence/${playerId}`);
  let heartbeatTimer = null;

  const markOnline = () => {
    set(userPresenceRef, {
      online: true,
      lastSeen: serverTimestamp(),
    }).catch(() => {});
  };

  const markOffline = () => {
    set(userPresenceRef, {
      online: false,
      lastSeen: serverTimestamp(),
    }).catch(() => {});
  };

  // Set initial online status immediately
  markOnline();

  try {
    onDisconnect(userPresenceRef).set({
      online: false,
      lastSeen: serverTimestamp(),
    });
  } catch (e) {}

  const connectedListener = onValue(connectedRef, (snap) => {
    if (snap.val() === true) {
      try {
        onDisconnect(userPresenceRef).set({
          online: false,
          lastSeen: serverTimestamp(),
        });
      } catch (e) {}
      markOnline();
    }
  });

  // Periodic heartbeat every 4 seconds (keep alive even if tab is backgrounded while phone switches apps)
  heartbeatTimer = setInterval(() => {
    markOnline();
  }, 4000);

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      markOnline();
    }
  };

  window.addEventListener('pagehide', markOffline);
  window.addEventListener('beforeunload', markOffline);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    off(connectedRef, 'value', connectedListener);
    window.removeEventListener('pagehide', markOffline);
    window.removeEventListener('beforeunload', markOffline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    markOffline();
  };
}

export function listenToPresence(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/presence`);
  const listener = onValue(r, (snap) => callback(snap.val() || {}));
  return () => off(r, 'value', listener);
}



export async function returnRoomToLobby(roomCode) {
  const [metaSnap, playersSnap, spectatorsSnap] = await Promise.all([
    get(ref(db, `rooms/${roomCode}/meta`)),
    get(ref(db, `rooms/${roomCode}/players`)),
    get(ref(db, `rooms/${roomCode}/spectators`)),
  ]);
  const meta = metaSnap.val() || {};
  const players = playersSnap.val() || {};
  const spectators = spectatorsSnap.val() || {};

  const lobbyPlayers = {};
  for (const [id, p] of Object.entries(players)) {
    lobbyPlayers[id] = {
      id,
      name: p.name,
      isHost: meta.hostPlayerId === id,
      joinedAt: Date.now(),
      ready: false,
    };
  }
  for (const [id, s] of Object.entries(spectators)) {
    if (!lobbyPlayers[id]) {
      lobbyPlayers[id] = {
        id,
        name: s.name,
        isHost: false,
        joinedAt: Date.now(),
        ready: false,
      };
    }
  }

  await update(ref(db, `rooms/${roomCode}/meta`), { status: 'waiting' });
  await set(ref(db, `rooms/${roomCode}/lobbyPlayers`), lobbyPlayers);
  await remove(ref(db, `rooms/${roomCode}/spectators`));
  await remove(ref(db, `rooms/${roomCode}/publicState`));
  await remove(ref(db, `rooms/${roomCode}/actions`));
  await remove(ref(db, `rooms/${roomCode}/mercy`));
}

export async function togglePlayerReady(roomCode, playerId, currentReady) {
  await update(ref(db, `rooms/${roomCode}/lobbyPlayers/${playerId}`), {
    ready: !currentReady,
  });
}

export async function setSpectatorTarget(roomCode, spectatorId, spectatorName, targetPlayerId) {
  if (!roomCode || !spectatorId) return;
  await set(ref(db, `rooms/${roomCode}/spectators/${spectatorId}`), {
    id: spectatorId,
    name: spectatorName,
    targetPlayerId,
    updatedAt: Date.now(),
  });
}


export function listenToMetaStatus(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/meta/status`);
  const unsub = onValue(r, (snap) => {
    callback(snap.val());
  });
  return () => off(r, 'value', unsub);
}

export function listenToSpectators(roomCode, callback) {
  const r = ref(db, `rooms/${roomCode}/spectators`);
  const unsub = onValue(r, (snap) => {
    callback(snap.val() || {});
  });
  return () => off(r, 'value', unsub);
}
