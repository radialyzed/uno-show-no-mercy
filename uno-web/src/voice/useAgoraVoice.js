import { useState, useEffect, useCallback, useRef } from 'react';
import { agoraVoice } from './agoraVoiceManager';

export function useAgoraVoice({ roomCode, playerIndex, playerId, autoJoin = false }) {
  const [voiceState, setVoiceState] = useState(() => agoraVoice.getState());
  const autoJoinAttemptedRef = useRef(false);

  useEffect(() => {
    const unsubscribe = agoraVoice.subscribe((newState) => {
      setVoiceState(newState);
    });
    return unsubscribe;
  }, []);

  const joinVoice = useCallback(async () => {
    if (!roomCode) return;
    autoJoinAttemptedRef.current = true;
    await agoraVoice.joinVoice({ roomCode, playerIndex, playerId });
  }, [roomCode, playerIndex, playerId]);

  const leaveVoice = useCallback(async () => {
    autoJoinAttemptedRef.current = true;
    try {
      sessionStorage.removeItem('uno_auto_join_voice');
      localStorage.removeItem('uno_auto_join_voice');
    } catch {}
    await agoraVoice.leaveVoice();
  }, []);

  const toggleMute = useCallback(() => {
    agoraVoice.setMuted(!voiceState.isMuted);
  }, [voiceState.isMuted]);

  const toggleDeafen = useCallback(() => {
    agoraVoice.setDeafened(!voiceState.isDeafened);
  }, [voiceState.isDeafened]);

  useEffect(() => {
    if (autoJoin && !autoJoinAttemptedRef.current && roomCode && !voiceState.inVoice && !voiceState.isConnecting) {
      autoJoinAttemptedRef.current = true;
      joinVoice();
    }
  }, [autoJoin, roomCode, joinVoice, voiceState.inVoice, voiceState.isConnecting]);

  const toggleCamera = useCallback(async () => {
    await agoraVoice.toggleCamera();
  }, []);

  const enableCamera = useCallback(async () => {
    await agoraVoice.enableCamera();
  }, []);

  const disableCamera = useCallback(async () => {
    await agoraVoice.disableCamera();
  }, []);

  const playVideo = useCallback((target, domElement) => {
    agoraVoice.playVideo(target, domElement);
  }, []);

  return {
    inVoice: voiceState.inVoice,
    isConnecting: voiceState.isConnecting,
    isMuted: voiceState.isMuted,
    isDeafened: voiceState.isDeafened,
    peersCount: voiceState.peersCount,
    speakingUsers: voiceState.speakingUsers,
    error: voiceState.error,
    isCameraOn: voiceState.isCameraOn,
    cameraError: voiceState.cameraError,
    remoteVideoUsers: voiceState.remoteVideoUsers || [],
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    enableCamera,
    disableCamera,
    playVideo,
  };
}
