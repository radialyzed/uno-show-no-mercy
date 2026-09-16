import { AGORA_APP_ID, AGORA_APP_CERTIFICATE, generateRtcToken } from './agoraToken';

class AgoraVoiceManager {
  constructor() {
    this.client = null;
    this.localAudioTrack = null;
    this.inVoice = false;
    this.isConnecting = false;
    this.isMuted = false;
    this.isDeafened = false;
    this.currentRoom = null;
    this.myUid = null;
    this.myPlayerId = null;
    this.remoteUsers = new Map();
    this.speakingUsers = new Set();
    this.listeners = new Set();
    this.error = null;
    this.localVideoTrack = null;
    this.isCameraOn = false;
    this.cameraError = null;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  notify() {
    const state = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (err) {
        console.error('Voice listener error:', err);
      }
    }
  }

  getState() {
    return {
      inVoice: this.inVoice,
      isConnecting: this.isConnecting,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
      peersCount: this.remoteUsers.size + (this.inVoice ? 1 : 0),
      speakingUsers: Array.from(this.speakingUsers),
      error: this.error,
      myPlayerId: this.myPlayerId,
      isCameraOn: this.isCameraOn,
      cameraError: this.cameraError,
      remoteVideoUsers: Array.from(this.remoteUsers.entries())
        .filter(([_, u]) => Boolean(u.hasVideo && u.videoTrack))
        .map(([uid, u]) => ({
          uid,
          playerId: uid >= 1000 ? `p${Math.floor(uid / 1000) - 1}` : String(uid),
        })),
    };
  }

  async joinVoice({ roomCode, playerIndex, playerId }) {
    if (this.inVoice || this.isConnecting) return;

    this.isConnecting = true;
    this.error = null;
    this.currentRoom = roomCode.toUpperCase();
    this.myPlayerId = playerId;
    // Map playerIndex (0..9) to unique base UID (1000, 2000, ...) with random session salt so two tabs never collide with identical UID
    const baseUid = typeof playerIndex === 'number' && playerIndex >= 0 ? (playerIndex + 1) * 1000 : (Math.floor(Math.random() * 80) + 10) * 1000;
    const uid = baseUid + Math.floor(Math.random() * 900) + 1;
    this.myUid = uid;
    this.notify();

    try {
      // Dynamic import to keep initial bundle ultra-fast
      const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
      AgoraRTC.setLogLevel(1); // Warnings and errors only

      // Register autoplay failure handler to resume remote tracks upon click or touch
      AgoraRTC.onAudioAutoplayFailed = () => {
        console.warn('Agora audio autoplay restricted by browser; will resume on first interaction.');
        const resumeAudio = () => {
          for (const u of this.remoteUsers.values()) {
            try { u.audioTrack?.play(); } catch (e) {}
          }
          window.removeEventListener('click', resumeAudio);
          window.removeEventListener('touchstart', resumeAudio);
        };
        window.addEventListener('click', resumeAudio, { once: true });
        window.addEventListener('touchstart', resumeAudio, { once: true });
      };

      this.client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });

      // Generate verified AccessToken2 for channel
      const token = generateRtcToken(
        AGORA_APP_ID,
        AGORA_APP_CERTIFICATE,
        this.currentRoom,
        uid,
        86400 // 24 hours validity
      );

      // Setup event handlers
      this.client.on('user-published', async (user, mediaType) => {
        try {
          await this.client.subscribe(user, mediaType);
          this.remoteUsers.set(user.uid, user);
          if (mediaType === 'audio') {
            if (this.isDeafened) {
              user.audioTrack?.setVolume(0);
            } else {
              user.audioTrack?.setVolume(100);
            }
            try {
              user.audioTrack?.play();
            } catch (playErr) {
              console.warn('Remote audio playback deferred:', playErr);
            }
          }
          this.notify();
        } catch (err) {
          console.error('Failed to subscribe to remote media:', err);
        }
      });

      this.client.on('user-unpublished', (user, mediaType) => {
        if (mediaType === 'audio') {
          this._removeSpeaker(user.uid);
        }
        if (!user.hasAudio && !user.hasVideo) {
          this.remoteUsers.delete(user.uid);
        } else {
          this.remoteUsers.set(user.uid, user);
        }
        this.notify();
      });

      this.client.on('user-left', (user) => {
        this.remoteUsers.delete(user.uid);
        this._removeSpeaker(user.uid);
        this.notify();
      });

      // Volume indicator for real-time speech detection
      this.client.enableAudioVolumeIndicator();
      this.client.on('volume-indicator', (volumes) => {
        let changed = false;
        const currentSpeakers = new Set();

        for (const v of volumes) {
          if (v.level > 5) {
            let mappedId = null;
            if (v.uid === 0 || v.uid === this.myUid) {
              mappedId = this.myPlayerId;
            } else if (v.uid >= 1000) {
              const seatIdx = Math.floor(v.uid / 1000) - 1;
              mappedId = `p${seatIdx}`;
            } else if (v.uid <= 10) {
              mappedId = `p${v.uid - 1}`;
            } else {
              mappedId = String(v.uid);
            }
            if (mappedId) currentSpeakers.add(mappedId);
          }
        }

        if (currentSpeakers.size !== this.speakingUsers.size) {
          changed = true;
        } else {
          for (const id of currentSpeakers) {
            if (!this.speakingUsers.has(id)) {
              changed = true;
              break;
            }
          }
        }

        if (changed) {
          this.speakingUsers = currentSpeakers;
          this.notify();
        }
      });

      // Join the channel
      await this.client.join(AGORA_APP_ID, this.currentRoom, token, uid);

      // Create local microphone track
      this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        encoderConfig: 'speech_standard',
        AEC: true, // Acoustic Echo Cancellation
        ANS: true, // Noise Suppression
        AGC: true, // Auto Gain Control
      });

      // Respect initial mute state
      if (this.isMuted) {
        await this.localAudioTrack.setEnabled(false);
      }

      // Publish local audio
      await this.client.publish([this.localAudioTrack]);

      this.inVoice = true;
      this.isConnecting = false;
      this.notify();
    } catch (err) {
      console.error('Agora joinVoice error:', err);
      this.error = err.message || 'Failed to connect to voice';
      this.inVoice = false;
      this.isConnecting = false;
      await this.leaveVoice();
      this.notify();
    }
  }

  _removeSpeaker(uid) {
    let mappedId = null;
    if (uid >= 1000) {
      const seatIdx = Math.floor(uid / 1000) - 1;
      mappedId = `p${seatIdx}`;
    } else if (uid <= 10) {
      mappedId = `p${uid - 1}`;
    } else {
      mappedId = String(uid);
    }
    if (mappedId && this.speakingUsers.has(mappedId)) {
      this.speakingUsers.delete(mappedId);
    }
  }

  async setMuted(muted) {
    this.isMuted = muted;
    if (this.localAudioTrack) {
      try {
        await this.localAudioTrack.setEnabled(!muted);
      } catch (err) {
        console.error('Failed to set mic enabled:', err);
      }
    }
    this.notify();
  }

  setDeafened(deafened) {
    this.isDeafened = deafened;
    for (const user of this.remoteUsers.values()) {
      if (user.audioTrack) {
        user.audioTrack.setVolume(deafened ? 0 : 100);
      }
    }
    this.notify();
  }

  async toggleCamera() {
    if (this.isCameraOn) {
      await this.disableCamera();
    } else {
      await this.enableCamera();
    }
  }

  async enableCamera() {
    if (this.isCameraOn) return;
    try {
      const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
      this.localVideoTrack = await AgoraRTC.createCameraVideoTrack({
        encoderConfig: '360p_7',
      });
      if (this.client && this.inVoice) {
        await this.client.publish([this.localVideoTrack]);
      }
      this.isCameraOn = true;
      this.cameraError = null;
      this.notify();
    } catch (err) {
      console.warn('Agora enableCamera error:', err);
      this.cameraError = err.message || 'Camera access unavailable or declined.';
      this.isCameraOn = false;
      this.notify();
    }
  }

  async disableCamera() {
    if (this.localVideoTrack) {
      try {
        if (this.client && this.inVoice) {
          await this.client.unpublish([this.localVideoTrack]);
        }
        this.localVideoTrack.stop();
        this.localVideoTrack.close();
      } catch (e) {}
      this.localVideoTrack = null;
    }
    this.isCameraOn = false;
    this.cameraError = null;
    this.notify();
  }

  playVideo(target, domElement) {
    if (!domElement) return;
    if (target === 'local' || target === this.myUid || target === this.myPlayerId) {
      if (this.localVideoTrack) {
        try { this.localVideoTrack.play(domElement); } catch (e) {}
      }
    } else {
      const user = Array.from(this.remoteUsers.values()).find(u => {
        if (u.uid === target) return true;
        const mappedId = u.uid >= 1000 ? `p${Math.floor(u.uid / 1000) - 1}` : String(u.uid);
        return mappedId === target;
      });
      if (user && user.videoTrack) {
        try { user.videoTrack.play(domElement); } catch (e) {}
      }
    }
  }

  async leaveVoice() {
    this.inVoice = false;
    this.isConnecting = false;
    this.speakingUsers.clear();
    this.remoteUsers.clear();

    if (this.localVideoTrack) {
      try {
        this.localVideoTrack.stop();
        this.localVideoTrack.close();
      } catch (e) {}
      this.localVideoTrack = null;
    }
    this.isCameraOn = false;
    this.cameraError = null;

    if (this.localAudioTrack) {
      try {
        this.localAudioTrack.stop();
        this.localAudioTrack.close();
      } catch (e) {}
      this.localAudioTrack = null;
    }

    if (this.client) {
      try {
        await this.client.leave();
      } catch (e) {}
      this.client = null;
    }

    this.notify();
  }
}

export const agoraVoice = new AgoraVoiceManager();
