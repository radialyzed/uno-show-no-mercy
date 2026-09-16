// cardPreloader.js
// Preloads high-priority card graphics into browser memory for instant 0ms rendering

const PRELOAD_LIST = [
  '/cards/card_back.webp',
  '/cards/wild_draw10.webp',
  '/cards/wild_draw6.webp',
  '/cards/wild_reverse_draw4.webp',
  '/cards/color_roulette.webp',
  '/cards/red_0.webp', '/cards/red_1.webp', '/cards/red_2.webp', '/cards/red_3.webp', '/cards/red_4.webp',
  '/cards/red_5.webp', '/cards/red_6.webp', '/cards/red_7.webp', '/cards/red_8.webp', '/cards/red_9.webp',
  '/cards/red_draw2.webp', '/cards/red_draw4.webp', '/cards/red_skip.webp', '/cards/red_reverse.webp', '/cards/red_discardAll.webp', '/cards/red_skipEveryone.webp',
  '/cards/blue_0.webp', '/cards/blue_1.webp', '/cards/blue_2.webp', '/cards/blue_3.webp', '/cards/blue_4.webp',
  '/cards/blue_5.webp', '/cards/blue_6.webp', '/cards/blue_7.webp', '/cards/blue_8.webp', '/cards/blue_9.webp',
  '/cards/blue_draw2.webp', '/cards/blue_draw4.webp', '/cards/blue_skip.webp', '/cards/blue_reverse.webp', '/cards/blue_discardAll.webp', '/cards/blue_skipEveryone.webp',
  '/cards/green_0.webp', '/cards/green_1.webp', '/cards/green_2.webp', '/cards/green_3.webp', '/cards/green_4.webp',
  '/cards/green_5.webp', '/cards/green_6.webp', '/cards/green_7.webp', '/cards/green_8.webp', '/cards/green_9.webp',
  '/cards/green_draw2.webp', '/cards/green_draw4.webp', '/cards/green_skip.webp', '/cards/green_reverse.webp', '/cards/green_discardAll.webp', '/cards/green_skipEveryone.webp',
  '/cards/yellow_0.webp', '/cards/yellow_1.webp', '/cards/yellow_2.webp', '/cards/yellow_3.webp', '/cards/yellow_4.webp',
  '/cards/yellow_5.webp', '/cards/yellow_6.webp', '/cards/yellow_7.webp', '/cards/yellow_8.webp', '/cards/yellow_9.webp',
  '/cards/yellow_draw2.webp', '/cards/yellow_draw4.webp', '/cards/yellow_skip.webp', '/cards/yellow_reverse.webp', '/cards/yellow_discardAll.webp', '/cards/yellow_skipEveryone.webp',
];

let preloaded = false;

export function preloadCardAssets() {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;

  // Stagger preloading with requestIdleCallback or setTimeout so it never blocks UI interactions
  const runner = window.requestIdleCallback || ((cb) => setTimeout(cb, 100));

  runner(() => {
    PRELOAD_LIST.forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  });
}
