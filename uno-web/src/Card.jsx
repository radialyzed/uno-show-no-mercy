import React, { useState } from 'react';

const LABELS = {
  skip: '⊘',
  skipEveryone: '⊘⊘',
  reverse: '⇄',
  discardAll: '⇊',
  draw2: '+2',
  draw4: '+4',
  wildReverseDraw4: '+4',
  wildDraw6: '+6',
  wildDraw10: '+10',
  colorRoulette: '❖',
};

const SUBLABELS = {
  skip: 'Skip',
  skipEveryone: 'Skip All',
  reverse: 'Reverse',
  discardAll: 'Discard All',
  draw2: 'Draw 2',
  draw4: 'Draw 4',
  wildReverseDraw4: 'Rev Draw 4',
  wildDraw6: 'Draw 6',
  wildDraw10: 'Draw 10',
  colorRoulette: 'Roulette',
};

export function getCardImageUrl(card, faceDown = false) {
  if (faceDown || !card) {
    return '/cards/card_back.webp';
  }
  if (!card.color) {
    const wildMap = {
      wildDraw6: 'wild_draw6',
      wildDraw10: 'wild_draw10',
      wildReverseDraw4: 'wild_reverse_draw4',
      colorRoulette: 'color_roulette',
    };
    const key = wildMap[card.type] || 'wild_draw10';
    return `/cards/${key}.webp`;
  }
  const typeKey = card.type === 'number' ? String(card.value) : card.type;
  return `/cards/${card.color}_${typeKey}.webp`;
}

// Fast In-Memory Image Cache Tracker
const imageLoadedCache = new Set();

export function preloadCardImage(url) {
  if (typeof window === 'undefined' || !url || imageLoadedCache.has(url)) return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => imageLoadedCache.add(url);
  img.src = url;
}

export default function Card({ card, faceDown = false, size = 'normal', style = {} }) {
  const [imgError, setImgError] = useState(false);
  const imgUrl = getCardImageUrl(card, faceDown);
  const [loaded, setLoaded] = useState(() => imageLoadedCache.has(imgUrl));

  const isWild = !card?.color;
  const colorClass = card?.color ? `uno-color-${card.color}` : 'uno-color-black';
  const label = card?.type === 'number' ? card.value : (LABELS[card?.type] || card?.type || '');
  const sublabel = card?.type === 'number' ? null : SUBLABELS[card?.type];
  const isStack = card && ['draw2', 'draw4', 'wildReverseDraw4', 'wildDraw6', 'wildDraw10'].includes(card.type);
  const title = faceDown ? 'UNO Card' : (sublabel ? `${card.color ? card.color + ' ' : ''}${sublabel}` : `${card?.color || ''} ${label}`.trim());

  return (
    <div
      className={`uno-card ${colorClass} ${size === 'small' ? 'uno-card-sm' : ''} ${isStack ? 'uno-card-stack' : ''}`}
      style={{
        ...style,
        position: 'relative',
        contain: 'layout paint', // CSS optimization for fast rendering
      }}
      title={title}
    >
      {/* Instant CSS card placeholder rendered immediately while image decodes */}
      {!loaded && !faceDown && (
        <>
          <div className="uno-pip uno-pip-tl">
            <span className="uno-pip-text">{label}</span>
          </div>
          <div className={`uno-center-oval ${isWild ? 'uno-wild-center' : ''}`}>
            <div className="uno-center-content">
              <span className={`uno-main-label ${String(label).length > 2 ? 'uno-main-condensed' : ''}`}>
                {label}
              </span>
              {sublabel && size !== 'small' && (
                <span className="uno-sub-label">{sublabel}</span>
              )}
            </div>
          </div>
          <div className="uno-pip uno-pip-br">
            <span className="uno-pip-text">{label}</span>
          </div>
        </>
      )}

      {!loaded && faceDown && (
        <div className="uno-card-back-oval">
          <span className="uno-card-back-text">UNO</span>
        </div>
      )}

      {/* Card Image */}
      {!imgError && (
        <img
          src={imgUrl}
          alt={title}
          className="uno-card-img"
          loading="eager"
          decoding="async"
          draggable={false}
          style={{
            opacity: loaded ? 1 : 0,
            transition: 'opacity 0.12s ease-in',
          }}
          onLoad={() => {
            imageLoadedCache.add(imgUrl);
            setLoaded(true);
          }}
          onError={(e) => {
            if (imgUrl.endsWith('.webp')) {
              e.currentTarget.src = imgUrl.replace('.webp', '.png');
            } else {
              setImgError(true);
            }
          }}
        />
      )}
    </div>
  );
}
