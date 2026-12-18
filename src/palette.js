/* palette.js — the only place colour is allowed to live.
   NORMAL: cyan light on navy depth.  EVIL: black + red, zero cyan. */
(function (global) {
  'use strict';

  var NORMAL = {
    mode: 'normal',
    rgb: '0,207,255',
    accent: '#00CFFF',
    accent2: '#7FE9FF',
    hot: '#EAFBFF',
    white: '#FFFFFF',
    core: '#00CFFF',
    ring: '#00CFFF',
    scan: 'rgba(0,207,255,',
    bg: '#0A1628',
    bg2: '#081120'
  };

  var EVIL = {
    mode: 'evil',
    rgb: '255,42,26',
    accent: '#FF3B2F',
    accent2: '#FF8B72',
    hot: '#FFD9CE',
    white: '#FFF4EF',
    core: '#FF3B2F',
    ring: '#FF4B38',
    scan: 'rgba(255,42,26,',
    bg: '#050506',
    bg2: '#000000'
  };

  function get(mode) { return mode === 'evil' ? EVIL : NORMAL; }

  /* Blend helper for the core: brightness is capped at 85% of full white. */
  function coreWhite(brightness) {
    var b = Math.max(0, Math.min(0.85, Number(brightness) || 0));
    return {
      w: 0.30 + b * 0.62,          // 0.393 … 0.827  — stays under the ceiling
      hot: 0.55 + b * 0.35,        // warm halo around the white point
      b: b
    };
  }

  global.Palette = { get: get, coreWhite: coreWhite, NORMAL: NORMAL, EVIL: EVIL };
})(window);
