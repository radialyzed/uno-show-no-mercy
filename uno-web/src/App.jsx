import { useState, Component } from 'react';
import Lobby from './Lobby.jsx';
import GameTable from './GameTable.jsx';
import './index.css';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[Uno] Render error caught by ErrorBoundary:', error, errorInfo);
  }

  handleReset = () => {
    try {
      localStorage.removeItem('uno_active_session');
      sessionStorage.removeItem('uno_active_session');
    } catch {}
    this.setState({ hasError: false, error: null });
    window.location.href = window.location.origin + window.location.pathname;
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="lobby-screen" style={{ justifyContent: 'center', padding: '20px' }}>
          <div className="lobby-card" style={{ maxWidth: '420px', textAlign: 'center', padding: '24px' }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '10px' }}>⚠️</div>
            <h2 style={{ margin: '0 0 10px 0', fontSize: '1.2rem', color: '#ff6b6b' }}>
              Game Interface Error
            </h2>
            <p style={{ fontSize: '0.86rem', color: 'rgba(255, 255, 255, 0.75)', lineHeight: 1.5, marginBottom: '16px' }}>
              An error occurred while loading or displaying the match.
            </p>
            {this.state.error?.message && (
              <pre style={{
                background: 'rgba(0, 0, 0, 0.45)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '8px',
                padding: '10px 12px',
                fontSize: '0.78rem',
                color: '#ffc9c9',
                textAlign: 'left',
                overflowX: 'auto',
                marginBottom: '18px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}>
                {this.state.error.message}
              </pre>
            )}
            <button className="btn btn-primary" onClick={this.handleReset} style={{ width: '100%', padding: '12px' }}>
              🔄 Reset & Return to Lobby
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [session, setSession] = useState(null);
  // When host calls "Return to Lobby" from the game-over screen, we pass back
  // an initialWaitingRoom object so Lobby skips the create/join UI and lands
  // directly in the waiting-room view with the same room code.
  const [initialWaitingRoom, setInitialWaitingRoom] = useState(null);

  function handleReturnToLobby({ roomCode, myPlayerId, isHost, isSpectator = false, spectatorName = null, playerName = null }) {
    // Clear the active session so the saved-session banner won't show
    try {
      localStorage.removeItem('uno_active_session');
      sessionStorage.removeItem('uno_active_session');
    } catch {}
    setSession(null);
    setInitialWaitingRoom({ roomCode, myPlayerId, isHost, isSpectator, spectatorName, playerName });
  }

  return (
    <ErrorBoundary>
      {!session ? (
        <Lobby
          onEnterGame={(s) => { setInitialWaitingRoom(null); setSession(s); }}
          initialWaitingRoom={initialWaitingRoom}
          onClearInitialWaitingRoom={() => setInitialWaitingRoom(null)}
        />
      ) : (
        <GameTable session={session} onReturnToLobby={handleReturnToLobby} />
      )}
    </ErrorBoundary>
  );
}
