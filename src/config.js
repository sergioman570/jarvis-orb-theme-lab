/* config.js — the parameter contract for a variant.
   This is the shape that goes into the export pack and comes back on import. */
(function (global) {
  'use strict';

  var PATTERNS = ['full', 'broken', 'tickscale', 'double', 'scatter', 'dots', 'sweep'];
  var CORE_STYLES = ['solid', 'reactor', 'pulsing', 'point', 'twin', 'caged', 'sun', 'void', 'fracture'];
  var SCENES = ['grid', 'hex', 'stars', 'plain', 'rings', 'circuit', 'topo', 'hud', 'void'];
  var CHARACTERS = ['calm', 'standard', 'alive'];
  var MODES = ['normal', 'evil'];

  var STATE_KEYS = ['idle', 'listening', 'thinking', 'speaking', 'working'];

  var LIMITS = {
    'rings.count': [1, 4],
    'rings.segments': [6, 96],
    'rings.speed': [0.2, 3],
    'core.size': [0.15, 1],
    'core.brightness': [0.15, 0.85],
    'glow.radius': [0.3, 2],
    'glow.intensity': [0, 1],
    'glow.edge': [0, 1],
    'scene.density': [0, 1]
  };

  var BRIGHTNESS_CEILING = 0.85;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function houseDefault() {
    return {
      version: 1,
      name: 'House Default',
      mode: 'normal',
      rings: {
        count: 3,
        segments: 48,
        pattern: 'broken',
        speed: 1,
        direction: 1,
        perRing: [
          { speed: 1.0, direction: 1 },
          { speed: 0.72, direction: -1 },
          { speed: 1.45, direction: 1 },
          { speed: 0.55, direction: -1 }
        ]
      },
      core: { style: 'reactor', size: 0.45, brightness: 0.72 },
      glow: { radius: 1, intensity: 0.85, edge: 0.7 },
      scene: { type: 'grid', density: 0.55 },
      motion: {
        character: 'standard',
        reduced: false,
        /* per-state energy, an extension to the base shape: how much of a
           voice each state gets. 1 is the locked kit. */
        energy: { idle: 1, listening: 1, thinking: 1, speaking: 1, working: 1 }
      },
      starred: false,
      preset: true
    };
  }

  /* ── numbers ───────────────────────────────────────────────── */
  function clampNum(v, lo, hi, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function oneOf(v, list, fallback) { return list.indexOf(v) >= 0 ? v : fallback; }

  function normalizeRing(r) {
    return {
      speed: clampNum(r && r.speed, LIMITS['rings.speed'][0], LIMITS['rings.speed'][1], 1),
      direction: (r && r.direction === -1) ? -1 : 1
    };
  }

  /* Coerce anything into a valid variant. Never throws — validate() is the strict gate. */
  function normalize(raw, fallbackName) {
    var d = houseDefault();
    var src = raw && typeof raw === 'object' ? raw : {};
    var rings = src.rings && typeof src.rings === 'object' ? src.rings : {};
    var core = src.core && typeof src.core === 'object' ? src.core : {};
    var glow = src.glow && typeof src.glow === 'object' ? src.glow : {};
    var scene = src.scene && typeof src.scene === 'object' ? src.scene : {};
    var motion = src.motion && typeof src.motion === 'object' ? src.motion : {};

    var out = {
      version: 1,
      name: typeof src.name === 'string' && src.name.trim() ? src.name.trim().slice(0, 42) : (fallbackName || d.name),
      mode: oneOf(src.mode, MODES, d.mode),
      rings: {
        count: Math.round(clampNum(rings.count, 1, 4, d.rings.count)),
        segments: Math.round(clampNum(rings.segments, 6, 96, d.rings.segments)),
        pattern: oneOf(rings.pattern, PATTERNS, d.rings.pattern),
        speed: clampNum(rings.speed, 0.2, 3, d.rings.speed),
        direction: rings.direction === -1 ? -1 : 1,
        perRing: []
      },
      core: {
        style: oneOf(core.style, CORE_STYLES, d.core.style),
        size: clampNum(core.size, 0.15, 1, d.core.size),
        brightness: clampNum(core.brightness, 0.15, BRIGHTNESS_CEILING, d.core.brightness)
      },
      glow: {
        radius: clampNum(glow.radius, 0.3, 2, d.glow.radius),
        intensity: clampNum(glow.intensity, 0, 1, d.glow.intensity),
        edge: clampNum(glow.edge, 0, 1, d.glow.edge)
      },
      scene: {
        type: oneOf(scene.type, SCENES, d.scene.type),
        density: clampNum(scene.density, 0, 1, d.scene.density)
      },
      motion: {
        character: oneOf(motion.character, CHARACTERS, d.motion.character),
        reduced: motion.reduced === true,
        energy: {}
      },
      starred: src.starred === true,
      preset: src.preset === true
    };

    var energySrc = motion.energy && typeof motion.energy === 'object' ? motion.energy : {};
    STATE_KEYS.forEach(function (k) {
      out.motion.energy[k] = clampNum(energySrc[k], 0, 2, 1);
    });

    /* per-ring overrides: fill up to ring count, defaulting from the global values */
    var per = Array.isArray(rings.perRing) ? rings.perRing : [];
    for (var i = 0; i < 4; i++) {
      var base = { speed: out.rings.speed, direction: out.rings.direction };
      if (i < per.length && per[i] && typeof per[i] === 'object') {
        base.speed = clampNum(per[i].speed, 0.2, 3, base.speed);
        base.direction = per[i].direction === -1 ? -1 : 1;
      } else if (i === 0) {
        base.speed = out.rings.speed; base.direction = out.rings.direction;
      }
      out.rings.perRing.push(base);
    }
    return out;
  }

  /* ── strict validation (import gate) ───────────────────────── */
  function validate(raw) {
    var errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, errors: ['The file is not a JSON object.'] };
    }
    if (typeof raw.name !== 'string' || !raw.name.trim()) errors.push('name: missing or not text.');
    if (MODES.indexOf(raw.mode) < 0) errors.push('mode: must be "normal" or "evil".');

    [['rings', ['count', 'segments', 'pattern', 'speed', 'direction']],
     ['core', ['style', 'size', 'brightness']],
     ['glow', ['radius', 'intensity', 'edge']],
     ['scene', ['type', 'density']],
     ['motion', ['character', 'reduced']]].forEach(function (pair) {
      var key = pair[0], fields = pair[1];
      var block = raw[key];
      if (!block || typeof block !== 'object' || Array.isArray(block)) {
        errors.push(key + ': missing object.');
        return;
      }
      fields.forEach(function (f) {
        if (!(f in block)) errors.push(key + '.' + f + ': missing.');
      });
    });

    /* the value checks below only speak for fields the file actually has, so a
       missing field is reported once (as missing) and a wrong value is reported
       on its own — every problem in the file is listed in one pass */
    function has(o, k) { return o && typeof o === 'object' && k in o; }

    var r = raw.rings;
    if (has(r, 'count') && (!isInt(r.count) || r.count < 1 || r.count > 4)) errors.push('rings.count: must be a whole number 1–4.');
    if (has(r, 'segments') && (!isInt(r.segments) || r.segments < 6 || r.segments > 96)) errors.push('rings.segments: must be a whole number 6–96.');
    if (has(r, 'pattern') && PATTERNS.indexOf(r.pattern) < 0) errors.push('rings.pattern: must be one of ' + PATTERNS.join(' / ') + '.');
    if (has(r, 'speed') && (typeof r.speed !== 'number' || !isFinite(r.speed) || r.speed < 0.2 || r.speed > 3)) errors.push('rings.speed: must be 0.2–3.');
    if (has(r, 'direction') && r.direction !== 1 && r.direction !== -1) errors.push('rings.direction: must be 1 (clockwise) or -1 (counter-clockwise).');
    if (has(r, 'perRing')) {
      if (!Array.isArray(r.perRing)) errors.push('rings.perRing: must be an array.');
      else if (isInt(r.count) && r.perRing.length < r.count) errors.push('rings.perRing: needs at least ' + r.count + ' entries.');
    }

    var c = raw.core;
    if (has(c, 'style') && CORE_STYLES.indexOf(c.style) < 0) errors.push('core.style: must be one of ' + CORE_STYLES.join(' / ') + '.');
    if (has(c, 'size') && (typeof c.size !== 'number' || c.size < 0.15 || c.size > 1)) errors.push('core.size: must be 0.15–1.');
    if (has(c, 'brightness') && (typeof c.brightness !== 'number' || c.brightness < 0.15 || c.brightness > BRIGHTNESS_CEILING)) {
      errors.push('core.brightness: must be 0.15–0.85 (the hard ceiling is 85% of full white).');
    }

    var g = raw.glow;
    if (has(g, 'radius') && (typeof g.radius !== 'number' || g.radius < 0.3 || g.radius > 2)) errors.push('glow.radius: must be 0.3–2.');
    if (has(g, 'intensity') && (typeof g.intensity !== 'number' || g.intensity < 0 || g.intensity > 1)) errors.push('glow.intensity: must be 0–1.');
    if (has(g, 'edge') && (typeof g.edge !== 'number' || g.edge < 0 || g.edge > 1)) errors.push('glow.edge: must be 0–1.');

    var sc = raw.scene;
    if (has(sc, 'type') && SCENES.indexOf(sc.type) < 0) errors.push('scene.type: must be one of ' + SCENES.join(' / ') + '.');
    if (has(sc, 'density') && (typeof sc.density !== 'number' || sc.density < 0 || sc.density > 1)) errors.push('scene.density: must be 0–1.');

    var m = raw.motion;
    if (has(m, 'character') && CHARACTERS.indexOf(m.character) < 0) errors.push('motion.character: must be one of ' + CHARACTERS.join(' / ') + '.');
    if (has(m, 'reduced') && typeof m.reduced !== 'boolean') errors.push('motion.reduced: must be true or false.');
    if (has(m, 'energy')) {
      if (!m.energy || typeof m.energy !== 'object' || Array.isArray(m.energy)) {
        errors.push('motion.energy: must be an object keyed by state.');
      } else {
        STATE_KEYS.forEach(function (k) {
          if (!(k in m.energy)) { errors.push('motion.energy.' + k + ': missing.'); return; }
          var ev = m.energy[k];
          if (typeof ev !== 'number' || ev < 0 || ev > 2) errors.push('motion.energy.' + k + ': must be 0–2.');
        });
      }
    }

    return { ok: errors.length === 0, errors: errors };
  }

  /* Strip lab bookkeeping before export — a pack carries only parameters. */
  function toPackRecord(v) {
    return {
      name: v.name,
      mode: v.mode,
      rings: {
        count: v.rings.count,
        segments: v.rings.segments,
        pattern: v.rings.pattern,
        speed: v.rings.speed,
        direction: v.rings.direction,
        perRing: v.rings.perRing.slice(0, v.rings.count).map(function (r) {
          return { speed: r.speed, direction: r.direction };
        })
      },
      core: { style: v.core.style, size: v.core.size, brightness: v.core.brightness },
      glow: { radius: v.glow.radius, intensity: v.glow.intensity, edge: v.glow.edge },
      scene: { type: v.scene.type, density: v.scene.density },
      motion: {
        character: v.motion.character,
        reduced: v.motion.reduced,
        energy: STATE_KEYS.reduce(function (o, k) { o[k] = v.motion.energy[k]; return o; }, {})
      }
    };
  }

  /* ── the 14 house presets ──────────────────────────────────── */
  function preset(name, over) {
    var v = houseDefault();
    v.name = name;
    v.preset = true;
    v.starred = false;
    /* deep-merge the override */
    (function merge(dst, src) {
      Object.keys(src).forEach(function (k) {
        if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
          dst[k] = dst[k] || {};
          merge(dst[k], src[k]);
        } else { dst[k] = src[k]; }
      });
    })(v, over);
    return v;
  }

  function presets() {
    return [
      preset('House Default', {}),

      preset('EVIL Default', {
        mode: 'evil',
        rings: { count: 3, segments: 48, pattern: 'broken', speed: 1.05, direction: 1,
          perRing: [{ speed: 1.05, direction: 1 }, { speed: 0.72, direction: -1 }, { speed: 1.5, direction: 1 }, { speed: 0.55, direction: -1 }] },
        core: { style: 'reactor', size: 0.46, brightness: 0.78 },
        glow: { radius: 1.05, intensity: 0.9, edge: 0.78 },
        scene: { type: 'grid', density: 0.42 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Minimal Ring', {
        rings: { count: 1, segments: 64, pattern: 'full', speed: 0.42, direction: 1,
          perRing: [{ speed: 0.42, direction: 1 }] },
        core: { style: 'point', size: 0.24, brightness: 0.68 },
        glow: { radius: 0.72, intensity: 0.6, edge: 0.32 },
        scene: { type: 'plain', density: 0.2 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Tick Scale', {
        rings: { count: 2, segments: 92, pattern: 'tickscale', speed: 0.62, direction: 1,
          perRing: [{ speed: 0.62, direction: 1 }, { speed: -0.38, direction: -1 }] },
        core: { style: 'reactor', size: 0.34, brightness: 0.7 },
        glow: { radius: 0.86, intensity: 0.72, edge: 0.82 },
        scene: { type: 'grid', density: 0.7 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Starfield Calm', {
        rings: { count: 3, segments: 40, pattern: 'full', speed: 0.34, direction: 1,
          perRing: [{ speed: 0.34, direction: 1 }, { speed: 0.22, direction: -1 }, { speed: 0.48, direction: 1 }] },
        core: { style: 'pulsing', size: 0.36, brightness: 0.6 },
        glow: { radius: 1.35, intensity: 0.62, edge: 0.4 },
        scene: { type: 'stars', density: 0.74 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Hex Reactor', {
        rings: { count: 3, segments: 54, pattern: 'double', speed: 0.9, direction: -1,
          perRing: [{ speed: 0.9, direction: -1 }, { speed: 1.3, direction: 1 }, { speed: 0.6, direction: -1 }] },
        core: { style: 'reactor', size: 0.52, brightness: 0.76 },
        glow: { radius: 1.15, intensity: 0.88, edge: 0.74 },
        scene: { type: 'hex', density: 0.6 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Broken Arc', {
        rings: { count: 2, segments: 24, pattern: 'broken', speed: 1.7, direction: -1,
          perRing: [{ speed: 1.7, direction: -1 }, { speed: 1.1, direction: 1 }] },
        core: { style: 'solid', size: 0.42, brightness: 0.8 },
        glow: { radius: 1.05, intensity: 0.8, edge: 0.66 },
        scene: { type: 'plain', density: 0.35 },
        motion: { character: 'alive', reduced: false }
      }),

      preset('Overdrive', {
        rings: { count: 4, segments: 88, pattern: 'tickscale', speed: 2.4, direction: 1,
          perRing: [{ speed: 2.4, direction: 1 }, { speed: 1.9, direction: -1 }, { speed: 2.8, direction: 1 }, { speed: 1.4, direction: -1 }] },
        core: { style: 'pulsing', size: 0.62, brightness: 0.85 },
        glow: { radius: 1.7, intensity: 1, edge: 0.95 },
        scene: { type: 'hex', density: 0.86 },
        motion: { character: 'alive', reduced: false }
      }),

      preset('Cold Point', {
        rings: { count: 1, segments: 12, pattern: 'broken', speed: 0.3, direction: 1,
          perRing: [{ speed: 0.3, direction: 1 }] },
        core: { style: 'point', size: 0.18, brightness: 0.55 },
        glow: { radius: 0.5, intensity: 0.4, edge: 0.18 },
        scene: { type: 'plain', density: 0.08 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Deep Scan', {
        rings: { count: 4, segments: 72, pattern: 'broken', speed: 0.78, direction: 1,
          perRing: [{ speed: 0.78, direction: 1 }, { speed: 1.15, direction: -1 }, { speed: 0.5, direction: 1 }, { speed: 1.6, direction: -1 }] },
        core: { style: 'solid', size: 0.38, brightness: 0.66 },
        glow: { radius: 1.25, intensity: 0.76, edge: 0.6 },
        scene: { type: 'grid', density: 1 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Eclipse', {
        mode: 'evil',
        rings: { count: 2, segments: 36, pattern: 'broken', speed: 0.46, direction: -1,
          perRing: [{ speed: 0.46, direction: -1 }, { speed: 0.28, direction: 1 }] },
        core: { style: 'point', size: 0.26, brightness: 0.62 },
        glow: { radius: 0.9, intensity: 0.55, edge: 0.45 },
        scene: { type: 'stars', density: 0.5 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Iron Halo', {
        rings: { count: 2, segments: 60, pattern: 'double', speed: 0.68, direction: 1,
          perRing: [{ speed: 0.68, direction: 1 }, { speed: 0.68, direction: -1 }] },
        core: { style: 'reactor', size: 0.4, brightness: 0.74 },
        glow: { radius: 1.45, intensity: 0.7, edge: 0.88 },
        scene: { type: 'hex', density: 0.34 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Quiet Point', {
        mode: 'evil',
        rings: { count: 3, segments: 96, pattern: 'tickscale', speed: 0.36, direction: -1,
          perRing: [{ speed: 0.36, direction: -1 }, { speed: 0.24, direction: 1 }, { speed: 0.52, direction: -1 }] },
        core: { style: 'point', size: 0.22, brightness: 0.58 },
        glow: { radius: 0.8, intensity: 0.48, edge: 0.5 },
        scene: { type: 'plain', density: 0.22 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Signal Bloom', {
        rings: { count: 3, segments: 44, pattern: 'double', speed: 0.86, direction: 1,
          perRing: [{ speed: 0.86, direction: 1 }, { speed: 1.24, direction: -1 }, { speed: 0.62, direction: 1 }] },
        core: { style: 'pulsing', size: 0.55, brightness: 0.8 },
        glow: { radius: 1.85, intensity: 0.95, edge: 0.72 },
        scene: { type: 'stars', density: 0.95 },
        motion: { character: 'alive', reduced: false }
      }),

      /* ── second wave: one per pattern, core and scene worth showing off ── */

      preset('Gauge Deck', {
        rings: { count: 2, segments: 84, pattern: 'tickscale', speed: 0.5, direction: 1,
          perRing: [{ speed: 0.5, direction: 1 }, { speed: 0.34, direction: -1 }] },
        core: { style: 'caged', size: 0.42, brightness: 0.66 },
        glow: { radius: 1.0, intensity: 0.62, edge: 0.92 },
        scene: { type: 'hud', density: 0.72 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Scatter Field', {
        rings: { count: 3, segments: 60, pattern: 'scatter', speed: 0.92, direction: -1,
          perRing: [{ speed: 0.92, direction: -1 }, { speed: 0.7, direction: 1 }, { speed: 1.3, direction: -1 }] },
        core: { style: 'fracture', size: 0.44, brightness: 0.78 },
        glow: { radius: 1.2, intensity: 0.82, edge: 0.6 },
        scene: { type: 'circuit', density: 0.62 },
        motion: { character: 'alive', reduced: false }
      }),

      preset('Twin Sun', {
        rings: { count: 2, segments: 40, pattern: 'sweep', speed: 0.74, direction: 1,
          perRing: [{ speed: 0.74, direction: 1 }, { speed: 0.52, direction: -1 }] },
        core: { style: 'twin', size: 0.55, brightness: 0.74 },
        glow: { radius: 1.5, intensity: 0.88, edge: 0.5 },
        scene: { type: 'topo', density: 0.64 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Event Horizon', {
        mode: 'evil',
        rings: { count: 3, segments: 78, pattern: 'dots', speed: 0.4, direction: -1,
          perRing: [{ speed: 0.4, direction: -1 }, { speed: 0.26, direction: 1 }, { speed: 0.56, direction: -1 }] },
        core: { style: 'void', size: 0.62, brightness: 0.8 },
        glow: { radius: 1.0, intensity: 0.45, edge: 0.38 },
        scene: { type: 'void', density: 0.2 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Solar Flare', {
        mode: 'evil',
        rings: { count: 2, segments: 56, pattern: 'double', speed: 1.6, direction: 1,
          perRing: [{ speed: 1.6, direction: 1 }, { speed: 2.1, direction: -1 }] },
        core: { style: 'sun', size: 0.6, brightness: 0.84 },
        glow: { radius: 1.9, intensity: 1, edge: 0.78 },
        scene: { type: 'rings', density: 0.82 },
        motion: { character: 'alive', reduced: false }
      }),

      preset('Caged Heart', {
        rings: { count: 3, segments: 36, pattern: 'broken', speed: 0.66, direction: 1,
          perRing: [{ speed: 0.66, direction: 1 }, { speed: 0.44, direction: -1 }, { speed: 0.9, direction: 1 }] },
        core: { style: 'caged', size: 0.5, brightness: 0.72 },
        glow: { radius: 1.1, intensity: 0.7, edge: 0.8 },
        scene: { type: 'hex', density: 0.5 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Navigation', {
        rings: { count: 4, segments: 66, pattern: 'tickscale', speed: 0.58, direction: 1,
          perRing: [{ speed: 0.58, direction: 1 }, { speed: 0.42, direction: -1 }, { speed: 0.8, direction: 1 }, { speed: 0.3, direction: -1 }] },
        core: { style: 'reactor', size: 0.4, brightness: 0.7 },
        glow: { radius: 1.15, intensity: 0.74, edge: 0.86 },
        scene: { type: 'topo', density: 0.9 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Ghost Signal', {
        rings: { count: 1, segments: 30, pattern: 'dots', speed: 0.36, direction: -1,
          perRing: [{ speed: 0.36, direction: -1 }] },
        core: { style: 'point', size: 0.2, brightness: 0.5 },
        glow: { radius: 0.62, intensity: 0.34, edge: 0.28 },
        scene: { type: 'stars', density: 0.4 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Full Sweep', {
        rings: { count: 3, segments: 48, pattern: 'sweep', speed: 1.1, direction: 1,
          perRing: [{ speed: 1.1, direction: 1 }, { speed: 0.85, direction: -1 }, { speed: 1.5, direction: 1 }] },
        core: { style: 'solid', size: 0.36, brightness: 0.68 },
        glow: { radius: 1.05, intensity: 0.72, edge: 0.62 },
        scene: { type: 'circuit', density: 0.42 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Cold Circuit', {
        rings: { count: 2, segments: 72, pattern: 'scatter', speed: 0.44, direction: 1,
          perRing: [{ speed: 0.44, direction: 1 }, { speed: 0.62, direction: -1 }] },
        core: { style: 'caged', size: 0.34, brightness: 0.6 },
        glow: { radius: 0.78, intensity: 0.5, edge: 0.7 },
        scene: { type: 'circuit', density: 0.94 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Iron Gauge', {
        mode: 'evil',
        rings: { count: 4, segments: 92, pattern: 'tickscale', speed: 0.72, direction: -1,
          perRing: [{ speed: 0.72, direction: -1 }, { speed: 1.05, direction: 1 }, { speed: 0.48, direction: -1 }, { speed: 1.35, direction: 1 }] },
        core: { style: 'caged', size: 0.46, brightness: 0.76 },
        glow: { radius: 1.25, intensity: 0.78, edge: 0.94 },
        scene: { type: 'hud', density: 0.86 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Void Shepherd', {
        mode: 'evil',
        rings: { count: 1, segments: 96, pattern: 'full', speed: 0.28, direction: 1,
          perRing: [{ speed: 0.28, direction: 1 }] },
        core: { style: 'void', size: 0.4, brightness: 0.66 },
        glow: { radius: 1.6, intensity: 0.62, edge: 0.3 },
        scene: { type: 'void', density: 0.1 },
        motion: { character: 'calm', reduced: false }
      }),

      preset('Twin Guard', {
        rings: { count: 3, segments: 54, pattern: 'double', speed: 0.8, direction: -1,
          perRing: [{ speed: 0.8, direction: -1 }, { speed: 0.8, direction: 1 }, { speed: 0.55, direction: -1 }] },
        core: { style: 'twin', size: 0.48, brightness: 0.74 },
        glow: { radius: 1.3, intensity: 0.8, edge: 0.68 },
        scene: { type: 'rings', density: 0.55 },
        motion: { character: 'standard', reduced: false }
      }),

      preset('Solar Gate', {
        rings: { count: 2, segments: 88, pattern: 'tickscale', speed: 0.64, direction: 1,
          perRing: [{ speed: 0.64, direction: 1 }, { speed: 0.9, direction: -1 }] },
        core: { style: 'sun', size: 0.44, brightness: 0.8 },
        glow: { radius: 1.45, intensity: 0.9, edge: 0.7 },
        scene: { type: 'topo', density: 0.48 },
        motion: { character: 'alive', reduced: false }
      }),

      preset('Arc Fracture', {
        mode: 'evil',
        rings: { count: 3, segments: 28, pattern: 'broken', speed: 2.0, direction: 1,
          perRing: [{ speed: 2.0, direction: 1 }, { speed: 1.5, direction: -1 }, { speed: 2.6, direction: 1 }] },
        core: { style: 'fracture', size: 0.52, brightness: 0.82 },
        glow: { radius: 1.55, intensity: 0.96, edge: 0.72 },
        scene: { type: 'circuit', density: 0.78 },
        motion: { character: 'alive', reduced: false }
      })
    ];
  }

  var STATE_NAMES = {
    idle: 'Idle', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', working: 'Working'
  };
  var STATE_COPY = {
    idle: 'Slow breathing pulse. The reactor at rest.',
    listening: 'Outer ring brightens, a fine ripple runs through the field.',
    thinking: 'Arcs chase each other. The machine is working something out.',
    speaking: 'The core pulses with the rhythm of a voice.',
    working: 'Steady spin with a progress arc filling the outer rail.'
  };

  var PATTERN_NAMES = {
    full: 'Full', broken: 'Broken', tickscale: 'Tick scale', double: 'Double',
    scatter: 'Scatter', dots: 'Dots', sweep: 'Sweep'
  };
  var CORE_NAMES = {
    solid: 'Solid glow', reactor: 'Reactor', pulsing: 'Pulsing', point: 'Bright point',
    twin: 'Twin', caged: 'Caged', sun: 'Corona', void: 'Void', fracture: 'Fracture'
  };
  var SCENE_NAMES = {
    grid: 'Grid', hex: 'Hex', stars: 'Stars', plain: 'Plain', rings: 'Rings',
    circuit: 'Circuit', topo: 'Topo', hud: 'HUD', void: 'Void'
  };
  var CHARACTER_NAMES = { calm: 'Calm', standard: 'Standard', alive: 'Alive' };

  global.Config = {
    PATTERNS: PATTERNS, CORE_STYLES: CORE_STYLES, SCENES: SCENES,
    CHARACTERS: CHARACTERS, MODES: MODES, LIMITS: LIMITS,
    BRIGHTNESS_CEILING: BRIGHTNESS_CEILING,
    STATE_NAMES: STATE_NAMES, STATE_COPY: STATE_COPY, STATE_KEYS: STATE_KEYS,
    PATTERN_NAMES: PATTERN_NAMES, CORE_NAMES: CORE_NAMES,
    SCENE_NAMES: SCENE_NAMES, CHARACTER_NAMES: CHARACTER_NAMES,
    houseDefault: houseDefault, normalize: normalize, validate: validate,
    toPackRecord: toPackRecord, presets: presets, clone: clone
  };
})(window);
