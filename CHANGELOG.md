# Changelog

All notable changes to **Project UNO (Show Mercy Edition)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Planned & In Progress
- **Network Stability & Latency Indicator:** Real-time ping gauge (ms) and connection quality (Green/Yellow/Red) per player; grace period on tab visibility to prevent false skips while chatting.
- **Universal Peeking System:** Allow players to inspect any opponent's hand count/values up to 3 times per match anytime, with a 10-second reveal window and card inspection interaction.
- **Locked Single-Perspective Spectator Mode:** Prevent cross-player hand spying in spectator mode; lock spectating to a single chosen player to preserve room voice chat integrity.
- **Playable Interactive Practice Match (Tutorial):** Hands-on guided gameplay scenarios demonstrating card stacking (+2, +4, +6, +10), 7-0 hand rotation, and surviving the Mercy Rule (25 cards).
- **Single-Player Mode with AI Bots:** Client-side bot opponents with strategic card play and configurable difficulty.
- **Player Profiles & Stats:** Persistent profile creation with custom avatars, nicknames, win/loss records, and theme preferences.
- **Rules Reference Modal:** In-lobby and in-game quick reference guide explaining all cards and Show Mercy special mechanics.

---

## [1.0.0] - 2026-09-16 (Stable Baseline)

### Added
- **Core UNO Show Mercy Game Engine:**
  - 168-card deck implementation including standard numbers, Action cards (Skip, Reverse, Draw 2), and Show Mercy exclusive cards (Wild Reverse Draw 4, Wild Draw 6, Wild Draw 10, Color Roulette, Discard All).
  - High-stakes Stacking rule: Stack Draw cards of equal or higher penalty value (+2 onto +2, +4 onto +2/+4, +6 onto +4, +10 onto any draw card).
  - 7 and 0 Rule: Playing a '7' allows choosing a player to swap entire hands with; playing a '0' rotates all players' hands in current play direction.
  - Mercy Rule: Automatic elimination threshold at 25 or more cards in hand, with optional Community Rescue Voting phase.
- **Realtime Multiplayer Networking:**
  - Firebase Realtime Database room synchronization (`rooms/{code}`) with 5-character room codes.
  - Host-authoritative turn processing and state broadcasting.
  - Presence tracking and heartbeat system for active room participants.
- **Audio & Visual Interface:**
  - Responsive web table built with React 19 and Vite.
  - 3D card layout, fan arrangements, discard pile jitter, and card draw animations.
  - Sound effects engine (card snaps, draw slides, turn chime alerts, UNO call alerts, penalty hits, reverse whooshes, win fanfares).
  - Agora RTC integration for in-game spatial voice communication.
