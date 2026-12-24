import { useState, useEffect } from 'react';
import { ref, get, set, onValue, off } from 'firebase/database';
import { db } from './firebaseConfig.js';
import * as roomSync from './roomSync.js';
import { playClickTick } from './audio/soundFX.js';
import { preloadCardAssets } from './cardPreloader.js';
import { useAgoraVoice } from './voice/useAgoraVoice.js';

function safeGetStorage(key) {
  try {
    return sessionStorage.getItem(key) || localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key, val) {
  try { sessionStorage.setItem(key, val); } catch {}
  try { localStorage.setItem(key, val); } catch {}
}

function safeRemoveStorage(key) {
  try { sessionStorage.removeItem(key); } catch {}
  try { localStorage.removeItem(key); } catch {}
}

export default function Lobby({ onEnterGame, initialWaitingRoom, onClearInitialWaitingRoom }) {
  const [mode, setMode] = useState('create'); // 'create', 'join', or 'waiting'
  const [hostName, setHostName] = useState('');
  const [targetPlayers, setTargetPlayers] = useState(4);
  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Active Waiting Room State
  const [waitingRoom, setWaitingRoom] = useState(null); // { roomCode, myPlayerId, isHost }
  const [lobbyPlayers, setLobbyPlayers] = useState({});
  const [roomMeta, setRoomMeta] = useState(null);
  const [presenceMap, setPresenceMap] = useState({});

  const myPlayerIndex = waitingRoom ? Number((waitingRoom.myPlayerId || 'p0').replace('p', '')) : 0;
  const {
    inVoice,
    isConnecting: isVoiceConnecting,
    isMuted,
    isDeafened,
    peersCount,
    speakingUsers,
    error: voiceError,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
  } = useAgoraVoice({
    roomCode: waitingRoom?.roomCode,
    playerIndex: myPlayerIndex,
    playerId: waitingRoom?.myPlayerId,
  });

  // Background preload card assets for instant rendering
  useEffect(() => {
    preloadCardAssets();
  }, []);

  // When returning from game-over, skip create/join and go straight to waiting room
  useEffect(() => {
    if (initialWaitingRoom) {
      setWaitingRoom(initialWaitingRoom);
      setMode('waiting');
      if (onClearInitialWaitingRoom) onClearInitialWaitingRoom();
    }
  }, [initialWaitingRoom, onClearInitialWaitingRoom]);

    const [savedSession, setSavedSession] = useState(() => {
    try {
      const saved = safeGetStorage('uno_active_session');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Auto-fill room code from URL query parameter (?room=ABCDE)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      if (roomParam) {
        setJoinCode(roomParam.trim().toUpperCase());
        setMode('join');
      }
    } catch {}
  }, []);

  // Check saved session on mount
  useEffect(() => {
    if (!savedSession?.roomCode) return;
    let cancelled = false;
    async function checkActiveRoom() {
      try {
        const metaSnap = await get(ref(db, `rooms/${savedSession.roomCode}/meta`));
        const pubSnap = await get(ref(db, `rooms/${savedSession.roomCode}/publicState`));
        const meta = metaSnap.val();
        const pub = pubSnap.val();
        const isFinished = !metaSnap.exists() ||
          meta?.status === 'finished' ||
          meta?.status === 'cancelled' ||
          pub?.status === 'finished' ||
          Boolean(pub?.winnerId);
        if (isFinished && !cancelled) {
          safeRemoveStorage('uno_active_session');
          setSavedSession(null);
        }
      } catch {}
    }
    checkActiveRoom();
    return () => { cancelled = true; };
  }, [savedSession?.roomCode]);

  // Real-time listener for the Waiting Room
  useEffect(() => {
    if (!waitingRoom?.roomCode) return;
    const { roomCode, myPlayerId, isHost } = waitingRoom;

    const playersRef = ref(db, `rooms/${roomCode}/lobbyPlayers`);
    const metaRef = ref(db, `rooms/${roomCode}/meta`);

    const unsubPlayers = onValue(playersRef, snap => {
      setLobbyPlayers(snap.val() || {});
    });

    const unsubMeta = onValue(metaRef, async snap => {
      const meta = snap.val();
      setRoomMeta(meta);

      if (!meta) return;

      if (meta.status === 'cancelled') {
        setError('The host cancelled the room.');
        setWaitingRoom(null);
        setMode('join');
        return;
      }

      // Non-host detects game has started!
      if (!isHost && meta.status === 'playing') {
        // Claim slot with device token
        let deviceToken = safeGetStorage('uno_tab_token');
        if (!deviceToken) {
          deviceToken = 'tab_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
          safeSetStorage('uno_tab_token', deviceToken);
        }
        await set(ref(db, `rooms/${roomCode}/claimedSlots/${myPlayerId}`), deviceToken);

        const playerIdx = Number(myPlayerId.replace('p', '')) || 0;
        const sessionData = { roomCode, myPlayerIndex: playerIdx, myPlayerId, isHost: false };
        safeSetStorage('uno_active_session', JSON.stringify(sessionData));
        safeSetStorage('uno_auto_join_voice', inVoice ? 'true' : 'false');
        onEnterGame(sessionData);
      }
    });

    return () => {
      off(playersRef, 'value', unsubPlayers);
      off(metaRef, 'value', unsubMeta);
    };
  }, [waitingRoom, onEnterGame]);

  // Set up real-time presence in the Waiting Room
  useEffect(() => {
    if (!waitingRoom?.roomCode || !waitingRoom?.myPlayerId) return;
    const unsubPresence = roomSync.listenToPresence(waitingRoom.roomCode, setPresenceMap);
    const unsubMyPresence = roomSync.setupPresence(waitingRoom.roomCode, waitingRoom.myPlayerId);
    return () => {
      unsubPresence();
      unsubMyPresence();
    };
  }, [waitingRoom?.roomCode, waitingRoom?.myPlayerId]);

  async function handleResume() {
    if (!savedSession?.roomCode) return;
    setBusy(true);
    setError('');
    try {
      const roomSnapshot = await get(ref(db, `rooms/${savedSession.roomCode}`));
      if (!roomSnapshot.exists()) {
        safeRemoveStorage('uno_active_session');
        setSavedSession(null);
        setError('Saved game no longer exists.');
        setBusy(false);
        return;
      }
      const data = roomSnapshot.val();
      const meta = data.meta || data.metadata || {};
      const pub = data.publicState || {};
      if (meta.status === 'finished' || meta.status === 'cancelled' || pub.status === 'finished' || Boolean(pub.winnerId)) {
        safeRemoveStorage('uno_active_session');
        setSavedSession(null);
        setError('Saved game has already finished.');
        setBusy(false);
        return;
      }

      if (savedSession.isHost) {
        const reconstructedState = await roomSync.reconstructEngineState(savedSession.roomCode);
        const unsubscribe = roomSync.listenForActions(savedSession.roomCode, reconstructedState, {});
        onEnterGame({ ...savedSession, hostState: reconstructedState, hostUnsubscribe: unsubscribe });
      } else {
        onEnterGame(savedSession);
      }
    } catch (err) {
      setError('Could not resume game: ' + err.message);
      setBusy(false);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!hostName.trim()) {
      setError('Please enter your name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { roomCode, hostId } = await roomSync.createLobbyRoom(hostName.trim(), targetPlayers);
      setWaitingRoom({ roomCode, myPlayerId: hostId, isHost: true });
      setMode('waiting');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin(e) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    const name = joinName.trim();
    if (!code) {
      setError('Please enter a room code.');
      return;
    }
    if (!name) {
      setError('Please enter your name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { myPlayerId, roomCode } = await roomSync.joinLobbyRoom(code, name);

      const metaSnapshot = await get(ref(db, `rooms/${code}/meta`));
      const meta = metaSnapshot.val() || {};
      if (meta.status === 'playing') {
        const playerIdx = Number(myPlayerId.replace('p', '')) || 0;
        const isHost = meta.hostPlayerId === myPlayerId;
        const sessionData = { roomCode, myPlayerIndex: playerIdx, myPlayerId, isHost };
        safeSetStorage('uno_active_session', JSON.stringify(sessionData));

        if (isHost) {
          const reconstructedState = await roomSync.reconstructEngineState(roomCode);
          const unsubscribe = roomSync.listenForActions(roomCode, reconstructedState, {});
          onEnterGame({ ...sessionData, hostState: reconstructedState, hostUnsubscribe: unsubscribe });
        } else {
          onEnterGame(sessionData);
        }
        return;
      }

      setWaitingRoom({ roomCode, myPlayerId, isHost: false });
      setMode('waiting');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDirectJoin(code) {
    if (!code) return;
    const name = joinName.trim() || hostName.trim() || 'Player';
    setBusy(true);
    setError('');
    try {
      const { myPlayerId, roomCode } = await roomSync.joinLobbyRoom(code, name);

      const metaSnapshot = await get(ref(db, `rooms/${code}/meta`));
      const meta = metaSnapshot.val() || {};
      if (meta.status === 'playing') {
        const playerIdx = Number(myPlayerId.replace('p', '')) || 0;
        const sessionData = { roomCode, myPlayerIndex: playerIdx, myPlayerId, isHost: false };
        safeSetStorage('uno_active_session', JSON.stringify(sessionData));

        if (meta.hostPlayerId === myPlayerId) {
          const reconstructedState = await roomSync.reconstructEngineState(roomCode);
          const unsubscribe = roomSync.listenForActions(roomCode, reconstructedState, {});
          onEnterGame({ ...sessionData, hostState: reconstructedState, hostUnsubscribe: unsubscribe });
        } else {
          onEnterGame(sessionData);
        }
        return;
      }

      setWaitingRoom({ roomCode, myPlayerId, isHost: false });
      setMode('waiting');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartGame() {
    if (!waitingRoom?.isHost) return;
    const playersList = Object.values(lobbyPlayers);
    if (playersList.length < 2) {
      setError('Need at least 2 players in the room to start the game.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { state } = await roomSync.startLobbyGame(waitingRoom.roomCode);

      let deviceToken = safeGetStorage('uno_tab_token');
      if (!deviceToken) {
        deviceToken = 'tab_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
        safeSetStorage('uno_tab_token', deviceToken);
      }
      const hostId = waitingRoom.myPlayerId || 'p0';
      await set(ref(db, `rooms/${waitingRoom.roomCode}/claimedSlots/${hostId}`), deviceToken);

      const sortedList = Object.values(lobbyPlayers).sort((a, b) => {
        const aIsP = /^p\d+$/.test(a.id);
        const bIsP = /^p\d+$/.test(b.id);
        if (aIsP && bIsP) return Number(a.id.slice(1)) - Number(b.id.slice(1));
        if (aIsP) return -1;
        if (bIsP) return 1;
        return (a.joinedAt || 0) - (b.joinedAt || 0);
      });
      const hostIdx = sortedList.findIndex(p => p.id === hostId);

      const sessionData = {
        roomCode: waitingRoom.roomCode,
        myPlayerIndex: hostIdx >= 0 ? hostIdx : 0,
        myPlayerId: hostId,
        isHost: true,
      };
      safeSetStorage('uno_active_session', JSON.stringify(sessionData));
      safeSetStorage('uno_auto_join_voice', inVoice ? 'true' : 'false');

      const unsubscribe = roomSync.listenForActions(waitingRoom.roomCode, state, {});
      onEnterGame({ ...sessionData, hostState: state, hostUnsubscribe: unsubscribe });
    } catch (err) {
      setError('Could not start game: ' + err.message);
      setBusy(false);
    }
  }

  async function handleLeaveRoom() {
    if (!waitingRoom) return;
    try {
      if (inVoice) {
        leaveVoice();
      }
      await roomSync.leaveLobbyRoom(waitingRoom.roomCode, waitingRoom.myPlayerId);
    } catch (e) {}
    setWaitingRoom(null);
    setLobbyPlayers({});
    setRoomMeta(null);
    setMode('create');
  }

  async function handleToggleReady() {
    if (!waitingRoom) return;
    const myPlayer = lobbyPlayers[waitingRoom.myPlayerId];
    const currentReady = Boolean(myPlayer?.ready);
    try {
      await roomSync.togglePlayerReady(waitingRoom.roomCode, waitingRoom.myPlayerId, currentReady);
    } catch (e) { console.error('toggleReady error:', e); }
  }

    function copyCode() {
    if (!waitingRoom?.roomCode) return;
    navigator.clipboard?.writeText(waitingRoom.roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  function copyLink() {
    if (!waitingRoom?.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${waitingRoom.roomCode}`;
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  const playersList = Object.values(lobbyPlayers).sort((a, b) => {
    const aIsP = /^p\d+$/.test(a.id);
    const bIsP = /^p\d+$/.test(b.id);
    if (aIsP && bIsP) return Number(a.id.slice(1)) - Number(b.id.slice(1));
    if (aIsP) return -1;
    if (bIsP) return 1;
    return (a.joinedAt || 0) - (b.joinedAt || 0);
  });

  const maxSlots = roomMeta?.targetPlayers || targetPlayers || 4;
  const isRoomFull = playersList.length >= maxSlots;
  const canStart = waitingRoom?.isHost && playersList.length >= 2;

  return (
    <div className="lobby-screen">
      <div>
        <h1 className="lobby-title">Uno No Mercy</h1>
        <p className="lobby-subtitle">a table for the ruthless</p>
      </div>

      <div className="lobby-card">
        {savedSession && !waitingRoom && (
          <div style={{ padding: '14px', background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.18)', borderRadius: '10px', marginBottom: '8px', textAlign: 'center' }}>
            <p style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#ffffff', fontWeight: 600 }}>
              Active match detected (Room <strong>{savedSession.roomCode}</strong>) — rejoin?
            </p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { playClickTick(); handleResume(); }} disabled={busy}>
                {busy ? 'Rejoining...' : 'Resume Match'}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  playClickTick();
                  safeRemoveStorage('uno_active_session');
                  setSavedSession(null);
                }}
                disabled={busy}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Normal Lobby Tabs (when not in waiting room) */}
        {!waitingRoom && (
          <>
            <div className="lobby-tabs">
              <button className={`lobby-tab ${mode === 'create' ? 'active' : ''}`} onClick={() => { playClickTick(); setMode('create'); }}>Host / Create</button>
              <button className={`lobby-tab ${mode === 'join' ? 'active' : ''}`} onClick={() => { playClickTick(); setMode('join'); }}>Join a Game</button>
            </div>

            {mode === 'create' ? (
              <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{
                  fontSize: '0.84rem',
                  color: 'rgba(255, 255, 255, 0.85)',
                  background: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  lineHeight: 1.5,
                  textAlign: 'center',
                  fontStyle: 'italic',
                  fontWeight: 500,
                  letterSpacing: '0.3px',
                }}>
                  "বেশি হলে কী হবে? সর্বোচ্চ খেলায় হারব, এর বেশি তো আর ক্ষতি কিছু না!" 🃏
                </div>

                <label style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>
                  Your Name (Host)
                </label>
                <input
                  type="text"
                  placeholder="enter name"
                  value={hostName}
                  onChange={e => setHostName(e.target.value)}
                  autoFocus
                />

                <label style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600, marginTop: '2px' }}>
                  Total Players
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {[2, 3, 4, 5, 6, 7, 8].map(num => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => { playClickTick(); setTargetPlayers(num); }}
                      style={{
                        padding: '9px 0',
                        borderRadius: '6px',
                        border: targetPlayers === num ? '1px solid #ffffff' : '1px solid rgba(255, 255, 255, 0.14)',
                        background: targetPlayers === num ? '#ffffff' : 'rgba(255, 255, 255, 0.04)',
                        color: targetPlayers === num ? '#000000' : 'rgba(255, 255, 255, 0.8)',
                        fontWeight: '800',
                        cursor: 'pointer',
                        fontSize: '0.9rem',
                        boxShadow: targetPlayers === num ? '0 0 14px rgba(255, 255, 255, 0.25)' : 'none',
                        transition: 'all 0.15s'
                      }}
                    >
                      {num}
                    </button>
                  ))}
                </div>

                <button type="submit" className="btn btn-primary" disabled={busy} style={{ marginTop: '6px' }}>
                  {busy ? 'Creating Room...' : 'Create Room & Get Code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ fontSize: '0.82rem', color: 'rgba(255, 255, 255, 0.7)', background: 'rgba(255, 255, 255, 0.04)', border: '1px solid rgba(255, 255, 255, 0.1)', padding: '10px 14px', borderRadius: '8px', lineHeight: 1.4 }}>
                  🎮 <strong>Quick Join:</strong> Enter the 5-letter Room Code and your name.
                </div>

                <label style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Room Code</label>
                <input
                  type="text"
                  placeholder="e.g. C4TTE"
                  value={joinCode}
                  onChange={e => setJoinCode(e.target.value.toUpperCase())}
                  maxLength={6}
                  autoFocus
                />

                <label style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Your Name</label>
                <input
                  type="text"
                  placeholder="enter name"
                  value={joinName}
                  onChange={e => setJoinName(e.target.value)}
                />

                <button type="submit" className="btn btn-primary" disabled={busy} style={{ marginTop: '6px' }}>
                  {busy ? 'Joining Room...' : 'Join Game'}
                </button>
              </form>
            )}
          </>
        )}

        {/* Live Waiting Room View */}
        {waitingRoom && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Room Code Banner */}
            <div style={{
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              borderRadius: '12px',
              padding: '14px 16px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px'
            }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '2px', color: 'rgba(255, 255, 255, 0.5)', fontWeight: 600 }}>
                Room Code
              </span>
              <span style={{
                fontFamily: 'Fraunces, serif',
                fontSize: '2.2rem',
                fontWeight: 800,
                letterSpacing: '5px',
                color: '#ffffff',
                textShadow: '0 0 20px rgba(255, 255, 255, 0.25)'
              }}>
                {waitingRoom.roomCode}
              </span>

              <div style={{ display: 'flex', gap: '8px', width: '100%', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { playClickTick(); copyCode(); }}
                  style={{ padding: '6px 14px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  {copiedCode ? '✓ Copied' : '📋 Copy Code'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { playClickTick(); copyLink(); }}
                  style={{ padding: '6px 14px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  {copiedLink ? '✓ Copied' : '🔗 Copy Invite Link'}
                </button>
              </div>
            </div>

            {/* Lobby Voice Chat Card */}
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '12px 14px',
              background: 'linear-gradient(135deg, rgba(0, 242, 254, 0.08), rgba(0, 198, 255, 0.03))',
              border: '1px solid rgba(0, 242, 254, 0.35)',
              borderRadius: '10px',
              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.35)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.2rem' }}>🎙️</span>
                  <div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#00f2fe', textShadow: '0 0 10px rgba(0, 242, 254, 0.4)' }}>
                      Lobby Voice Chat
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.65)' }}>
                      {inVoice ? `🟢 Connected (${peersCount} in voice)` : 'Talk with friends while waiting'}
                    </div>
                  </div>
                </div>

                {inVoice ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={toggleMute}
                      style={{
                        padding: '4px 10px',
                        fontSize: '0.8rem',
                        background: isMuted ? 'rgba(231, 76, 60, 0.2)' : 'rgba(46, 204, 113, 0.2)',
                        border: isMuted ? '1px solid #e74c3c' : '1px solid #2ecc71',
                        color: '#fff'
                      }}
                    >
                      {isMuted ? '🔇 Muted' : '🎤 Mic On'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={toggleDeafen}
                      style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                    >
                      {isDeafened ? '🔈 Deafened' : '🔊 Sound'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={leaveVoice}
                      title="Leave voice chat"
                      style={{ padding: '4px 8px', fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.6)' }}
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isVoiceConnecting}
                    onClick={joinVoice}
                    style={{
                      padding: '6px 14px',
                      fontSize: '0.85rem',
                      background: 'linear-gradient(135deg, #00c6ff, #0072ff)',
                      border: '1px solid #00f2fe',
                      boxShadow: '0 0 12px rgba(0, 242, 254, 0.4)',
                      cursor: 'pointer'
                    }}
                  >
                    {isVoiceConnecting ? '⏳ Connecting...' : '🎙️ Join Voice'}
                  </button>
                )}
              </div>

              {voiceError && (
                <div style={{ fontSize: '0.78rem', color: '#ff6b6b' }}>
                  ⚠️ {voiceError}
                </div>
              )}
            </div>

            {/* Players in Room */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#ffffff' }}>
                  Players in Room
                </span>
                <span style={{
                  fontSize: '0.75rem',
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: isRoomFull ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)',
                  color: '#fff',
                  fontWeight: 'bold'
                }}>
                  {playersList.length} / {maxSlots} {isRoomFull ? '(Room Full)' : ''}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {Array.from({ length: maxSlots }).map((_, idx) => {
                  const player = playersList[idx];
                  if (player) {
                    const isMe = player.id === waitingRoom.myPlayerId;
                    const isSpeaking = speakingUsers.includes(player.id);
                    const isPlayerOnline = isMe || (
                      Boolean(presenceMap[player.id]?.online) &&
                      (Date.now() - (presenceMap[player.id]?.lastSeen || 0) < 15000)
                    );

                    return (
                      <div
                        key={player.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          background: isMe ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.03)',
                          border: isSpeaking
                            ? '1.5px solid #00f2fe'
                            : isMe
                            ? '1px solid rgba(255, 255, 255, 0.35)'
                            : '1px solid rgba(255, 255, 255, 0.08)',
                          boxShadow: isSpeaking ? '0 0 14px rgba(0, 242, 254, 0.7)' : 'none',
                          borderRadius: '8px',
                          fontSize: '0.92rem',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>{player.isHost ? '👑' : (isPlayerOnline ? '🟢' : '⏳')}</span>
                          <strong style={{ color: isMe ? '#ffffff' : (isPlayerOnline ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.5)') }}>
                            {player.name}
                          </strong>
                          {isMe && <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>(You)</span>}
                          {!isPlayerOnline && (
                            <span style={{ fontSize: '0.72rem', color: 'rgba(255, 255, 255, 0.45)', fontStyle: 'italic' }}>
                              (Offline)
                            </span>
                          )}
                          {isSpeaking && <span title="Speaking now">🗣️</span>}
                          {isMe && inVoice && (
                            <span title={isMuted ? 'Muted' : 'Microphone active'} style={{ fontSize: '0.8rem' }}>
                              {isMuted ? '🔇' : '🎤'}
                            </span>
                          )}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {player.isHost && (
                            <span style={{ fontSize: '0.72rem', background: '#ffffff', color: '#000000', padding: '1px 7px', borderRadius: '4px', fontWeight: 800 }}>
                              Host
                            </span>
                          )}
                          {/* Ready dot indicator */}
                          <span
                            className={player.ready ? 'ready-dot ready-dot--on' : 'ready-dot ready-dot--off'}
                            title={player.ready ? 'Ready!' : 'Not ready'}
                          />
                          {/* Ready toggle button — only for myself */}
                          {isMe && (
                            <button
                              type="button"
                              onClick={() => { playClickTick(); handleToggleReady(); }}
                              style={{
                                padding: '3px 10px',
                                fontSize: '0.75rem',
                                borderRadius: '6px',
                                border: player.ready ? '1px solid #ffffff' : '1px solid rgba(255,255,255,0.3)',
                                background: player.ready ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.04)',
                                color: '#ffffff',
                                cursor: 'pointer',
                                fontWeight: 700,
                                transition: 'all 0.15s',
                              }}
                            >
                              {player.ready ? '✓ Ready' : 'Ready?'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`empty-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 14px',
                        background: 'rgba(0, 0, 0, 0.2)',
                        border: '1px dashed rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        color: 'rgba(255, 255, 255, 0.45)'
                      }}
                    >
                      <span>⏳</span>
                      <span>Waiting for player {idx + 1}...</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action Bar */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
              {waitingRoom.isHost ? (
                <>
                  <button
                    className="btn btn-primary"
                    onClick={() => { playClickTick(); handleStartGame(); }}
                    disabled={!canStart || busy}
                    style={{
                      padding: '14px',
                      fontSize: '1rem',
                      fontWeight: 700,
                      boxShadow: canStart ? '0 0 20px rgba(255, 255, 255, 0.35)' : 'none',
                      letterSpacing: '0.5px'
                    }}
                  >
                    {busy
                      ? 'Starting Game...'
                      : isRoomFull
                      ? '🚀 Room Full — Start Game!'
                      : canStart
                      ? `🚀 Start Game (${playersList.length} Players)`
                      : 'Waiting for at least 2 players...'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => { playClickTick(); handleLeaveRoom(); }}
                    disabled={busy}
                    style={{ padding: '8px', fontSize: '0.85rem' }}
                  >
                    ✕ Cancel Room
                  </button>
                </>
              ) : (
                <>
                  <div style={{
                    textAlign: 'center',
                    padding: '10px',
                    fontSize: '0.88rem',
                    color: 'var(--text-dim)',
                    fontStyle: 'italic',
                    animation: 'unoPulse 1.5s infinite alternate'
                  }}>
                    ⏳ Waiting for host to start the game...
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => { playClickTick(); handleLeaveRoom(); }}
                    disabled={busy}
                    style={{ padding: '8px', fontSize: '0.85rem' }}
                  >
                    ← Leave Room
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {error && <div className="error-text" style={{ marginTop: '4px' }}>{error}</div>}
      </div>

      {/* Glowing Developer Badge in Bottom Corner */}
      <div className="developer-signature" title="Developed by Al Radi">
        <svg className="dev-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
        <span className="dev-name">Al Radi</span>
      </div>
    </div>
  );
}
