/* orb.js — the renderer. Concentric segmented rings, a reactor core, glow discipline.
   One shared requestAnimationFrame loop drives every orb on screen (stage, phone,
   library miniatures, compare pair) so adding canvases never adds loops. */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var dprCap = 2;

  /* Motion character scales the energy of every animation. */
  var ENERGY = {
    calm: { amp: 0.55, spin: 0.55, pulse: 0.7, ripple: 0.5, breathe: 0.6 },
    standard: { amp: 1, spin: 1, pulse: 1, ripple: 1, breathe: 1 },
    alive: { amp: 1.7, spin: 1.5, pulse: 1.5, ripple: 1.9, breathe: 1.6 }
  };
  /* Reduced motion keeps every state legible as a near-still pose. */
  var REDUCED = { amp: 0.08, spin: 0.06, pulse: 0.14, ripple: 0.1, breathe: 0.1 };

  /* ═══════════════ shared clock ═══════════════ */
  var Clock = (function () {
    var subs = [];
    var running = false;
    var last = 0;

    function tick(now) {
      var t = now / 1000;
      var dt = last ? Math.min(0.05, t - last) : 0.016;
      last = t;
      for (var i = 0; i < subs.length; i++) subs[i](t, dt);
      if (subs.length) requestAnimationFrame(tick); else running = false;
    }
    return {
      add: function (fn) {
        if (subs.indexOf(fn) < 0) subs.push(fn);
        if (!running) { running = true; last = 0; requestAnimationFrame(tick); }
      },
      remove: function (fn) {
        var i = subs.indexOf(fn);
        if (i >= 0) subs.splice(i, 1);
      }
    };
  })();

  /* ═══════════════ the orb ═══════════════ */
  function Orb(canvas, opts) {
    if (!canvas) throw new Error('Orb needs a canvas');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.opts = opts || {};
    this.scale = this.opts.scale || 1;           // 1 = full stage, 0.5 = card, 0.32 = mini
    this.simple = !!this.opts.simple;            // miniatures skip the expensive layers
    this.config = null;
    this.state = 'idle';
    this.mode = 'normal';
    this.time = 0;
    this.phase = 0;
    this.spins = [0, 0, 0, 0];
    this.lastFrame = 0;
    this.w = 0; this.h = 0; this.dpr = 1;
    this.running = false;

    var self = this;
    this._frame = function (t, dt) { self.render(t, dt); };
    this._ro = new ResizeObserver(function () { self.resize(); });
    this._ro.observe(canvas.parentNode || canvas);
    this.resize();
  }

  Orb.prototype.start = function () {
    if (this.running) return;
    this.running = true;
    Clock.add(this._frame);
  };

  Orb.prototype.stop = function () {
    if (!this.running) return;
    this.running = false;
    Clock.remove(this._frame);
  };

  Orb.prototype.destroy = function () {
    this.stop();
    if (this._ro) this._ro.disconnect();
  };

  Orb.prototype.setConfig = function (cfg) {
    this.config = cfg;
    this.mode = cfg && cfg.mode ? cfg.mode : 'normal';
    if (cfg && cfg.rings && typeof cfg.rings.direction === 'number') {
      for (var i = 0; i < 4; i++) {
        if (cfg.rings.perRing && cfg.rings.perRing[i]) {
          /* align spin direction instantly so a direction flip reads as instant */
          var pr = cfg.rings.perRing[i];
          var sign = pr.direction >= 0 ? 1 : -1;
          if (this._dirs && this._dirs[i] !== sign) this.spins[i] = 0;
          if (!this._dirs) this._dirs = [0, 0, 0, 0];
          this._dirs[i] = sign;
        }
      }
    }
    this.draw();
  };

  Orb.prototype.setState = function (state) {
    if (state === this.state) return;
    this.state = state;
  };

  Orb.prototype.resize = function () {
    var parent = this.canvas.parentNode;
    if (!parent) return;
    var w = parent.clientWidth, h = parent.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(global.devicePixelRatio || 1, dprCap);
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  };

  /* the step function — also usable head-less for PNG stills */
  Orb.prototype.render = function (t, dt) {
    this.time = t;
    this.advance(t, dt);
    this.draw();
  };

  Orb.prototype.advance = function (t, dt) {
    var c = this.config;
    if (!c) return;
    var e = ENERGY[c.motion.character] || ENERGY.standard;
    if (c.motion.reduced) e = REDUCED;
    var spinScale = e.spin;

    for (var i = 0; i < 4; i++) {
      var pr = c.rings.perRing[i] || c.rings.perRing[0];
      this.spins[i] += dt * pr.speed * spinScale * pr.direction * 0.42;
    }
  };

  Orb.prototype.draw = function () {
    var ctx = this.ctx, w = this.w, h = this.h, c = this.config;
    if (!ctx || !w || !h) return;
    ctx.clearRect(0, 0, w, h);
    if (!c) return;

    var pal = Palette.get(c.mode);
    var e = ENERGY[c.motion.character] || ENERGY.standard;
    if (c.motion.reduced) e = REDUCED;
    var st = this.state;
    var t = this.time;

    var cx = w * 0.5, cy = h * 0.5;
    /* the orb reserves a bottom band on the stage for the state bar */
    var padTop = this.opts.topPad || 0, padBottom = this.opts.bottomPad || 0;
    var avail = Math.min(w, h - padTop - padBottom);
    var R = avail * 0.5 * (this.simple ? 0.9 : 0.86);
    var ink = pal.rgb;

    /* ── state-driven envelopes ─────────────────────────────── */
    var breathe = Math.sin(t * 0.62 * (0.7 + e.breathe * 0.5));
    var pulse = Math.sin(t * 2.1 * e.pulse);
    var liveAmp = 0.045 * e.breathe;

    if (st === 'idle') {
      R *= 1 + breathe * liveAmp;
    } else if (st === 'speaking') {
      R *= 1 + pulse * 0.035 * e.pulse;
    } else if (st === 'listening') {
      R *= 1 + breathe * liveAmp * 0.6;
    } else if (st === 'thinking') {
      R *= 1 + Math.sin(t * 1.1) * 0.012 * e.breathe;
    } else if (st === 'working') {
      R *= 1 + breathe * 0.012 * e.breathe;
    }

    var coreSize = c.core.size * R * 0.42;
    var glowR = R * (1.55 + c.glow.radius * 0.85);
    var gi = c.glow.intensity;

    ctx.save();
    ctx.translate(cx, cy);

    /* ── outer bloom (glow discipline: it has a source — the core) ── */
    if (gi > 0.01 && !this.simple) {
      var bloom = ctx.createRadialGradient(0, 0, coreSize * 0.5, 0, 0, glowR);
      bloom.addColorStop(0, 'rgba(' + ink + ',' + (0.34 * gi) + ')');
      bloom.addColorStop(0.28, 'rgba(' + ink + ',' + (0.13 * gi) + ')');
      bloom.addColorStop(0.62, 'rgba(' + ink + ',' + (0.035 * gi) + ')');
      bloom.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = bloom;
      ctx.beginPath(); ctx.arc(0, 0, glowR, 0, TAU); ctx.fill();
    } else if (gi > 0.01) {
      var b2 = ctx.createRadialGradient(0, 0, coreSize * 0.4, 0, 0, glowR * 0.85);
      b2.addColorStop(0, 'rgba(' + ink + ',' + (0.3 * gi) + ')');
      b2.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = b2;
      ctx.beginPath(); ctx.arc(0, 0, glowR * 0.85, 0, TAU); ctx.fill();
    }

    /* ── the rings ──────────────────────────────────────────── */
    var count = Math.max(1, Math.min(4, c.rings.count));
    var segs = c.rings.segments;
    var pattern = c.rings.pattern;

    /* listening brightens the outermost rail */
    var outerBoost = st === 'listening' ? 1 : 0;

    for (var i = count - 1; i >= 0; i--) {
      var depth = i / Math.max(1, count - 1 || 1);
      var rr = R * (1 - depth * (count > 1 ? 0.42 : 0)) * (count > 1 ? 1 : 0.98);
      if (count === 1) rr = R * 0.92;
      var rot = this.spins[i];
      var isOuter = i === 0;

      ctx.save();
      ctx.rotate(rot);

      var baseA = 0.30 + c.glow.edge * 0.55;
      var alpha = baseA * (1 - depth * 0.42);
      if (isOuter) alpha *= 1 + outerBoost * 0.45;
      alpha = Math.min(1, alpha);
      var lw = Math.max(0.75, (isOuter ? 2.1 : 1.45) * Math.max(0.6, this.scale * 1.15));

      /* thinking: a chasing bright segment sweeps each ring */
      var chase = st === 'thinking' ? (0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * 1.6 * e.pulse - i * 1.1)), 3)) : 1;

      ctx.strokeStyle = 'rgba(' + ink + ',' + (alpha * chase) + ')';
      ctx.lineWidth = lw;
      ctx.lineCap = 'butt';

      drawRingPattern(ctx, rr, segs, pattern, alpha, isOuter, e, t, i, st, ink, this.simple);

      /* inner lit haze on each ring — the "lit edge" */
      if (c.glow.edge > 0.05 && !this.simple && isOuter) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var ha = 0.08 * c.glow.edge;
        ctx.strokeStyle = 'rgba(' + ink + ',' + ha + ')';
        ctx.lineWidth = lw * 5;
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    /* ── listening: a fine ripple travelling outward ──────── */
    if (st === 'listening' && !this.simple) {
      for (var k = 0; k < 3; k++) {
        var ph = ((t * 0.42 * e.ripple + k / 3) % 1);
        var rippleR = R * (0.55 + ph * 0.85);
        var ra = (1 - ph) * 0.5 * c.glow.edge;
        if (ra <= 0.005) continue;
        ctx.strokeStyle = 'rgba(' + ink + ',' + ra + ')';
        ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(0, 0, rippleR, 0, TAU); ctx.stroke();
      }
    }

    /* ── working: progress arc on the outer rail ──────────── */
    if (st === 'working') {
      var prog = (t * 0.16 * e.spin) % 1;
      ctx.save();
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.5 + c.glow.edge * 0.4) + ')';
      ctx.lineWidth = Math.max(1.4, 2.6 * Math.max(0.7, this.scale));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.075, -Math.PI / 2, -Math.PI / 2 + TAU * (0.06 + prog * 0.94));
      ctx.stroke();
      /* the rail it rides on */
      ctx.strokeStyle = 'rgba(' + ink + ',0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.075, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    /* ── thinking: an orbiting node ───────────────────────── */
    if (st === 'thinking') {
      var oa = t * 1.1 * e.spin;
      var ox = Math.cos(oa) * R * 1.075, oy = Math.sin(oa) * R * 1.075;
      var halo = ctx.createRadialGradient(ox, oy, 0, ox, oy, 9 * Math.max(0.6, this.scale));
      halo.addColorStop(0, 'rgba(' + pal.hotRgb + ',0.95)');
      halo.addColorStop(0.4, 'rgba(' + ink + ',0.55)');
      halo.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(ox, oy, 9 * Math.max(0.6, this.scale), 0, TAU); ctx.fill();
    }

    /* ── core ──────────────────────────────────────────────── */
    var coreWhite = Palette.coreWhite(c.core.brightness);
    var pulseAmt = 1;
    if (st === 'idle') pulseAmt = 1 + breathe * 0.1 * e.breathe;
    else if (st === 'speaking') pulseAmt = 1 + pulse * 0.26 * e.pulse;
    else if (st === 'listening') pulseAmt = 1 + Math.sin(t * 2.6) * 0.07 * e.ripple;
    else if (st === 'thinking') pulseAmt = 1 + Math.sin(t * 1.4) * 0.05;
    else if (st === 'working') pulseAmt = 1 + Math.sin(t * 3.1) * 0.04;

    var cr = coreSize * pulseAmt;

    /* core halo — always present, tinted by the accent */
    var cg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr * (3.6 + c.glow.radius));
    cg.addColorStop(0, 'rgba(' + ink + ',' + (0.55 * Math.min(1, gi + 0.25)) + ')');
    cg.addColorStop(0.3, 'rgba(' + ink + ',' + (0.2 * gi) + ')');
    cg.addColorStop(1, 'rgba(' + ink + ',0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(0, 0, cr * (3.6 + c.glow.radius), 0, TAU); ctx.fill();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawCore(ctx, c.core.style, cr, coreWhite, pal, t, e, cr);
    ctx.restore();

    ctx.restore();
  };

  /* ── ring patterns ─────────────────────────────────────────── */
  function drawRingPattern(ctx, r, segs, pattern, alpha, isOuter, e, t, ringIndex, st, ink, simple) {
    var TAU2 = Math.PI * 2;
    var i, a0, a1, gap;

    if (pattern === 'full') {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU2); ctx.stroke();
      return;
    }

    if (pattern === 'broken') {
      /* long arcs with clean gaps; gap ratio encodes "broken" */
      var blocks = Math.max(3, Math.round(segs / 6));
      var blockSpan = TAU2 / blocks;
      gap = blockSpan * 0.26;
      for (i = 0; i < blocks; i++) {
        a0 = i * blockSpan;
        a1 = a0 + blockSpan - gap;
        ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke();
      }
      return;
    }

    if (pattern === 'tickscale') {
      /* fine gauge marks — ticks of alternating length */
      var step = TAU2 / segs;
      ctx.beginPath();
      for (i = 0; i < segs; i++) {
        var ang = i * step;
        var major = (i % 5 === 0);
        var len = major ? 0.085 : 0.042;
        var x0 = Math.cos(ang) * r, y0 = Math.sin(ang) * r;
        var x1 = Math.cos(ang) * r * (1 + len), y1 = Math.sin(ang) * r * (1 + len);
        ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
        if (!major) continue;
        /* major ticks get an inner counter-tick */
        var ix0 = Math.cos(ang) * r * 0.965, iy0 = Math.sin(ang) * r * 0.965;
        ctx.moveTo(ix0, iy0); ctx.lineTo(x0, y0);
      }
      ctx.stroke();
      /* a thin continuous rail ties the ticks together */
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU2); ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }

    if (pattern === 'double') {
      var off = Math.max(2.5, r * 0.035);
      ctx.beginPath(); ctx.arc(0, 0, r - off * 0.5, 0, TAU2); ctx.stroke();
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.arc(0, 0, r + off * 0.5, 0, TAU2); ctx.stroke();
      ctx.globalAlpha = 1;
      /* segment marks disrupting the pair */
      var segStep = TAU2 / segs;
      ctx.beginPath();
      for (i = 0; i < segs; i += 2) {
        var an = i * segStep;
        ctx.moveTo(Math.cos(an) * (r - off * 0.9), Math.sin(an) * (r - off * 0.9));
        ctx.lineTo(Math.cos(an) * (r + off * 0.9), Math.sin(an) * (r + off * 0.9));
      }
      ctx.stroke();
      return;
    }
  }

  /* ── core styles ───────────────────────────────────────────── */
  function drawCore(ctx, style, cr, cw, pal, t, e, baseR) {
    if (cr <= 0.4) cr = 0.4;
    var whiteA = cw.w;            // ≤ 0.827 by construction
    var hotA = cw.hot;

    if (style === 'point') {
      var pr = Math.max(1.6, cr * 0.42);
      ctx.fillStyle = 'rgba(255,255,255,' + whiteA + ')';
      ctx.beginPath(); ctx.arc(0, 0, pr, 0, Math.PI * 2); ctx.fill();
      var pg = ctx.createRadialGradient(0, 0, 0, 0, 0, pr * 7);
      pg.addColorStop(0, 'rgba(' + pal.rgb + ',' + (hotA * 0.85) + ')');
      pg.addColorStop(0.35, 'rgba(' + pal.rgb + ',' + (hotA * 0.24) + ')');
      pg.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(0, 0, pr * 7, 0, Math.PI * 2); ctx.fill();
      return;
    }

    if (style === 'solid') {
      var sg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
      sg.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
      sg.addColorStop(0.35, 'rgba(' + pal.hotRgb + ',' + (hotA * 0.92) + ')');
      sg.addColorStop(0.72, 'rgba(' + pal.rgb + ',' + (0.5 * hotA) + ')');
      sg.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.fill();
      return;
    }

    if (style === 'pulsing') {
      var breatheR = cr * (1 + Math.sin(t * 1.9 * e.pulse) * 0.14);
      var pg2 = ctx.createRadialGradient(0, 0, 0, 0, 0, breatheR);
      pg2.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
      pg2.addColorStop(0.28, 'rgba(' + pal.hotRgb + ',' + hotA + ')');
      pg2.addColorStop(0.6, 'rgba(' + pal.rgb + ',' + (0.42 * hotA) + ')');
      pg2.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
      ctx.fillStyle = pg2;
      ctx.beginPath(); ctx.arc(0, 0, breatheR, 0, Math.PI * 2); ctx.fill();

      /* a second, offset shell so the pulse reads as volume */
      var shell = breatheR * (1.55 + Math.sin(t * 1.9 * e.pulse + Math.PI) * 0.12);
      ctx.strokeStyle = 'rgba(' + pal.rgb + ',' + (0.18 * hotA) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, shell, 0, Math.PI * 2); ctx.stroke();
      return;
    }

    /* reactor — the house style: a white-cyan core inside a containment ring */
    var rg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    rg.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
    rg.addColorStop(0.4, 'rgba(' + pal.hotRgb + ',' + (hotA * 0.88) + ')');
    rg.addColorStop(0.78, 'rgba(' + pal.rgb + ',' + (0.34 * hotA) + ')');
    rg.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.fill();

    /* containment ring arc pair — the reactor signature */
    var cgR = cr * 1.6;
    ctx.strokeStyle = 'rgba(' + pal.rgb + ',' + (0.34 * hotA) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, cgR, 0.5, 1.35); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, cgR, 0.5 + Math.PI, 1.35 + Math.PI); ctx.stroke();

    /* inner hard white disc — small, cored, never a blob */
    ctx.fillStyle = 'rgba(255,255,255,' + (whiteA * 0.92) + ')';
    ctx.beginPath(); ctx.arc(0, 0, cr * 0.34, 0, Math.PI * 2); ctx.fill();
  }

  /* ═══════════════ offscreen still renderer (PNG export) ═══════
     Renders one frame of a variant at an arbitrary pixel size. */
  function renderStill(variant, state, pxW, pxH, prepTime) {
    var cv = document.createElement('canvas');
    cv.width = pxW; cv.height = pxH;
    var orb = new Orb(cv, { scale: pxW / 900, bottomPad: pxH * 0.08 });
    /* simulate the canvas size without a ResizeObserver parent */
    orb.w = pxW; orb.h = pxH; orb.dpr = 1;
    orb.ctx.setTransform(1, 0, 0, 1, 0, 0);
    var ctx = orb.ctx;

    /* background plate */
    var pal = Palette.get(variant.mode);
    var bgGrad = ctx.createRadialGradient(pxW * 0.5, pxH * 0.55, 0, pxW * 0.5, pxH * 0.55, Math.max(pxW, pxH) * 0.7);
    bgGrad.addColorStop(0, 'rgba(' + pal.rgb + ',0.10)');
    bgGrad.addColorStop(0.5, 'rgba(' + pal.rgb + ',0.03)');
    bgGrad.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
    ctx.fillStyle = variant.mode === 'evil' ? '#050506' : '#0A1628';
    ctx.fillRect(0, 0, pxW, pxH);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, pxW, pxH);

    /* scene plate — a light version of the scene painter */
    paintScenePlate(ctx, variant, pxW, pxH);

    orb.config = variant;
    orb.mode = variant.mode;
    orb.state = state;
    orb.time = prepTime || 2.2;
    /* settle the ring phases so the still is not a blank spin zero */
    for (var i = 0; i < 4; i++) {
      var pr = variant.rings.perRing[i] || variant.rings.perRing[0];
      orb.spins[i] = 0.7 + i * 1.1 + (pr.direction < 0 ? 0.45 : 0);
    }
    orb.draw();
    return cv;
  }

  function paintScenePlate(ctx, v, w, h) {
    var pal = Palette.get(v.mode);
    var ink = pal.rgb, d = v.scene.density;
    ctx.lineWidth = 1;
    if (v.scene.type === 'grid') {
      var step = Math.max(18, w / 14 - d * w / 40);
      var a = 0.028 + d * 0.06;
      ctx.strokeStyle = 'rgba(' + ink + ',' + a + ')';
      ctx.beginPath();
      for (var x = 0; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
      for (var y = 0; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
      ctx.stroke();
      return;
    }
    if (v.scene.type === 'hex') {
      var r = Math.max(14, w / 12 - d * w / 34);
      var hw = Math.sqrt(3) * r, vstep = r * 1.5;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.03 + d * 0.06) + ')';
      ctx.beginPath();
      var row = 0;
      for (var cy = -r; cy < h + r; cy += vstep, row++) {
        for (var cx = -hw; cx < w + hw; cx += hw) {
          var px = cx + ((row % 2) ? hw * 0.5 : 0);
          for (var k = 0; k < 6; k++) {
            var ang = Math.PI / 180 * (60 * k + 30);
            var vx = px + Math.cos(ang) * r, vy = cy + Math.sin(ang) * r;
            if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
        }
      }
      ctx.stroke();
      return;
    }
    if (v.scene.type === 'stars') {
      var seed = 20260101, n = Math.round(40 + d * 260);
      function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
      for (var i = 0; i < n; i++) {
        var sx = rnd() * w, sy = rnd() * h, sz = rnd() * rnd() * 2 + 0.4;
        ctx.fillStyle = 'rgba(' + ink + ',' + Math.min(0.8, (0.1 + rnd() * 0.5) * (0.5 + d * 0.6)) + ')';
        ctx.beginPath(); ctx.arc(sx, sy, sz, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  /* add the hot-white rgb to each palette at load */
  Palette.NORMAL.hotRgb = '234,251,255';
  Palette.EVIL.hotRgb = '255,217,206';

  global.Orb = Orb;
  global.OrbClock = Clock;
  global.OrbStill = renderStill;
})(window);
