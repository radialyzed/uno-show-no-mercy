import { useEffect, useState, useMemo, useRef } from 'react';
import * as roomSync from './roomSync.js';
import Card from './Card.jsx';
import { useAgoraVoice } from './voice/useAgoraVoice.js';
import {
  playCardSnap,
  playDrawCardSlide,
  playTurnAlertChime,
  playUnoAlert,
  playPenaltyHit,
  playReverseWhoosh,
  playWinFanfare,
  playClickTick,
  isSoundMuted,
  toggleSoundMute,
} from './audio/soundFX.js';

const COLORS = ['red', 'yellow', 'green', 'blue'];
const WILD_FAMILY = ['wildReverseDraw4', 'wildDraw6', 'wildDraw10', 'colorRoulette'];
const STACKABLE = { draw2: 2, draw4: 4, wildReverseDraw4: 4, wildDraw6: 6, wildDraw10: 10 };
const OVERLAY_EVENT_TYPES = ['sevenSwap', 'zeroPass', 'deckReshuffle', 'discardAll', 'colorRouletteStarted'];

const ROULETTE_COLOR_CONFIG = {
  red: {
    name: 'Red',
    hex: '#ff4d4f',
    bg: 'rgba(224, 49, 49, 0.24)',
    border: '#ff6b6b',
    glow: '0 0 16px rgba(255, 77, 79, 0.9)',
    stageBorder: '#ff4d4f',
    stageGlow: '0 8px 28px rgba(0, 0, 0, 0.85), 0 0 30px rgba(255, 77, 79, 0.7)',
    stageBg: 'linear-gradient(160deg, rgba(48, 12, 12, 0.96) 0%, rgba(18, 12, 12, 0.97) 100%)',
    dot: '🔴',
  },
  blue: {
    name: 'Blue',
    hex: '#339af0',
    bg: 'rgba(25, 113, 194, 0.24)',
    border: '#74c0fc',
    glow: '0 0 16px rgba(51, 154, 240, 0.9)',
    stageBorder: '#339af0',
    stageGlow: '0 8px 28px rgba(0, 0, 0, 0.85), 0 0 30px rgba(51, 154, 240, 0.7)',
    stageBg: 'linear-gradient(160deg, rgba(12, 28, 52, 0.96) 0%, rgba(10, 14, 22, 0.97) 100%)',
    dot: '🔵',
  },
  green: {
    name: 'Green',
    hex: '#51cf66',
    bg: 'rgba(47, 158, 68, 0.24)',
    border: '#8ce99a',
    glow: '0 0 16px rgba(81, 207, 102, 0.9)',
    stageBorder: '#51cf66',
    stageGlow: '0 8px 28px rgba(0, 0, 0, 0.85), 0 0 30px rgba(81, 207, 102, 0.7)',
    stageBg: 'linear-gradient(160deg, rgba(14, 44, 22, 0.96) 0%, rgba(10, 18, 12, 0.97) 100%)',
    dot: '🟢',
  },
  yellow: {
    name: 'Yellow',
    hex: '#ffd43b',
    bg: 'rgba(245, 159, 0, 0.24)',
    border: '#ffe066',
    glow: '0 0 16px rgba(255, 212, 59, 0.9)',
    stageBorder: '#ffd43b',
    stageGlow: '0 8px 28px rgba(0, 0, 0, 0.85), 0 0 30px rgba(255, 212, 59, 0.7)',
    stageBg: 'linear-gradient(160deg, rgba(46, 36, 10, 0.96) 0%, rgba(18, 15, 10, 0.97) 100%)',
    dot: '🟡',
  },
};

function getRouletteTheme(color) {
  return ROULETTE_COLOR_CONFIG[color?.toLowerCase()] || ROULETTE_COLOR_CONFIG.yellow;
}


function canStackOnto(card, topStackCard) {
  if (!(card.type in STACKABLE)) return false;
  if (!topStackCard) return true;
  const isFourFamily = t => t === 'draw4' || t === 'wildReverseDraw4';
  if (isFourFamily(card.type) && isFourFamily(topStackCard.type)) return true;
  return STACKABLE[card.type] >= STACKABLE[topStackCard.type];
}

function isLegalPlay(card, top, currentColor, drawStack, rouletteTargetColor) {
  if (drawStack > 0) return false;
  if (rouletteTargetColor) {
    return card.color === rouletteTargetColor;
  }
  if (WILD_FAMILY.includes(card.type)) return true;
  if (card.color === currentColor) return true;
  if (card.type === 'number' && top?.type === 'number' && card.value === top.value) return true;
  if (card.type === top?.type && card.type !== 'number') return true;
  return false;
}

function getCardJitter(card, index, isTop, total = 1) {
  if (!card) return {};
  if (isTop) {
    const str = card.id || 'top';
    const code = str.charCodeAt(str.length - 1) || 0;
    const rot = ((code % 5) - 2); // subtle -2 to +2 deg
    return {
      position: 'relative',
      transform: `rotate(${rot}deg)`,
      zIndex: 10,
    };
  }

  // Cards beneath the top card:
  // depth 1 = immediate previous card (directly below top card)
  // depth 2 = 2 cards below
  // depth 3 = 3 cards below
  const depth = Math.max(1, total - 1 - index);

  // Position cards so their UPRIGHT top number and bright color border clearly peek out:
  // We offset UPWARD (negative dy) so the top upright corner is visible, NOT the inverted bottom corner!
  let dx = -20;
  let dy = -16;
  let rot = -12;

  if (depth === 1) {
    // Immediate previous card peeks prominently out to top-left!
    dx = -20;
    dy = -15;
    rot = -12;
  } else if (depth === 2) {
    // 2 cards ago peeks out to top-right!
    dx = 20;
    dy = -13;
    rot = 13;
  } else if (depth >= 3) {
    // 3 cards ago peeks out top-center!
    dx = -4;
    dy = -22;
    rot = -4;
  }

  return {
    position: 'absolute',
    top: 0,
    left: 0,
    transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
    zIndex: 10 - depth,
    opacity: 0.95,
  };
}

function getRouletteJitter(card, index, isTop, total) {
  if (!card) return {};
  const str = card.id || String(index);
  if (isTop) {
    const code = str.charCodeAt(str.length - 1) || 0;
    const rot = ((code % 7) - 3); // subtle -3 to +3 deg
    return {
      transform: `rotate(${rot}deg)`,
      zIndex: 20,
    };
  }
  // Alternate tilt directions to guarantee clear peeking from under both sides
  const sign = (index % 2 === 0) ? 1 : -1;
  const code = (str.charCodeAt(0) || 0) + (str.charCodeAt(str.length - 1) || 0);
  const rot = sign * (5 + (code % 7)); // between +/-5 and +/-11 deg
  const dx = sign * (4 + (code % 5)); // between +/-4 and +/-8 px
  const dy = (((code >> 2) % 7) - 3) * 1.5; // -4.5 to +4.5 px
  return {
    position: 'absolute',
    transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
    zIndex: index + 1,
  };
}

function getRoulettePeelJitter(card, index, isTop) {
  if (!card) return {};
  const str = card.id || String(index);
  if (isTop) {
    return {
      zIndex: 30,
      transform: 'scale(1.04)',
      cursor: 'pointer',
    };
  }
  const sign = (index % 2 === 0) ? 1 : -1;
  const code = (str.charCodeAt(0) || 0) + (str.charCodeAt(str.length - 1) || 0);
  const rot = sign * (4 + (code % 5));
  const dx = sign * (3 + (code % 4));
  const dy = (((code >> 2) % 5) - 2) * 1.5;
  return {
    position: 'absolute',
    transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
    zIndex: index + 1,
  };
}

function getTacticalHighlights(cards) {
  if (!cards || cards.length === 0) return [];
  const counts = {};
  for (const c of cards) {
    let key = null;
    let label = '';
    let isDanger = false;
    if (c.type === 'wildDraw10') { key = 'wd10'; label = 'Wild Draw 10'; isDanger = true; }
    else if (c.type === 'wildDraw6') { key = 'wd6'; label = 'Wild Draw 6'; isDanger = true; }
    else if (c.type === 'wildReverseDraw4') { key = 'wrd4'; label = 'Wild Rev Draw 4'; isDanger = true; }
    else if (c.type === 'draw4') { key = 'd4'; label = 'Draw 4'; isDanger = true; }
    else if (c.type === 'draw2') { key = 'd2'; label = 'Draw 2'; isDanger = false; }
    else if (c.type === 'skipEveryone') { key = 'se'; label = 'Skip Everyone'; isDanger = true; }
    else if (c.type === 'discardAll') { key = 'da'; label = 'Discard All'; isDanger = false; }
    else if (c.type === 'number' && c.value === 7) { key = 'seven'; label = '7 (Swap)'; isDanger = true; }
    else if (c.type === 'number' && c.value === 0) { key = 'zero'; label = '0 (Pass)'; isDanger = true; }

    if (key) {
      if (!counts[key]) counts[key] = { label, count: 0, isDanger };
      counts[key].count++;
    }
  }
  return Object.values(counts);
}

function safeGetStorage(key) {
  try {
    return sessionStorage.getItem(key) || localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemoveStorage(key) {
  try {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch {}
}

function CelebrationVideoTile({ target, label, playVideo, isLocal }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (containerRef.current && playVideo) {
      playVideo(target, containerRef.current);
    }
  }, [target, playVideo]);

  return (
    <div className="celebration-video-tile">
      <div ref={containerRef} className="celebration-video-stream" />
      <div className="celebration-cam-badge">
        <span>{isLocal ? '🔴 YOU' : `🔴 ${(label || 'Player').toUpperCase()}`}</span>
      </div>
    </div>
  );
}

export default function GameTable({ session, onReturnToLobby }) {
  const { roomCode, myPlayerIndex, myPlayerId } = session;
  const pIdx = typeof myPlayerIndex === 'number' ? myPlayerIndex : Number((myPlayerId || 'p0').replace('p', '')) || 0;
  const voice = useAgoraVoice({
    roomCode,
    playerIndex: pIdx,
    playerId: myPlayerId,
    autoJoin: safeGetStorage('uno_auto_join_voice') === 'true',
  });
  const [publicState, setPublicState] = useState(null);
  const [players, setPlayers] = useState(null);
  const myName = players?.[myPlayerId]?.name || session?.playerName || 'You';

  const playerOrder = useMemo(() => {
    if (!players) return [];
    return Object.entries(players).sort(([a], [b]) => {
      const aIsP = /^p\d+$/.test(a);
      const bIsP = /^p\d+$/.test(b);
      if (aIsP && bIsP) return Number(a.slice(1)) - Number(b.slice(1));
      if (aIsP) return -1;
      if (bIsP) return 1;
      return a.localeCompare(b);
    });
  }, [players]);

  const effectivePlayerIndex = useMemo(() => {
    const idx = playerOrder.findIndex(([id]) => id === myPlayerId);
    return idx >= 0 ? idx : pIdx;
  }, [playerOrder, myPlayerId, pIdx]);

  const activePlayers = useMemo(() => {
    return playerOrder.filter(([id, p]) => !p.eliminated);
  }, [playerOrder]);

  const activePlayerIds = useMemo(() => {
    if (!players) return new Set();
    return new Set(Object.keys(players));
  }, [players]);

  const isEliminated = Boolean(players?.[myPlayerId]?.eliminated);
  const myPeekCharges = publicState?.peekCharges?.[myPlayerId] ?? 3;

  const [mercyState, setMercyState] = useState({});
  const [claimedSlots, setClaimedSlots] = useState({});
  const [copiedCode, setCopiedCode] = useState(false);
  const [myHand, setMyHand] = useState([]);
  const [pendingCard, setPendingCard] = useState(null);
  const [swapTarget, setSwapTarget] = useState(false);
  const [activeEvent, setActiveEvent] = useState(null);
  const seenEventIdRef = useRef(null);
  const eventTimerRef = useRef(null);
  const penaltyTimerRef = useRef(null);
  const [now, setNow] = useState(Date.now());
  const [penaltyFlight, setPenaltyFlight] = useState(null);
  const [unoBanner, setUnoBanner] = useState(null);
  const unoBannerTimerRef = useRef(null);

  // Live timer tick for accurate countdowns (Catch UNO 3s, Mercy timers)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  // Peeking reveals state
  const [peekReveals, setPeekReveals] = useState({});

  // Presence state for online/inactive tracking
  const [presence, setPresence] = useState({});

  // Celebration Camera state on winning screen
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // SFX Mute & Turn Tracking
  const [sfxMuted, setSfxMuted] = useState(isSoundMuted());
  const prevIsMyTurnRef = useRef(false);
  const prevStatusRef = useRef(null);

  // Spectator Mode State for Eliminated Players
  const [spectatingPlayerId, setSpectatingPlayerId] = useState(null);
  const [spectatedHand, setSpectatedHand] = useState([]);

  // Locked spectator pick modal
  const [showSpectatorPicker, setShowSpectatorPicker] = useState(false);

  // Outside spectator: session.isSpectator = true
  const isOutsideSpectator = Boolean(session && session.isSpectator);

  // Spectators watching me (for "who's watching" badge)
  const [watchersOfMe, setWatchersOfMe] = useState([]);

  // Flag to prevent double-trigger of return-to-lobby
  const [returningToLobby, setReturningToLobby] = useState(false);

  // Client-side Color Roulette Inspection State (100% local, zero disruption to others)
  const [inspectingRoulette, setInspectingRoulette] = useState(false);
  const [inspectMode, setInspectMode] = useState('peel'); // 'peel' or 'all'
  const [peeledCount, setPeeledCount] = useState(0);

  const cardsToInspect = useMemo(() => {
    if (publicState?.roulettePile && publicState.roulettePile.length > 0) {
      return publicState.roulettePile;
    }
    return publicState?.lastRoulette?.cards || [];
  }, [publicState?.roulettePile, publicState?.lastRoulette?.cards]);

  const rouletteTheme = useMemo(() => {
    return getRouletteTheme(publicState?.rouletteTargetColor);
  }, [publicState?.rouletteTargetColor]);

  // Listen for special global events like 7 (swap), 0 (pass hands), reshuffle, discardAll, colorRouletteStarted, unoCalled, and penaltyDraw
  useEffect(() => {
    const evt = publicState?.lastEvent;
    if (evt && evt.id && evt.id !== seenEventIdRef.current) {
      seenEventIdRef.current = evt.id;
      if (OVERLAY_EVENT_TYPES.includes(evt.type)) {
        setActiveEvent(evt);
        if (eventTimerRef.current) clearTimeout(eventTimerRef.current);
        eventTimerRef.current = setTimeout(() => {
          setActiveEvent(null);
        }, 1500);
      } else if (evt.type === 'unoCalled') {
        playUnoAlert();
        setUnoBanner({
          id: evt.id,
          playerName: evt.playerName,
          isMe: evt.playerId === myPlayerId,
        });
        if (unoBannerTimerRef.current) clearTimeout(unoBannerTimerRef.current);
        unoBannerTimerRef.current = setTimeout(() => {
          setUnoBanner(null);
        }, 3200);
      } else if (evt.type === 'penaltyDraw') {
        playPenaltyHit();
        const count = Math.min(10, Math.max(2, evt.count || 2));
        setPenaltyFlight({
          count,
          exactCount: evt.count,
          targetPlayerId: evt.targetPlayerId,
          targetPlayerName: evt.targetPlayerName || 'Player',
          targetIsMe: evt.targetPlayerId === myPlayerId,
          id: evt.id,
        });
        if (penaltyTimerRef.current) clearTimeout(penaltyTimerRef.current);
        penaltyTimerRef.current = setTimeout(() => {
          setPenaltyFlight(null);
        }, 2200);
      }
    }
  }, [publicState?.lastEvent?.id, myPlayerId]);

  // Clean up overlay timers on unmount
  useEffect(() => {
    return () => {
      if (eventTimerRef.current) clearTimeout(eventTimerRef.current);
      if (penaltyTimerRef.current) clearTimeout(penaltyTimerRef.current);
      if (unoBannerTimerRef.current) clearTimeout(unoBannerTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsub1 = roomSync.listenToPublicState(roomCode, setPublicState);
    const unsub2 = roomSync.listenToPlayers(roomCode, setPlayers);
    const unsub3 = roomSync.listenToMyHand(roomCode, myPlayerId, setMyHand);
    const unsub4 = roomSync.listenToMercy(roomCode, setMercyState);
    const unsub5 = roomSync.listenToClaimedSlots(roomCode, setClaimedSlots);
    const unsubPresence = roomSync.listenToPresence(roomCode, setPresence);
    const unsubMyPresence = roomSync.setupPresence(roomCode, myPlayerId);
    return () => {
      unsub1();
      unsub2();
      unsub3();
      unsub4();
      unsub5();
      unsubPresence();
      unsubMyPresence();
      if (session.hostUnsubscribe) session.hostUnsubscribe();
    };
  }, [roomCode, myPlayerId, session]);

  // Clean up celebration camera stream if active on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Connect celebration camera stream to video element
  useEffect(() => {
    if (camActive && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [camActive]);

  async function toggleCelebrationCam() {
    playClickTick();
    if (camActive) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      setCamActive(false);
      setCamError('');
    } else {
      try {
        setCamError('');
        if (!navigator?.mediaDevices?.getUserMedia) {
          setCamError('Camera requires HTTPS or is not supported in this browser.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
          audio: false
        });
        streamRef.current = stream;
        setCamActive(true);
      } catch (err) {
        console.warn('Celebration camera access error:', err);
        setCamError('Camera access unavailable or declined.');
      }
    }
  }



  // Listen to spectated player's hand in real-time
  useEffect(() => {
    if ((!isEliminated && !isOutsideSpectator) || !spectatingPlayerId) return;
    const unsub = roomSync.listenToMyHand(roomCode, spectatingPlayerId, setSpectatedHand);
    return () => unsub();
  }, [isEliminated, spectatingPlayerId, roomCode]);


  // Listen to spectators node to derive "who is watching me"
  useEffect(() => {
    if (isEliminated || isOutsideSpectator) return;
    const unsub = roomSync.listenToSpectators(roomCode, (specs) => {
      const watchers = Object.values(specs).filter(s => s.targetPlayerId === myPlayerId);
      setWatchersOfMe(watchers);
    });
    return () => unsub();
  }, [roomCode, myPlayerId, isEliminated, isOutsideSpectator]);

  // Non-host: listen for meta.status flipping to "waiting" = host triggered return-to-lobby
  useEffect(() => {
    if (session && session.isHost) return;
    const unsub = roomSync.listenToMetaStatus(roomCode, (status) => {
      if (status === "waiting") {
        setReturningToLobby(true);
        if (onReturnToLobby) {
          onReturnToLobby({ roomCode, myPlayerId, isHost: false });
        }
      }
    });
    return () => unsub();
  }, [roomCode, myPlayerId, onReturnToLobby]);

  // Show spectator picker when spectating player gets eliminated
  useEffect(() => {
    if (!isEliminated && !isOutsideSpectator) return;
    const chosenStillActive = activePlayers.some(([id]) => id === spectatingPlayerId);
    if (!chosenStillActive) {
      setSpectatingPlayerId(null);
      setShowSpectatorPicker(true);
    }
  }, [isEliminated, isOutsideSpectator, spectatingPlayerId, activePlayers]);

  const isMyTurn = !isEliminated && publicState?.currentPlayerIndex === effectivePlayerIndex;

  // Play turn alert chime when it becomes my turn
  useEffect(() => {
    if (isMyTurn && !prevIsMyTurnRef.current && !isEliminated) {
      playTurnAlertChime();
    }
    prevIsMyTurnRef.current = isMyTurn;
  }, [isMyTurn, isEliminated]);

  // Play fanfare and clear active session when game finishes
  useEffect(() => {
    if (publicState?.status === 'finished' || publicState?.winnerId) {
      safeRemoveStorage('uno_active_session');
      if (prevStatusRef.current !== 'finished') {
        playWinFanfare();
      }
    }
    prevStatusRef.current = publicState?.status;
  }, [publicState?.status, publicState?.winnerId]);

  if (!publicState || !players) {
    return <div className="table-screen"><p className="turn-banner">Loading table...</p></div>;
  }

  if (publicState.status === 'finished') {
    const winner = players[publicState.winnerId];
    const rankings = publicState.finalRankings || [];

    // Fallback if finalRankings isn't populated yet
    let computedRankings = rankings;
    if (!computedRankings || computedRankings.length === 0) {
      const all = Object.entries(players).map(([id, p]) => ({
        id,
        name: p.name,
        eliminated: p.eliminated,
        handCount: p.handCount || 0,
      }));
      const w = all.find(p => p.id === publicState.winnerId);
      const active = all.filter(p => !p.eliminated && p.id !== publicState.winnerId);
      active.sort((a, b) => a.handCount - b.handCount);
      const elim = all.filter(p => p.eliminated);
      computedRankings = [];
      if (w) computedRankings.push({ playerId: w.id, name: w.name, rank: 1, cardsLeft: w.handCount, disqualified: false });
      active.forEach((p, i) => computedRankings.push({ playerId: p.id, name: p.name, rank: i + 2, cardsLeft: p.handCount, disqualified: false }));
      elim.forEach(p => computedRankings.push({ playerId: p.id, name: p.name, rank: null, cardsLeft: p.handCount, disqualified: true, reason: 'Exceeded 25 cards (Mercy Rule)' }));
    }

    const podium = computedRankings.filter(r => !r.disqualified);
    const disqualified = computedRankings.filter(r => r.disqualified);

    async function handleToggleCelebrationCam() {
      playClickTick();
      try {
        if (!voice.inVoice) {
          await voice.joinVoice();
        }
        await voice.toggleCamera();
      } catch (err) {
        console.warn('Celebration camera toggle error:', err);
      }
    }

    function handleLeaveGame() {
      playClickTick();
      if (voice.isCameraOn) {
        voice.disableCamera();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      try {
        localStorage.removeItem('uno_active_session');
        sessionStorage.removeItem('uno_active_session');
      } catch {}
      window.location.reload();
    }

    return (
      <div className="game-over-screen">
        <div className="game-over-card">
          <div className="game-over-header">
            <span className="trophy-icon">🏆</span>
            <h1 className="game-over-title">
              {winner ? `${winner.name} has won the table!` : 'The table has concluded'}
            </h1>
            <p className="game-over-subtitle">Room {roomCode} • Official Match Standings</p>
          </div>

          {/* Celebration Video Cam Reaction Section (The Only New Addition) */}
          <div className="celebration-cam-container">
            <button
              className={`celebration-cam-toggle ${voice.isCameraOn ? 'cam-active' : ''}`}
              onClick={handleToggleCelebrationCam}
              type="button"
            >
              {voice.isCameraOn ? '📷 Turn Off Celebration Cam' : '🎥 Celebration Cam (Show Reaction)'}
            </button>

            {voice.cameraError && (
              <p className="celebration-cam-error">
                ⚠️ {voice.cameraError}
              </p>
            )}

            {(voice.isCameraOn || (voice.remoteVideoUsers && voice.remoteVideoUsers.length > 0)) && (
              <div className="celebration-video-grid">
                {voice.isCameraOn && (
                  <CelebrationVideoTile
                    target="local"
                    label={myName}
                    playVideo={voice.playVideo}
                    isLocal={true}
                  />
                )}
                {voice.remoteVideoUsers?.map(u => (
                  <CelebrationVideoTile
                    key={u.uid}
                    target={u.uid}
                    label={players?.[u.playerId]?.name || 'Player'}
                    playVideo={voice.playVideo}
                    isLocal={false}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="standings-container">
            {/* Podium / Ranked Positions */}
            <div className="standings-section">
              <h3 className="standings-heading">Final Standings</h3>
              <div className="rankings-list">
                {podium.map((r) => {
                  const medal = r.rank === 1 ? '🥇 1st Place' : r.rank === 2 ? '🥈 2nd Place' : r.rank === 3 ? '🥉 3rd Place' : `${r.rank}th Place`;
                  return (
                    <div key={r.playerId} className={`ranking-item ${r.rank === 1 ? 'rank-1' : ''}`}>
                      <div className="rank-badge">{medal}</div>
                      <div className="rank-player-info">
                        <span className="rank-player-name">{r.name} {r.playerId === myPlayerId ? '(You)' : ''}</span>
                        <span className="rank-player-sub">
                          {r.rank === 1 ? (r.cardsLeft === 0 ? 'Emptied hand (Clean Win)' : 'Last Survivor Standing') : `${r.cardsLeft} cards remaining`}
                        </span>
                      </div>
                      {r.rank === 1 && <span className="winner-tag">CHAMPION</span>}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Disqualified Players (Mercy Rule: 26+ cards) */}
            {disqualified.length > 0 && (
              <div className="disqualified-section">
                <h3 className="disqualified-heading">Disqualified Players</h3>
                <div className="disqualified-list">
                  {disqualified.map((r) => (
                    <div key={r.playerId} className="disqualified-item">
                      <div className="disqualified-badge">🚫 DISQUALIFIED</div>
                      <div className="disqualified-info">
                        <span className="disqualified-name">{r.name} {r.playerId === myPlayerId ? '(You)' : ''}</span>
                        <span className="disqualified-reason">Exceeded 25 cards ({r.cardsLeft >= 26 ? `Holding ${r.cardsLeft} cards` : 'Mercy Rule Elimination'})</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="game-over-actions">
            {session && session.isHost ? (
              <button
                className="btn btn-primary leave-btn return-to-lobby-btn"
                onClick={async () => {
                  playClickTick();
                  try { await roomSync.returnRoomToLobby(roomCode); } catch(e) { console.error(e); }
                  if (onReturnToLobby) {
                    onReturnToLobby({ roomCode, myPlayerId, isHost: true });
                  } else { handleLeaveGame(); }
                }}
              >
                🏠 Play Again (Same Room)
              </button>
            ) : (
              <div className="waiting-for-host-pill">
                <span className="waiting-dot" />
                Waiting for host to start next round...
              </div>
            )}
            <button className="btn btn-secondary leave-btn" onClick={handleLeaveGame} style={{ marginTop: "8px" }}>
              🚪 Leave Room
            </button>
          </div>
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

  const top = publicState.discardPile[publicState.discardPile.length - 1];
  const stackActive = publicState.drawStack > 0;
  const hasCalledUno = Boolean(publicState.unoCalls && publicState.unoCalls[myPlayerId]);

  // Check if someone can be caught for missing UNO
  const catchOpp = publicState.unoCatchOpportunity;
  const canCatchOpponent = Boolean(catchOpp && catchOpp.playerId !== myPlayerId && now < catchOpp.expiresAt);

  const hasPlayableCard = myHand.some(card => {
    if (publicState.rouletteTargetColor) return card.color === publicState.rouletteTargetColor;
    if (WILD_FAMILY.includes(card.type)) return true;
    return isLegalPlay(card, top, publicState.currentColor, publicState.drawStack, publicState.rouletteTargetColor);
  });

  // UNO Call Button:
  // - Visible on my turn when holding 2 cards AND holding a legal card to play down to 1 card.
  // - Also visible when holding 1 card without having called UNO yet (urgent window to call before opponent catches).
  const showUnoCallButton = !isEliminated && !publicState.rouletteActive && (
    (isMyTurn && myHand.length === 2 && hasPlayableCard) ||
    (myHand.length === 1 && !hasCalledUno)
  );

  // Active mercy rule process for any player
  const activeMercy = Object.entries(mercyState || {}).find(([_, p]) => p.phase && p.phase !== 'none' && !p.phase.startsWith('resolved'));
  const activeMercyPlayerId = activeMercy ? activeMercy[0] : null;
  const activeMercyProc = activeMercy ? activeMercy[1] : null;

  function sendAction(action) {
    roomSync.sendAction(roomCode, { ...action, playerId: myPlayerId, playerIndex: effectivePlayerIndex });
  }

  function handleCallUno() {
    playUnoAlert();
    sendAction({ type: 'callUno' });
  }

  function handleCatchUno() {
    if (!catchOpp) return;
    playUnoAlert();
    sendAction({ type: 'catchUno', targetPlayerId: catchOpp.playerId });
  }

  function handleCastVote(vote) {
    if (!activeMercyPlayerId) return;
    playClickTick();
    sendAction({ type: 'castMercyVote', targetPlayerId: activeMercyPlayerId, voterId: myPlayerId, vote });
  }

  function handlePeek(targetPlayerId) {
    if (myPeekCharges <= 0) return;
    playClickTick();
    sendAction({ type: 'peekHand', targetPlayerId });
    setPeekReveals(prev => ({
      ...prev,
      [targetPlayerId]: Date.now() + 30000,
    }));
  }

  function handleCardClick(card) {
    if (isEliminated || !isMyTurn) return;
    if (publicState.rouletteActive) return;
    if (publicState.forcedPlayCardId && card.id !== publicState.forcedPlayCardId) return;

    const legal = stackActive
      ? canStackOnto(card, publicState.drawStackTopCard)
      : publicState.forcedPlayCardId
      ? card.id === publicState.forcedPlayCardId
      : isLegalPlay(card, top, publicState.currentColor, publicState.drawStack, publicState.rouletteTargetColor);
    if (!legal) return;

    if (WILD_FAMILY.includes(card.type) && card.type !== 'colorRoulette') {
      playClickTick();
      setPendingCard(card);
      return;
    }
    if (card.type === 'colorRoulette') {
      playClickTick();
      setPendingCard(card);
      return;
    }
    if (card.type === 'number' && card.value === 7) {
      playClickTick();
      setPendingCard(card);
      setSwapTarget(true);
      return;
    }

    if (card.type === 'reverse' || card.type === 'wildReverseDraw4') {
      playReverseWhoosh();
    } else {
      playCardSnap();
    }
    sendAction({ type: 'playCard', cardId: card.id, options: {} });
  }

  function resolvePendingColor(color) {
    if (!pendingCard) return;
    playCardSnap();
    const key = pendingCard.type === 'colorRoulette' ? 'rouletteColor' : 'chosenColor';
    sendAction({ type: 'playCard', cardId: pendingCard.id, options: { [key]: color } });
    setPendingCard(null);
  }

  function resolveSwapTarget(targetIndex) {
    if (!pendingCard) return;
    playCardSnap();
    sendAction({ type: 'playCard', cardId: pendingCard.id, options: { swapTargetIndex: targetIndex } });
    setPendingCard(null);
    setSwapTarget(false);
  }

  function cancelPendingCard() {
    playClickTick();
    setPendingCard(null);
    setSwapTarget(false);
  }

  function handleDrawClick() {
    if (!isMyTurn) return;
    playDrawCardSlide();
    if (publicState.rouletteActive) {
      sendAction({ type: 'drawRouletteCard' });
      return;
    }
    if (publicState.rouletteTargetColor && !publicState.rouletteActive) {
      // Color already found! Extra draws are prohibited!
      return;
    }
    if (stackActive) {
      playPenaltyHit();
      setPenaltyFlight({
        count: Math.min(10, Math.max(2, publicState.drawStack || 2)),
        exactCount: publicState.drawStack,
        targetPlayerId: myPlayerId,
        targetPlayerName: players[myPlayerId]?.name || 'You',
        targetIsMe: true,
        id: `local-${Date.now()}`,
      });
      setTimeout(() => {
        setPenaltyFlight(null);
      }, 2200);
      sendAction({ type: 'takeStackPenalty' });
    } else {
      if (publicState.hasDrawnThisTurn || publicState.forcedPlayCardId) return;
      sendAction({ type: 'drawVoluntary' });
    }
  }

  function handlePassClick() {
    if (!isMyTurn) return;
    playClickTick();
    sendAction({ type: 'endTurnVoluntary' });
  }

  function formatTimeRemaining(ms) {
    if (!ms || ms <= 0) return '0:00';
    const s = Math.ceil(ms / 1000);
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  function handleCopyCode() {
    playClickTick();
    navigator.clipboard?.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  const unjoinedPlayers = playerOrder.filter(([id]) => !claimedSlots || !claimedSlots[id]);

  return (
    <div className="table-screen">
      {/* Sleek White UNO Call Announcement Banner */}
      {unoBanner && (
        <div className="uno-call-white-banner">
          <div className="uno-banner-content">
            <span className="uno-banner-icon">📣</span>
            <div className="uno-banner-text-group">
              <span className="uno-banner-text">
                <strong>{unoBanner.isMe ? 'YOU' : unoBanner.playerName.toUpperCase()}</strong> CALLED <strong>UNO!</strong>
              </span>
              <span className="uno-banner-sub">Down to the last card!</span>
            </div>
          </div>
        </div>
      )}

      <div className="top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className="room-code-badge"
            onClick={handleCopyCode}
            title="Click to copy Room Code"
            style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none' }}
          >
            <span>Room: {roomCode}</span>
            <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>{copiedCode ? '✓ Copied' : '📋'}</span>
          </button>
          <span style={{
            padding: '4px 12px',
            borderRadius: '20px',
            background: 'rgba(255, 255, 255, 0.08)',
            border: voice.speakingUsers.includes(myPlayerId) ? '1.5px solid #00f2fe' : '1px solid rgba(255, 255, 255, 0.22)',
            boxShadow: voice.speakingUsers.includes(myPlayerId) ? '0 0 12px rgba(0, 242, 254, 0.7)' : 'none',
            color: '#ffffff',
            fontSize: '0.85rem',
            fontWeight: 'bold',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px'
          }}>
            You: {myName}
            {voice.inVoice && (
              <span title={voice.isMuted ? 'Microphone muted' : voice.speakingUsers.includes(myPlayerId) ? 'Speaking!' : 'Microphone on'}>
                {voice.isMuted ? '🔇' : voice.speakingUsers.includes(myPlayerId) ? '🟢' : '🎤'}
              </span>
            )}
          </span>

          {/* Voice Chat Controls */}
          {voice.inVoice ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(0, 242, 254, 0.1)', border: '1px solid rgba(0, 242, 254, 0.35)', borderRadius: '20px', padding: '2px 8px' }}>
              <span style={{ fontSize: '0.8rem', color: '#00f2fe', fontWeight: 600 }}>
                🎙️ Voice ({voice.peersCount})
              </span>
              <button
                type="button"
                className="action-pill"
                onClick={voice.toggleMute}
                title={voice.isMuted ? 'Unmute microphone' : 'Mute microphone'}
                style={{
                  background: voice.isMuted ? 'rgba(231, 76, 60, 0.25)' : 'rgba(46, 204, 113, 0.25)',
                  border: voice.isMuted ? '1px solid #e74c3c' : '1px solid #2ecc71',
                  color: '#fff',
                  borderRadius: '16px',
                  padding: '2px 8px',
                  fontSize: '0.75rem',
                  cursor: 'pointer'
                }}
              >
                {voice.isMuted ? '🔇 Muted' : '🎤 Mic On'}
              </button>
              <button
                type="button"
                className="action-pill"
                onClick={voice.toggleDeafen}
                title={voice.isDeafened ? 'Undeafen audio' : 'Deafen (mute other players)'}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#fff',
                  borderRadius: '16px',
                  padding: '2px 8px',
                  fontSize: '0.75rem',
                  cursor: 'pointer'
                }}
              >
                {voice.isDeafened ? '🔈 Deafened' : '🔊 Sound'}
              </button>
              <button
                type="button"
                className="action-pill"
                onClick={voice.leaveVoice}
                title="Disconnect from voice chat"
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: 'rgba(255, 255, 255, 0.6)',
                  borderRadius: '16px',
                  padding: '2px 6px',
                  fontSize: '0.75rem',
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="action-pill"
              disabled={voice.isConnecting}
              onClick={voice.joinVoice}
              title="Join voice chat with other players"
              style={{
                background: 'rgba(0, 242, 254, 0.15)',
                border: '1.5px solid #00f2fe',
                color: '#00f2fe',
                borderRadius: '20px',
                padding: '4px 12px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 0 10px rgba(0, 242, 254, 0.25)'
              }}
            >
              {voice.isConnecting ? '⏳ Connecting...' : '🎙️ Join Voice'}
            </button>
          )}

          {voice.error && (
            <span style={{ fontSize: '0.75rem', color: '#ff6b6b' }} title={voice.error}>
              ⚠️ {voice.error}
            </span>
          )}
        </div>

        {/* Game Audio SFX Toggle */}
        <button
          className="action-pill"
          onClick={() => {
            const next = toggleSoundMute();
            setSfxMuted(next);
            if (!next) playClickTick();
          }}
          title="Toggle game sound effects"
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            color: '#ffffff',
            borderRadius: '20px',
            padding: '4px 12px',
            fontSize: '0.8rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          {sfxMuted ? '🔇 Sound Off' : '🔊 Sound On'}
        </button>

        <div className="table-direction-badge">
          Direction: {publicState.direction === 1 ? 'Clockwise ↷' : 'Counter-Clockwise ↶'}
        </div>
        <span>{playerOrder.length} players</span>
      </div>

      {/* Waiting Room Banner if some players haven't joined yet */}
      {unjoinedPlayers.length > 0 && (
        <div style={{
          margin: '4px 16px 8px',
          padding: '10px 16px',
          background: 'rgba(255, 255, 255, 0.04)',
          border: '1px dashed rgba(255, 255, 255, 0.22)',
          borderRadius: '10px',
          fontSize: '0.85rem',
          color: 'rgba(255, 255, 255, 0.9)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap'
        }}>
          <div>
            ⏳ <strong>Waiting for players:</strong> Share Room Code <strong style={{ color: '#ffffff', letterSpacing: '1px' }}>{roomCode}</strong>.
            {' '}Waiting for {unjoinedPlayers.map(([, p]) => `"${p.name}"`).join(', ')} to click <strong>"Join a game"</strong> from their device.
          </div>
          <button
            className="btn btn-secondary"
            style={{ padding: '4px 12px', fontSize: '0.8rem' }}
            onClick={handleCopyCode}
          >
            {copiedCode ? '✓ Copied!' : 'Copy Code'}
          </button>
        </div>
      )}

      {/* Opponent Row */}
      <div className="opponents-row">
        {playerOrder
          .filter(([id]) => id !== myPlayerId)
          .map(([id, p]) => {
            const idx = Number(id.replace('p', ''));
            const pMercy = mercyState ? mercyState[id] : null;
            const hasMercy = pMercy && pMercy.phase && pMercy.phase !== 'none' && !pMercy.phase.startsWith('resolved');
            const timeLeft = hasMercy && pMercy.phaseExpiresAt ? Math.max(0, pMercy.phaseExpiresAt - now) : 0;
            const isConnected = Boolean(claimedSlots && claimedSlots[id]);
            const isOnline = Boolean(presence[id]?.online) && (now - (presence[id]?.lastSeen || 0) < 15000);
            const isPeeked = peekReveals[id] && peekReveals[id] > now;
            const isSpeaking = voice.speakingUsers.includes(id);

            return (
              <div
                key={id}
                className={`opponent ${publicState.currentPlayerIndex === idx ? 'active-turn' : ''} ${p.eliminated ? 'eliminated' : ''} ${isSpeaking ? 'speaking-pulse' : ''}`}
              >
                <span className="opponent-name">
                  {p.name} {isSpeaking && <span title="Speaking now">🗣️</span>} <span title={isOnline ? 'Active in game' : 'Inactive (away/offline)'}>{isOnline ? '🟢' : '⏳'}</span>
                </span>
                <div className="mini-card-stack">
                  {Array.from({ length: Math.min(p.handCount, 10) }).map((_, k) => (
                    <div key={k} className="mini-card" />
                  ))}
                </div>
                {isPeeked && (
                  <span className="peek-revealed-badge">👁️ {p.handCount} cards!</span>
                )}

                {/* Mercy rule timer ticker above opponent avatar */}
                {hasMercy && (
                  <div className="mercy-badge">
                    <span className="mercy-pulse" />
                    <span>
                      {pMercy.phase === 'digging_out' ? `Dig-Out ${formatTimeRemaining(timeLeft)}` :
                       pMercy.phase === 'voting' ? `Voting ${formatTimeRemaining(timeLeft)}` :
                       `Final Window ${formatTimeRemaining(timeLeft)}`}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Center Table */}
      <div className="center-table">
        {/* 3D Isometric Draw Deck with Observable Physical Thickness */}
        <div
          className={`deck-3d-wrapper ${publicState.rouletteActive && isMyTurn ? 'deck-roulette-pulse' : ''} ${publicState.rouletteTargetColor && !publicState.rouletteActive ? 'deck-disabled' : ''}`}
          style={{ '--roulette-color-glow': rouletteTheme.hex }}
          onClick={handleDrawClick}
          title={
            publicState.rouletteTargetColor && !publicState.rouletteActive
              ? `Target color ${rouletteTheme.name} found! You cannot draw extra cards.`
              : publicState.rouletteActive && isMyTurn
              ? `Click to reveal card for ${rouletteTheme.name}!`
              : 'Draw Deck'
          }
        >
          <div className="deck-3d-stage">
            {Array.from({ length: Math.min(16, Math.max(3, Math.ceil((publicState.deckCount || 0) / 10))) }).map((_, i, arr) => (
              <div
                key={i}
                className="deck-card-layer"
                style={{
                  transform: `translateZ(${-i * 2.2}px) translateY(${i * 1.4}px)`,
                  zIndex: arr.length - i,
                }}
              />
            ))}
            <div className="deck-top-card" style={{ transform: 'translateZ(2px)' }}>
              <img
                src="/cards/card_back.webp"
                alt="Draw Deck"
                className="deck-top-img"
                draggable={false}
                onError={(e) => { e.currentTarget.src = '/cards/card_back.png'; }}
              />
              <span className="deck-count-tag">{publicState.deckCount} left</span>
            </div>
          </div>
        </div>

        {/* Catch UNO Button - Positioned in the middle between both decks */}
        {canCatchOpponent && (
          <div className="center-catch-uno-wrapper">
            <button
              className="center-catch-uno-btn"
              onClick={handleCatchUno}
              title={`Catch ${catchOpp.playerName} for missing UNO!`}
            >
              <div className="catch-pulse-ring" />
              <div className="catch-content">
                <span className="catch-badge-alert">⚠️ MISSED UNO!</span>
                <span className="catch-action-text">CATCH {catchOpp.playerName.toUpperCase()}!</span>
                <span className="catch-penalty-text">+2 PENALTY CARDS</span>
                <div className="catch-timer-track">
                  <div
                    className="catch-timer-bar-fill"
                    style={{
                      width: `${Math.max(0, Math.min(100, ((catchOpp.expiresAt - now) / 3000) * 100))}%`
                    }}
                  />
                </div>
              </div>
            </button>
          </div>
        )}

        {/* Dynamic Penalty Cards Flight Animation (+4, +6, +10, etc.) */}
        {penaltyFlight && (
          <div className="penalty-flight-stage">
            <div className="penalty-flight-badge">
              💥 {penaltyFlight.targetIsMe ? `TAKING +${penaltyFlight.exactCount} PENALTY CARDS!` : `${penaltyFlight.targetPlayerName} TAKES +${penaltyFlight.exactCount}!`}
            </div>
            <div className="penalty-flight-cards">
              {Array.from({ length: penaltyFlight.count }).map((_, i) => (
                <div
                  key={i}
                  className={`penalty-flight-card ${penaltyFlight.targetIsMe ? 'flight-to-me' : 'flight-to-opp'}`}
                  style={{
                    '--card-idx': i,
                    '--card-total': penaltyFlight.count,
                    animationDelay: `${i * 0.09}s`,
                  }}
                >
                  <img src="/cards/card_back.webp" alt="Card Flight" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/card_back.png'; }} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Interactive Color Roulette Stage with Dynamic Matching Color */}
        {(publicState.rouletteActive || (publicState.roulettePile && publicState.roulettePile.length > 0)) && (
          <div
            className="roulette-interactive-stage"
            style={{
              background: rouletteTheme.stageBg,
              borderColor: rouletteTheme.stageBorder,
              boxShadow: rouletteTheme.stageGlow,
            }}
          >
            <div
              className="roulette-header-badge"
              style={{
                borderColor: rouletteTheme.border,
                boxShadow: `0 0 16px ${rouletteTheme.hex}77`,
                background: 'rgba(0, 0, 0, 0.85)',
              }}
            >
              <span className="roulette-icon" style={{ fontSize: '1.05rem', filter: `drop-shadow(0 0 6px ${rouletteTheme.hex})` }}>
                {rouletteTheme.dot}
              </span>
              <span style={{ color: '#ffffff', letterSpacing: '0.8px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span>SEEKING</span>
                <span
                  className="roulette-target-color-highlight"
                  style={{
                    color: rouletteTheme.hex,
                    background: rouletteTheme.bg,
                    border: `1.5px solid ${rouletteTheme.border}`,
                    boxShadow: rouletteTheme.glow,
                    padding: '2px 10px',
                    borderRadius: '12px',
                    fontWeight: '900',
                    letterSpacing: '1px',
                    textTransform: 'uppercase',
                    display: 'inline-block',
                  }}
                >
                  {rouletteTheme.name.toUpperCase()}
                </span>
              </span>
            </div>

            <div className="roulette-card-display">
              {publicState.roulettePile && publicState.roulettePile.length > 0 ? (
                <div
                  className="roulette-pile-stack"
                  onClick={() => {
                    playClickTick();
                    setPeeledCount(0);
                    setInspectingRoulette(true);
                  }}
                  title="Click to inspect revealed cards"
                >
                  {publicState.roulettePile.slice(-5).map((c, i, arr) => {
                    const isTop = i === arr.length - 1;
                    return (
                      <div
                        key={c.id || `${publicState.roulettePile.length - arr.length + i}`}
                        className={`roulette-card-wrapper ${isTop ? 'roulette-flip-card' : ''}`}
                        style={getRouletteJitter(c, i, isTop, arr.length)}
                      >
                        <Card card={c} size="normal" />
                      </div>
                    );
                  })}
                  <div className="roulette-stack-hint">🔍 Inspect</div>
                </div>
              ) : (
                <div
                  className="roulette-empty-slot"
                  onClick={handleDrawClick}
                  style={{
                    cursor: isMyTurn && publicState.rouletteActive ? 'pointer' : 'default',
                    borderColor: `${rouletteTheme.hex}88`,
                    boxShadow: isMyTurn && publicState.rouletteActive ? `0 0 14px ${rouletteTheme.hex}55` : 'none',
                  }}
                >
                  <span style={{ color: isMyTurn ? rouletteTheme.hex : 'var(--brass-dim)', fontWeight: isMyTurn ? 700 : 500 }}>
                    {isMyTurn ? '👉 Click deck to reveal' : 'Waiting for draw...'}
                  </span>
                </div>
              )}
            </div>

            <div className="roulette-counter-badge">
              {publicState.rouletteActive ? (
                isMyTurn ? (
                  <span
                    className="roulette-prompt-pulse"
                    style={{
                      color: rouletteTheme.hex,
                      textShadow: `0 0 12px ${rouletteTheme.hex}`,
                    }}
                  >
                    👆 Click Deck to Reveal Card #{(publicState.roulettePile?.length || 0) + 1}
                  </span>
                ) : (
                  <span>
                    {players[playerOrder[publicState.currentPlayerIndex]?.[0]]?.name || 'Player'} is drawing... ({publicState.roulettePile?.length || 0} drawn)
                  </span>
                )
              ) : (
                <span
                  className="roulette-match-success"
                  style={{
                    color: rouletteTheme.hex,
                    textShadow: rouletteTheme.glow,
                  }}
                >
                  ✓ {rouletteTheme.name.toUpperCase()} found! (+{publicState.roulettePile?.length || 0} cards)
                </span>
              )}
            </div>

            {publicState.roulettePile && publicState.roulettePile.length > 0 && (
              <button
                className="roulette-inspect-btn"
                onClick={() => {
                  playClickTick();
                  setPeeledCount(0);
                  setInspectingRoulette(true);
                }}
                style={{
                  color: rouletteTheme.hex,
                  borderColor: `${rouletteTheme.hex}88`,
                  background: rouletteTheme.bg,
                }}
              >
                👁️ Inspect Pile ({publicState.roulettePile.length})
              </button>
            )}
          </div>
        )}

        <div className="discard-area">
          <div className="discard-pile-stack">
            {(publicState.discardPile || []).slice(-4).map((c, i, arr) => {
              const isTop = i === arr.length - 1;
              return (
                <div key={c.id || i} className="discard-card-wrapper" style={getCardJitter(c, i, isTop, arr.length)}>
                  <Card card={c} />
                </div>
              );
            })}
          </div>
          <div
            className="current-color-indicator"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '4px 12px',
              borderRadius: '16px',
              background: 'rgba(0, 0, 0, 0.75)',
              border: `2px solid var(--card-${publicState.currentColor || 'black'})`,
              boxShadow: `0 0 14px var(--card-${publicState.currentColor || 'black'})`,
            }}
          >
            <div className="current-color-dot" style={{ background: `var(--card-${publicState.currentColor || 'black'})` }} />
            <span style={{ fontSize: '0.82rem', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--cream)', letterSpacing: '0.6px' }}>
              {publicState.currentColor || 'None'}
            </span>
          </div>
          {stackActive && <div className="stack-indicator">+{publicState.drawStack} pending</div>}
        </div>
      </div>

      {/* Last Roulette Summary Button (if roulette is not active but was played earlier) */}
      {publicState.lastRoulette && !publicState.rouletteActive && (!publicState.roulettePile || publicState.roulettePile.length === 0) && (
        <div className="last-roulette-container">
          <button
            className="last-roulette-pill-btn"
            onClick={() => {
              playClickTick();
              setPeeledCount(0);
              setInspectingRoulette(true);
            }}
            title="Review cards drawn in the last Color Roulette"
          >
            👁️ Review Last মুখ বেঁকা ({publicState.lastRoulette.cards?.length || 0} cards to {publicState.lastRoulette.victimName})
          </button>
        </div>
      )}

      <div className="turn-banner">
        {isEliminated ? (
          `👀 Spectator Mode — ${activePlayers.length} active players remaining`
        ) : isMyTurn ? (
          publicState.rouletteActive ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span>❖ মুখ বেঁকা — Click deck to reveal cards seeking</span>
              <span
                className="turn-banner-color-pill"
                style={{
                  color: rouletteTheme.hex,
                  background: rouletteTheme.bg,
                  border: `1.5px solid ${rouletteTheme.border}`,
                  boxShadow: rouletteTheme.glow,
                  padding: '2px 10px',
                  borderRadius: '12px',
                  fontWeight: '900',
                  letterSpacing: '1px',
                }}
              >
                {rouletteTheme.dot} {rouletteTheme.name.toUpperCase()}
              </span>
            </span>
          ) : publicState.rouletteTargetColor ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span>❖ TARGET FOUND! You must play a</span>
              <span
                className="turn-banner-color-pill"
                style={{
                  color: rouletteTheme.hex,
                  background: rouletteTheme.bg,
                  border: `1.5px solid ${rouletteTheme.border}`,
                  boxShadow: rouletteTheme.glow,
                  padding: '2px 10px',
                  borderRadius: '12px',
                  fontWeight: '900',
                  letterSpacing: '1px',
                }}
              >
                {rouletteTheme.dot} {rouletteTheme.name.toUpperCase()}
              </span>
              <span>card</span>
            </span>
          ) : (
            publicState.forcedPlayCardId ? "Your turn — Play the forced-drawn card" : "Your turn"
          )
        ) : (
          publicState.rouletteActive ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span>❖ মুখ বেঁকা: {players[playerOrder[publicState.currentPlayerIndex]?.[0]]?.name || 'Player'} is drawing for</span>
              <span
                className="turn-banner-color-pill"
                style={{
                  color: rouletteTheme.hex,
                  background: rouletteTheme.bg,
                  border: `1.5px solid ${rouletteTheme.border}`,
                  boxShadow: rouletteTheme.glow,
                  padding: '2px 10px',
                  borderRadius: '12px',
                  fontWeight: '900',
                  letterSpacing: '1px',
                }}
              >
                {rouletteTheme.dot} {rouletteTheme.name.toUpperCase()}
              </span>
              <span>...</span>
            </span>
          ) : (
            `${players[playerOrder[publicState.currentPlayerIndex]?.[0]]?.name || '...'}'s turn`
          )
        )}
      </div>

      {/* Locked Single-Perspective Spectator */}
      {(isEliminated || isOutsideSpectator) && (
        <div className="spectator-control-bar">
          {(showSpectatorPicker || !spectatingPlayerId) ? (
            <div className="spectator-pick-modal">
              <div className="spectator-pick-title">
                {isEliminated ? "You were eliminated." : "You joined as a spectator."}
              </div>
              <div className="spectator-pick-subtitle">Choose a player to follow:</div>
              <div className="spectator-pick-buttons">
                {activePlayers.map(([id, p]) => (
                  <button
                    key={id}
                    className="spectator-pick-btn"
                    onClick={() => {
                      playClickTick();
                      setSpectatingPlayerId(id);
                      setShowSpectatorPicker(false);
                      roomSync.setSpectatorTarget(roomCode, myPlayerId, myName, id).catch(() => {});
                    }}
                  >
                    {p.name}
                    <span style={{ opacity: 0.6, fontSize: "0.8em", marginLeft: "6px" }}>
                      ({p.handCount != null ? p.handCount : "?"} cards)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="spectator-info">
              <span className="spectator-tag">👀 Spectator Mode</span>
              <span className="spectator-current">
                Following: <strong>{players[spectatingPlayerId]?.name || "Player"}</strong>
                <span className="spectator-locked-label"> · 🔒 Locked</span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* "Who is watching me" badge */}
      {!isEliminated && !isOutsideSpectator && watchersOfMe.length > 0 && (
        <div className="watcher-badge">
          👁️ {watchersOfMe.map(w => w.name).join(", ")} {watchersOfMe.length === 1 ? "is" : "are"} watching your hand
        </div>
      )}

      {/* Hand Area */}
      <div className="hand-area">
        {(isEliminated || isOutsideSpectator) ? (
          <div className="my-hand-header">
            <span className="my-hand-badge spectator-badge">
              👀 {spectatingPlayerId ? ((players[spectatingPlayerId]?.name || 'Player') + "'s Hand (" + spectatedHand.length + " cards)") : 'Choose a player to follow...'}
            </span>
          </div>
        ) : (
          <div className="my-hand-header" style={{ gap: '10px' }}>
            <span className="my-hand-badge">{myHand.length} cards in your hand</span>
            <span className="peeks-dashboard-badge" title="Peeks can only be used during 7-card Hand Swap">
              👁️ 7-Swap Peeks: {myPeekCharges}/3 left
            </span>

            {/* Pulsing UNO Callout Button when holding 2 cards on my turn, or 1 card before being caught */}
            {showUnoCallButton && (
              <button
                className={`uno-call-btn ${hasCalledUno ? 'called' : 'ready'}`}
                onClick={handleCallUno}
                disabled={hasCalledUno}
              >
                {hasCalledUno ? '✓ UNO CALLED!' : 'SHOUT UNO!'}
              </button>
            )}
          </div>
        )}

        {/* My Mercy Timer if I have 26+ cards (exceeded 25) */}
        {!isEliminated && mercyState && mercyState[myPlayerId] && mercyState[myPlayerId].phase && !mercyState[myPlayerId].phase.startsWith('resolved') && (
          <div className="my-mercy-warning">
            ⚠️ <strong>MERCY RULE ACTIVE ({mercyState[myPlayerId].phase.toUpperCase()}):</strong> Reduce hand to 25 or fewer cards before time expires! (Holding 26+ cards causes disqualification) ({formatTimeRemaining(mercyState[myPlayerId].phaseExpiresAt - now)})
          </div>
        )}

        <div className="hand-cards">
          {((isEliminated || isOutsideSpectator) ? spectatedHand : myHand).map(card => {
            const legal = !isEliminated && isMyTurn && !publicState.rouletteActive && (
              stackActive
                ? canStackOnto(card, publicState.drawStackTopCard)
                : publicState.forcedPlayCardId
                ? card.id === publicState.forcedPlayCardId
                : isLegalPlay(card, top, publicState.currentColor, publicState.drawStack, publicState.rouletteTargetColor)
            );
            return (
              <div
                key={card.id}
                className={`hand-card-wrapper ${!legal && !isEliminated ? 'illegal' : ''} ${isEliminated ? 'spectator-card-item' : ''}`}
                onClick={() => !isEliminated && handleCardClick(card)}
              >
                <Card card={card} />
              </div>
            );
          })}
        </div>

        {isEliminated ? (
          <div className="action-row spectator-action-msg">
            <span>👀 You are spectating the match. Click any player button above to view their hand. Voice chat remains active!</span>
          </div>
        ) : (
          <div className="action-row">
            <button
              className={`btn btn-secondary ${publicState.rouletteActive && isMyTurn ? 'btn-roulette-active' : ''}`}
              onClick={handleDrawClick}
              disabled={
                !isMyTurn ||
                (publicState.rouletteTargetColor && !publicState.rouletteActive) ||
                (!publicState.rouletteActive && !stackActive && (publicState.hasDrawnThisTurn || Boolean(publicState.forcedPlayCardId)))
              }
            >
              {publicState.rouletteActive
                ? `❖ Reveal Card #${(publicState.roulettePile?.length || 0) + 1} (${(publicState.rouletteTargetColor || '').toUpperCase()})`
                : (publicState.rouletteTargetColor && !publicState.rouletteActive)
                ? `Play ${(publicState.rouletteTargetColor || '').toUpperCase()} card`
                : stackActive
                ? `Take +${publicState.drawStack}`
                : 'Draw a card'}
            </button>
            <button
              className="btn btn-secondary"
              onClick={handlePassClick}
              disabled={
                !isMyTurn ||
                stackActive ||
                publicState.rouletteActive ||
                Boolean(publicState.rouletteTargetColor) ||
                !publicState.hasDrawnThisTurn ||
                Boolean(publicState.forcedPlayCardId)
              }
            >
              Pass turn
            </button>
          </div>
        )}
      </div>

      {/* Wild Color Selection Modal */}
      {pendingCard && !swapTarget && (
        <div className="modal-overlay" onClick={cancelPendingCard}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">
              {pendingCard.type === 'colorRoulette' ? 'Choose the target color for মুখ বেঁকা' : 'Choose a color'}
            </h3>
            <div className="color-choices">
              {COLORS.map(c => (
                <div key={c} className="color-swatch" style={{ background: `var(--card-${c})` }} onClick={() => resolvePendingColor(c)} />
              ))}
            </div>
            <button className="btn btn-secondary" style={{ marginTop: '12px', width: '100%' }} onClick={cancelPendingCard}>
              Cancel (Keep card)
            </button>
          </div>
        </div>
      )}

      {/* 7-Swap Target Modal */}
      {pendingCard && swapTarget && (
        <div className="modal-overlay" onClick={cancelPendingCard}>
          <div className="modal-box swap-modal-box" onClick={e => e.stopPropagation()}>
            <div className="swap-modal-header">
              <span className="swap-modal-badge-icon">🔄</span>
              <h3 className="swap-modal-title">Choose Opponent to Swap Hands</h3>
            </div>

            <p className="swap-modal-subtitle">
              Playing a <strong>7</strong> forces an immediate hand exchange! Choose whose hand you want to take, or cancel to keep your 7.
            </p>

            <div className="swap-peek-status-bar">
              <div className="swap-peek-counter">
                👁️ Peeks Available: <strong>{myPeekCharges} / 3</strong>
              </div>
              <div className="swap-peek-tip">
                {myPeekCharges > 0
                  ? 'Tap "Peek Hand" to reveal an opponent\'s card count before swapping!'
                  : 'No peek charges remaining for this game.'}
              </div>
            </div>

            <div className="swap-player-list">
              {playerOrder
                .filter(([id]) => id !== myPlayerId && !players[id].eliminated)
                .map(([id, p]) => {
                  const isPeeked = peekReveals[id] && peekReveals[id] > now;
                  const isOnline = presence[id]?.online !== false;
                  return (
                    <div
                      key={id}
                      className="swap-player-card"
                      onClick={() => resolveSwapTarget(Number(id.replace('p', '')))}
                    >
                      <div className="swap-player-info">
                        <div className="swap-player-name-wrapper">
                          <span className="swap-player-glow-name">{p.name}</span>
                          <span title={isOnline ? 'Active in game' : 'Inactive (offline/away)'}>
                            {isOnline ? '🟢' : '⏳'}
                          </span>
                        </div>
                        <div className="swap-player-subtext">
                          {isPeeked ? (
                            <span className="swap-revealed-tag">
                              👁️ <strong>{p.handCount}</strong> cards in hand!
                            </span>
                          ) : (
                            <span className="swap-hidden-tag">
                              🃏 Hand hidden
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="swap-card-actions">
                        {!isPeeked && (
                          <button
                            type="button"
                            className="swap-peek-btn"
                            disabled={myPeekCharges <= 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePeek(id);
                            }}
                            title={myPeekCharges > 0 ? `Peek at ${p.name}'s card count (uses 1 peek charge)` : 'No peeks remaining'}
                          >
                            👁️ Peek ({myPeekCharges} left)
                          </button>
                        )}
                        <button
                          type="button"
                          className="swap-select-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            resolveSwapTarget(Number(id.replace('p', '')));
                          }}
                          title={`Swap your hand with ${p.name}`}
                        >
                          🔄 Take Hand
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>

            <button className="btn btn-secondary" style={{ marginTop: '12px', width: '100%' }} onClick={cancelPendingCard}>
              Cancel (Keep 7 &amp; choose another card)
            </button>
          </div>
        </div>
      )}

      {/* Interactive Mercy Rule Voting Modal for Opponents */}
      {activeMercyProc && activeMercyProc.phase === 'voting' && activeMercyPlayerId !== myPlayerId && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h3 className="modal-title">Mercy Rule Elimination Vote</h3>
            <p style={{ textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.95rem' }}>
              <strong>{players[activeMercyPlayerId]?.name}</strong> has failed to dig out ({players[activeMercyPlayerId]?.handCount} cards).
              <br />Time remaining: <strong>{formatTimeRemaining(activeMercyProc.phaseExpiresAt - now)}</strong>
            </p>

            <div style={{ display: 'flex', gap: '12px', width: '100%', marginTop: '8px' }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1, background: '#c1493d', borderColor: '#e74c3c' }}
                onClick={() => handleCastVote(true)}
              >
                Eliminate Now
              </button>
              <button
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => handleCastVote(false)}
              >
                Spare (1 More Min)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cinematic Hand Swap (7) / Hand Pass (0) Animation Overlay */}
      {activeEvent && OVERLAY_EVENT_TYPES.includes(activeEvent.type) && (
        <div className="event-overlay" onClick={() => setActiveEvent(null)} style={{ cursor: 'pointer' }} title="Click anywhere to dismiss">
          <div className="event-card-box" onClick={e => e.stopPropagation()} style={{ position: 'relative' }}>
            <button
              className="close-btn"
              onClick={() => setActiveEvent(null)}
              title="Close overlay"
              style={{
                position: 'absolute',
                top: '12px',
                right: '14px',
                background: 'rgba(255, 255, 255, 0.1)',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                color: '#ffffff',
                borderRadius: '50%',
                width: '28px',
                height: '28px',
                cursor: 'pointer',
                fontSize: '0.85rem'
              }}
            >
              ✕
            </button>
            {activeEvent.type === 'sevenSwap' && (
              <>
                <h2 className="event-title">🔄 HAND SWAP!</h2>
                <div className="swap-animation-stage">
                  <img src="/cards/red_7.webp" alt="Red 7" className="swap-card-left" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/red_7.png'; }} />
                  <img src="/cards/blue_7.webp" alt="Blue 7" className="swap-card-right" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/blue_7.png'; }} />
                </div>
                <div className="event-detail">
                  <strong>{activeEvent.sourceName}</strong> and <strong>{activeEvent.targetName}</strong> swapped hands!
                </div>
                <div className="event-subdetail">
                  {activeEvent.sourceName === myName
                    ? `✨ You took ${activeEvent.targetName}'s hand!`
                    : activeEvent.targetName === myName
                    ? `⚠️ ${activeEvent.sourceName} took your hand and gave you theirs!`
                    : `Hands exchanged between ${activeEvent.sourceName} and ${activeEvent.targetName}`}
                </div>
              </>
            )}

            {activeEvent.type === 'zeroPass' && (
              <>
                <h2 className="event-title">🔀 0 PLAYED — PASSING HANDS!</h2>
                <div className="pass-animation-stage">
                  <img src="/cards/yellow_0.webp" alt="Yellow 0" className="pass-orbit-card orbit-1" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/yellow_0.png'; }} />
                  <img src="/cards/green_0.webp" alt="Green 0" className="pass-orbit-card orbit-2" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/green_0.png'; }} />
                  <img src="/cards/red_0.webp" alt="Red 0" className="pass-orbit-card orbit-3" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/red_0.png'; }} />
                  <img src="/cards/blue_0.webp" alt="Blue 0" className="pass-orbit-card orbit-4" draggable={false} onError={(e) => { e.currentTarget.src = '/cards/blue_0.png'; }} />
                </div>
                <div className="event-detail">
                  All hands are passing around the table{' '}
                  <strong>{activeEvent.direction === 1 ? 'Clockwise ↷' : 'Counter-Clockwise ↶'}</strong>!
                </div>
                <div className="event-subdetail">
                  Everyone passes their entire hand to the next player!
                </div>
              </>
            )}

            {activeEvent.type === 'deckReshuffle' && (
              <>
                <h2 className="event-title">🔀 DRAW DECK REPLENISHED!</h2>
                <div className="shuffle-animation-stage">
                  <div className="shuffle-pack-left" />
                  <div className="shuffle-pack-right" />
                </div>
                <div className="event-detail">
                  Recycled <strong>{activeEvent.recycledCount} cards</strong> from the discard pile!
                </div>
                <div className="event-subdetail">
                  Cards gathered, cut, and riffle-shuffled back into the draw deck.
                </div>
              </>
            )}

            {activeEvent.type === 'discardAll' && (
              <>
                <h2 className="event-title">⇊ DISCARD ALL — FLURRY!</h2>
                <div className="discard-stream-stage">
                  {Array.from({ length: Math.min(6, Math.max(2, activeEvent.count || 3)) }).map((_, k) => {
                    const cardColor = activeEvent.color || 'red';
                    return (
                      <img
                        key={k}
                        src={`/cards/${cardColor}_discardAll.webp`}
                        alt={`${cardColor} Discard All`}
                        className="discard-stream-card"
                        draggable={false}
                        onError={(e) => { e.currentTarget.src = `/cards/${cardColor}_discardAll.png`; }}
                        style={{
                          animationDelay: `${k * 0.22}s`,
                          transform: `rotate(${(k - 2) * 8}deg)`,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="event-detail">
                  <strong>{activeEvent.playerName}</strong> discarded all matching <strong>{(activeEvent.color || '').toUpperCase()}</strong> cards!
                </div>
                <div className="event-subdetail">
                  A stream of cards rushed into the discard pile!
                </div>
              </>
            )}

            {activeEvent.type === 'colorRouletteStarted' && (
              <>
                <h2
                  className="event-title"
                  style={{
                    color: getRouletteTheme(activeEvent.targetColor).hex,
                    textShadow: getRouletteTheme(activeEvent.targetColor).glow,
                  }}
                >
                  🎲 মুখ বেঁকা CALLED!
                </h2>
                <div
                  style={{
                    width: '74px',
                    height: '74px',
                    borderRadius: '50%',
                    background: getRouletteTheme(activeEvent.targetColor).hex,
                    boxShadow: `0 0 35px ${getRouletteTheme(activeEvent.targetColor).hex}, 0 0 60px ${getRouletteTheme(activeEvent.targetColor).hex}88`,
                    border: '3px solid #ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2rem',
                    margin: '12px auto',
                    animation: 'popIn 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                  }}
                >
                  {getRouletteTheme(activeEvent.targetColor).dot}
                </div>
                <div className="event-detail">
                  <strong>{activeEvent.playerName}</strong> called মুখ বেঁকা and chose{' '}
                  <strong
                    style={{
                      color: getRouletteTheme(activeEvent.targetColor).hex,
                      textShadow: `0 0 10px ${getRouletteTheme(activeEvent.targetColor).hex}`,
                    }}
                  >
                    {activeEvent.targetColor?.toUpperCase()}
                  </strong>!
                </div>
                <div className="event-subdetail">
                  The next player must draw cards from the deck until a matching{' '}
                  <span style={{ color: getRouletteTheme(activeEvent.targetColor).hex, fontWeight: '800' }}>
                    {activeEvent.targetColor?.toUpperCase()}
                  </span> appears!
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Client-Side Roulette Stack Inspector Modal (100% Private, Zero Disruption) */}
      {inspectingRoulette && cardsToInspect.length > 0 && (
        <div className="modal-overlay" onClick={() => setInspectingRoulette(false)}>
          <div className="roulette-inspector-modal" onClick={e => e.stopPropagation()}>
            <div className="roulette-inspector-header">
              <div className="roulette-inspector-title-group">
                <span className="roulette-inspector-icon">🔍</span>
                <div>
                  <h3 style={{ margin: 0, fontFamily: 'Fraunces, serif', color: '#fab005', fontSize: '1.2rem' }}>
                    Revealed Cards in Color Roulette
                  </h3>
                  <p className="roulette-inspector-subtitle">
                    {publicState.rouletteActive
                      ? `Live Draw: Seeking ${publicState.rouletteTargetColor?.toUpperCase()}`
                      : `${publicState.lastRoulette?.victimName || 'Player'} drew ${cardsToInspect.length} cards searching for ${(publicState.rouletteTargetColor || publicState.lastRoulette?.targetColor || '').toUpperCase()}`}
                  </p>
                </div>
              </div>
              <button className="close-btn" onClick={() => setInspectingRoulette(false)} title="Close Inspector">✕</button>
            </div>

            <div className="roulette-inspector-tabs">
              <button
                className={`inspector-tab-btn ${inspectMode === 'peel' ? 'active' : ''}`}
                onClick={() => {
                  playClickTick();
                  setInspectMode('peel');
                }}
              >
                🃏 Peel One-by-One
              </button>
              <button
                className={`inspector-tab-btn ${inspectMode === 'all' ? 'active' : ''}`}
                onClick={() => {
                  playClickTick();
                  setInspectMode('all');
                }}
              >
                📋 View All Cards ({cardsToInspect.length})
              </button>
            </div>

            {inspectMode === 'peel' ? (
              <div className="peel-mode-body">
                <p className="peel-guide-text">
                  Click the top card or press <strong>"Remove Top Card"</strong> to reveal what was drawn underneath.
                </p>

                <div className="peel-interactive-stage">
                  <div className="peel-stack-view">
                    {cardsToInspect.slice(0, cardsToInspect.length - peeledCount).map((card, idx, arr) => {
                      const isTop = idx === arr.length - 1;
                      const globalCardNum = idx + 1;
                      return (
                        <div
                          key={card.id || idx}
                          className={`peel-card-wrapper ${isTop ? 'peel-active-top' : ''}`}
                          style={getRoulettePeelJitter(card, idx, isTop)}
                          onClick={() => {
                            if (isTop && peeledCount < cardsToInspect.length - 1) {
                              playClickTick();
                              setPeeledCount(p => p + 1);
                            }
                          }}
                          title={isTop ? "Click card to remove from stack" : undefined}
                        >
                          <Card card={card} size="normal" />
                          {isTop && (
                            <div className="peel-card-tag">
                              Card #{globalCardNum} of {cardsToInspect.length}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="peel-controls-bar">
                  <button
                    className="action-btn peel-btn"
                    onClick={() => {
                      playClickTick();
                      setPeeledCount(p => Math.max(0, p - 1));
                    }}
                    disabled={peeledCount === 0}
                  >
                    ◀ Put Card Back
                  </button>
                  <span className="peel-status-indicator">
                    Card {cardsToInspect.length - peeledCount} / {cardsToInspect.length}
                  </span>
                  <button
                    className="action-btn peel-btn primary"
                    onClick={() => {
                      playClickTick();
                      setPeeledCount(p => Math.min(cardsToInspect.length - 1, p + 1));
                    }}
                    disabled={peeledCount >= cardsToInspect.length - 1}
                  >
                    Remove Top Card ▶
                  </button>
                  <button
                    className="action-btn peel-btn secondary"
                    onClick={() => {
                      playClickTick();
                      setPeeledCount(0);
                    }}
                    disabled={peeledCount === 0}
                    style={{ marginLeft: '10px' }}
                  >
                    ↺ Reset
                  </button>
                </div>
              </div>
            ) : (
              <div className="all-cards-mode-body">
                <div className="all-cards-scroll-container">
                  {cardsToInspect.map((card, idx) => (
                    <div key={card.id || idx} className="all-cards-item">
                      <span className="all-cards-index-pill">#{idx + 1}</span>
                      <Card card={card} size="small" />
                      <span className="all-cards-label">
                        {card.type === 'number' ? `${card.color} ${card.value}` : (card.color ? `${card.color} ${card.type}` : card.type)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Tactical breakdown */}
                <div className="tactical-breakdown-panel">
                  <span className="tactical-heading">⚡ Tactical Danger Summary:</span>
                  <div className="tactical-tags-list">
                    {getTacticalHighlights(cardsToInspect).map((item, i) => (
                      <span key={i} className={`tactical-tag ${item.isDanger ? 'danger' : 'neutral'}`}>
                        {item.count}x {item.label}
                      </span>
                    ))}
                    {getTacticalHighlights(cardsToInspect).length === 0 && (
                      <span className="tactical-tag neutral">No special power cards drawn</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

