/* orb.js — the renderer, second pass.
   Concentric segmented rings, a reactor core, glow discipline. One shared
   requestAnimationFrame loop drives every orb on screen (stage, phone,
   library miniatures, compare pair, lightbox) so adding canvases never
   adds loops.

   Rendering is layered back-to-front:
     bloom → housing spokes → rings (outer→inner) → state overlays → core
   Every layer is drawn from the live config, so a control change is a
   change to the next frame — there is no cached state to invalidate. */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var DPR_CAP = 2;

  /* Motion character scales the energy of every animation. */
  var ENERGY = {
    calm:     { amp: 0.55, spin: 0.55, pulse: 0.70, ripple: 0.50, breathe: 0.60 },
    standard: { amp: 1.00, spin: 1.00, pulse: 1.00, ripple: 1.00, breathe: 1.00 },
    alive:    { amp: 1.70, spin: 1.50, pulse: 1.50, ripple: 1.90, breathe: 1.60 }
  };
  /* Reduced motion keeps every state legible as a near-still pose. */
  var REDUCED = { amp: 0.08, spin: 0.06, pulse: 0.14, ripple: 0.10, breathe: 0.10 };

  /* ═══════════════ shared clock ═══════════════ */
  var Clock = (function () {
    var subs = [], running = false, last = 0, frameCost = 16, samples = 0;

    function tick(now) {
      var t = now / 1000;
      var dt = last ? Math.min(0.05, t - last) : 0.016;
      last = t;

      if (subs.length) {
        samples++;
        frameCost += (dt * 1000 - frameCost) * 0.02;
      }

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
      },
      cost: function () { return samples > 20 ? frameCost : 16; },
      count: function () { return subs.length; }
    };
  })();

  /* Stable per-segment hash so scintillation never flickers between frames. */
  function hash(a, b) {
    var h = (a * 374761393 + b * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /* ═══════════════ the orb ═══════════════ */
  function Orb(canvas, opts) {
    if (!canvas) throw new Error('Orb needs a canvas');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.opts = opts || {};
    this.scale = this.opts.scale || 1;
    this.simple = !!this.opts.simple;
    this.config = null;
    this.state = 'idle';
    this.mode = 'normal';
    this.time = 0;
    this.spins = [0, 0, 0, 0];
    this.wobble = [0, 0, 0, 0];
    this.w = 0; this.h = 0; this.dpr = 1;
    this.running = false;
    this._dirs = null;
    this._scint = null;
    this._scintKey = '';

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

  Orb.prototype._reindex = function () {
    var c = this.config;
    if (!c) return;
    var key = c.rings.segments + ':' + c.rings.pattern;
    if (key === this._scintKey && this._scint) return;
    this._scintKey = key;
    var segs = c.rings.segments;
    var table = [];
    for (var r = 0; r < 4; r++) {
      var row = new Float32Array(segs);
      for (var i = 0; i < segs; i++) row[i] = hash(r + 7, i + 13);
      table.push(row);
    }
    this._scint = table;
  };

  Orb.prototype.setConfig = function (cfg) {
    this.config = cfg;
    this.mode = cfg && cfg.mode ? cfg.mode : 'normal';
    if (!this._dirs) this._dirs = [0, 0, 0, 0];
    if (cfg && cfg.rings && cfg.rings.perRing) {
      for (var i = 0; i < 4; i++) {
        var pr = cfg.rings.perRing[i] || cfg.rings.perRing[0];
        if (!pr) continue;
        var sign = pr.direction >= 0 ? 1 : -1;
        if (this._dirs[i] !== sign) this.spins[i] = 0;
        this._dirs[i] = sign;
      }
    }
    this._reindex();
    this.draw();
  };

  Orb.prototype.setState = function (state) { this.state = state; };

  Orb.prototype.resize = function () {
    var parent = this.canvas.parentNode;
    if (!parent) return;
    var w = parent.clientWidth, h = parent.clientHeight;
    if (!w || !h) return;
    var low = global.document && global.document.documentElement.getAttribute('data-perf') === 'low';
    var dpr = Math.min(global.devicePixelRatio || 1, low ? 1 : DPR_CAP);
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  };

  Orb.prototype.render = function (t, dt) {
    this.time = t;
    this.advance(t, dt);
    this.draw();
  };

  Orb.prototype.advance = function (t, dt) {
    var c = this.config;
    if (!c) return;
    var e = c.motion.reduced ? REDUCED : (ENERGY[c.motion.character] || ENERGY.standard);

    for (var i = 0; i < 4; i++) {
      var pr = c.rings.perRing[i] || c.rings.perRing[0];
      if (!pr) continue;
      var boost = 1;
      if (this.state === 'working') boost = 1.35;
      else if (this.state === 'thinking') boost = 1.15 + Math.sin(t * 0.7 + i) * 0.2;
      this.spins[i] += dt * pr.speed * e.spin * pr.direction * 0.42 * boost;
      this.wobble[i] = Math.sin(t * 0.9 * e.breathe + i * 1.7) * 0.012 * e.amp;
    }
  };

  /* ═══════════════ the frame ═══════════════ */
  Orb.prototype.draw = function () {
    var ctx = this.ctx, w = this.w, h = this.h, c = this.config;
    if (!ctx || !w || !h) return;
    ctx.clearRect(0, 0, w, h);
    if (!c) return;

    var pal = Palette.get(c.mode);
    var e = c.motion.reduced ? REDUCED : (ENERGY[c.motion.character] || ENERGY.standard);
    var ink = pal.rgb;
    var st = this.state;
    var t = this.time;
    var simple = this.simple;

    /* ── geometry ─────────────────────────────────────────── */
    var padTop = this.opts.topPad || 0;
    var padBottom = this.opts.bottomPad || 0;
    if (this.opts.fit) { padTop = 0; padBottom = 0; }
    var availW = w - 16;
    var availH = h - padTop - padBottom;
    var avail = Math.max(60, Math.min(availW, availH));
    var R = avail * 0.5 * (simple ? 0.94 : 0.96);

    var cx = w * 0.5;
    var cy = padTop + availH * 0.5;

    /* ── state envelopes ─────────────────────────────────── */
    var en = c.motion.energy || {};
    var stateEnergy = typeof en[st] === 'number' ? en[st] : 1;
    e = {
      amp: e.amp * stateEnergy, spin: e.spin * stateEnergy, pulse: e.pulse * stateEnergy,
      ripple: e.ripple * stateEnergy, breathe: e.breathe * stateEnergy
    };

    var breathe = Math.sin(t * 0.62 * (0.7 + e.breathe * 0.5));
    var pulse = Math.sin(t * 2.1 * e.pulse);
    var liveAmp = 0.045 * e.breathe;

    if (st === 'idle')            R *= 1 + breathe * liveAmp;
    else if (st === 'speaking')   R *= 1 + pulse * 0.038 * e.pulse;
    else if (st === 'listening')  R *= 1 + breathe * liveAmp * 0.55;
    else if (st === 'thinking')   R *= 1 + Math.sin(t * 1.1) * 0.013 * e.breathe;
    else if (st === 'working')    R *= 1 + breathe * 0.011 * e.breathe;

    var coreRad = c.core.size * R * 0.30;
    var glowR = R * (1.14 + c.glow.radius * 0.55);
    var gi = c.glow.intensity;

    ctx.save();
    ctx.translate(cx, cy);

    /* ═══ 1 · bloom — light with a source ═══════════════════ */
    if (gi > 0.005) {
      var bloom = ctx.createRadialGradient(0, 0, coreRad * 0.4, 0, 0, glowR);
      bloom.addColorStop(0,    'rgba(' + ink + ',' + (0.17 * gi) + ')');
      bloom.addColorStop(0.09, 'rgba(' + ink + ',' + (0.085 * gi) + ')');
      bloom.addColorStop(0.22, 'rgba(' + ink + ',' + (0.032 * gi) + ')');
      bloom.addColorStop(0.42, 'rgba(' + ink + ',' + (0.011 * gi) + ')');
      bloom.addColorStop(0.68, 'rgba(' + ink + ',' + (0.003 * gi) + ')');
      bloom.addColorStop(1,    'rgba(' + ink + ',0)');
      ctx.fillStyle = bloom;
      ctx.beginPath(); ctx.arc(0, 0, glowR, 0, TAU); ctx.fill();
    }

    /* ═══ 2 · housing spokes ════════════════════════════════ */
    if (!simple && c.glow.edge > 0.28) {
      var spokes = 8;
      var sa = (c.glow.edge - 0.28) * 0.10 * (0.55 + gi * 0.45);
      ctx.strokeStyle = 'rgba(' + ink + ',' + sa + ')';
      ctx.lineWidth = Math.max(0.5, this.scale);
      ctx.beginPath();
      for (var s = 0; s < spokes; s++) {
        var ang = (s / spokes) * TAU + this.spins[0] * 0.12;
        ctx.moveTo(Math.cos(ang) * R * 0.52, Math.sin(ang) * R * 0.52);
        ctx.lineTo(Math.cos(ang) * R * 1.10, Math.sin(ang) * R * 1.10);
      }
      ctx.stroke();
    }

    /* ═══ 3 · rings ═════════════════════════════════════════ */
    var count = Math.max(1, Math.min(4, c.rings.count));
    var outerBoost = st === 'listening' ? 1 : 0;
    var chaseOn = st === 'thinking';

    for (var i = count - 1; i >= 0; i--) {
      var span = count > 1 ? (i / (count - 1)) : 0;
      var rr = count > 1 ? R * (1 - span * 0.44) : R * 0.94;
      var isOuter = i === 0;
      var depthFade = 1 - span * 0.44;

      ctx.save();
      ctx.rotate(this.spins[i] + this.wobble[i]);

      var alpha = (0.42 + c.glow.edge * 0.58) * depthFade;
      if (isOuter) alpha *= 1 + outerBoost * 0.38;
      alpha = Math.min(1, alpha);

      var lw = Math.max(0.9, (isOuter ? 2.0 : 1.4) * Math.max(0.6, this.scale * 1.1));
      ctx.lineCap = 'butt';

      if (chaseOn) {
        var chase = 0.34 + 0.66 * Math.pow(Math.max(0, Math.sin(t * 1.6 * e.pulse - i * 1.1)), 3);
        alpha *= chase;
      }

      drawRing(ctx, {
        r: rr, segs: c.rings.segments, pattern: c.rings.pattern,
        alpha: alpha, ink: ink, lw: lw, isOuter: isOuter,
        phase: this._scint ? this._scint[Math.min(3, i)] : null,
        t: t, scale: this.scale, simple: simple, state: st, glowEdge: c.glow.edge
      });

      if (!simple && c.glow.edge > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(' + ink + ',' + (0.040 * c.glow.edge) + ')';
        ctx.lineWidth = lw * 3.2;
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    /* ═══ 4 · state overlays ════════════════════════════════ */
    ctx.lineCap = 'round';

    if (st === 'listening' && !simple) {
      for (var k = 0; k < 3; k++) {
        var ph = ((t * 0.42 * e.ripple + k / 3) % 1);
        var ra = (1 - ph) * 0.46 * Math.max(0.25, c.glow.edge);
        if (ra <= 0.006) continue;
        ctx.strokeStyle = 'rgba(' + ink + ',' + ra + ')';
        ctx.lineWidth = Math.max(0.7, 1.1 * this.scale);
        ctx.beginPath(); ctx.arc(0, 0, R * (0.58 + ph * 0.86), 0, TAU); ctx.stroke();
      }
    }

    if (st === 'working') {
      var prog = (t * 0.15 * Math.max(0.3, e.spin)) % 1;
      var railR = R * 1.085;
      ctx.strokeStyle = 'rgba(' + ink + ',0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, railR, 0, TAU); ctx.stroke();

      var end = -Math.PI / 2 + TAU * (0.04 + prog * 0.96);
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.52 + c.glow.edge * 0.40) + ')';
      ctx.lineWidth = Math.max(1.3, 2.8 * Math.max(0.62, this.scale));
      ctx.beginPath(); ctx.arc(0, 0, railR, -Math.PI / 2, end); ctx.stroke();

      var hx = Math.cos(end) * railR, hy = Math.sin(end) * railR;
      var headA = Math.max(0.35, Math.min(0.85, 2.2 * this.scale));
      var hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 11 * Math.max(0.6, this.scale));
      hg.addColorStop(0, 'rgba(' + pal.hotRgb + ',' + headA + ')');
      hg.addColorStop(0.35, 'rgba(' + ink + ',0.5)');
      hg.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(hx, hy, 11 * Math.max(0.6, this.scale), 0, TAU); ctx.fill();
    }

    if (st === 'thinking') {
      var oa = t * 1.05 * Math.max(0.2, e.spin);
      var orad = R * 1.085;
      var ox = Math.cos(oa) * orad, oy = Math.sin(oa) * orad;
      var nr = Math.max(4, 9 * Math.max(0.55, this.scale));
      var halo = ctx.createRadialGradient(ox, oy, 0, ox, oy, nr * 2.4);
      halo.addColorStop(0, 'rgba(' + pal.hotRgb + ',0.92)');
      halo.addColorStop(0.34, 'rgba(' + ink + ',0.52)');
      halo.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(ox, oy, nr * 2.4, 0, TAU); ctx.fill();

      if (!simple) {
        for (var q = 0; q < 2; q++) {
          var qa = -t * (1.9 + q * 0.7) * Math.max(0.2, e.spin) + q * 2.4;
          var qr = R * (0.72 + q * 0.14);
          ctx.strokeStyle = 'rgba(' + ink + ',' + (0.42 - q * 0.12) + ')';
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(0, 0, qr, qa, qa + 0.5); ctx.stroke();
        }
      }
    }

    if (st === 'speaking' && !simple) {
      var sp = 0.5 + 0.5 * Math.sin(t * 2.1 * e.pulse);
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.10 + sp * 0.18) + ')';
      ctx.lineWidth = Math.max(0.8, 1.2 * this.scale);
      ctx.beginPath(); ctx.arc(0, 0, R * (1.02 + sp * 0.055), 0, TAU); ctx.stroke();
    }

    /* ═══ 5 · core ══════════════════════════════════════════ */
    var cw = Palette.coreWhite(c.core.brightness);
    var pulseAmt = 1;
    if (st === 'idle')           pulseAmt = 1 + breathe * 0.10 * e.breathe;
    else if (st === 'speaking')  pulseAmt = 1 + pulse * 0.28 * e.pulse;
    else if (st === 'listening') pulseAmt = 1 + Math.sin(t * 2.6) * 0.07 * e.ripple;
    else if (st === 'thinking')  pulseAmt = 1 + Math.sin(t * 1.4) * 0.05;
    else if (st === 'working')   pulseAmt = 1 + Math.sin(t * 3.1) * 0.045;

    var cr = Math.max(1.2, coreRad * pulseAmt);

    var haloR = cr * (2.1 + c.glow.radius * 1.1);
    var cg = ctx.createRadialGradient(0, 0, 0, 0, 0, haloR);
    cg.addColorStop(0,    'rgba(' + ink + ',' + (0.30 * Math.min(1, gi + 0.2)) + ')');
    cg.addColorStop(0.28, 'rgba(' + ink + ',' + (0.115 * gi) + ')');
    cg.addColorStop(0.6,  'rgba(' + ink + ',' + (0.03 * gi) + ')');
    cg.addColorStop(1,    'rgba(' + ink + ',0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(0, 0, haloR, 0, TAU); ctx.fill();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawCore(ctx, c.core.style, cr, cw, pal, t, e, simple, this.scale);
    ctx.restore();

    ctx.restore();
  };

  /* ═══════════════ ring patterns ═══════════════ */
  function drawRing(ctx, o) {
    var r = o.r, segs = o.segs, phase = o.phase;
    var scintAmp = o.simple ? 0.10 : 0.22;

    ctx.strokeStyle = 'rgba(' + o.ink + ',' + o.alpha + ')';
    ctx.lineWidth = o.lw;

    function scint(i) {
      if (!phase) return 1;
      return 1 - scintAmp * phase[i % segs];
    }

    if (o.pattern === 'full') {
      var blocks = Math.max(24, Math.round(segs / 2));
      var step = TAU / blocks;
      ctx.beginPath();
      for (var i = 0; i < blocks; i++) {
        var a0 = i * step;
        ctx.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
        ctx.arc(0, 0, r, a0, a0 + step * 0.985);
      }
      ctx.stroke();
      return;
    }

    if (o.pattern === 'broken') {
      var nb = Math.max(3, Math.round(segs / 6));
      var span = TAU / nb;
      var gap = span * 0.28;
      ctx.beginPath();
      for (var b = 0; b < nb; b++) {
        var s0 = b * span;
        ctx.moveTo(Math.cos(s0) * r, Math.sin(s0) * r);
        ctx.arc(0, 0, r, s0, s0 + span - gap);
      }
      ctx.stroke();
      return;
    }

    if (o.pattern === 'tickscale') {
      var tstep = TAU / segs;
      ctx.beginPath();
      for (var k = 0; k < segs; k++) {
        var ang = k * tstep;
        var major = (k % 5 === 0);
        var len = major ? 0.095 : 0.044;
        var ca = Math.cos(ang), sa = Math.sin(ang);
        ctx.moveTo(ca * r, sa * r);
        ctx.lineTo(ca * r * (1 + len), sa * r * (1 + len));
        if (major) {
          ctx.moveTo(ca * r * 0.962, sa * r * 0.962);
          ctx.lineTo(ca * r, sa * r);
        }
      }
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.restore();
      return;
    }

    if (o.pattern === 'double') {
      var off = Math.max(2.2, r * 0.034);
      ctx.beginPath(); ctx.arc(0, 0, r - off * 0.5, 0, TAU); ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.beginPath(); ctx.arc(0, 0, r + off * 0.5, 0, TAU); ctx.stroke();
      ctx.restore();
      var dstep = TAU / segs;
      ctx.beginPath();
      for (var j = 0; j < segs; j += 2) {
        var an = j * dstep;
        var ca2 = Math.cos(an), sa2 = Math.sin(an);
        ctx.moveTo(ca2 * (r - off * 0.95), sa2 * (r - off * 0.95));
        ctx.lineTo(ca2 * (r + off * 0.95), sa2 * (r + off * 0.95));
      }
      ctx.stroke();
      return;
    }

    if (o.pattern === 'scatter') {
      var n = Math.max(8, segs);
      var sc = TAU / n;
      ctx.beginPath();
      for (var m = 0; m < n; m++) {
        var base = m * sc;
        var fill = 0.28 + (phase ? phase[m % segs] : 0.5) * 0.62;
        var wiggle = ((phase ? phase[(m + 3) % segs] : 0.5) - 0.5) * 0.14;
        var rr2 = r * (1 + wiggle * 0.06);
        ctx.moveTo(Math.cos(base) * rr2, Math.sin(base) * rr2);
        ctx.arc(0, 0, rr2, base, base + sc * fill);
      }
      ctx.stroke();
      return;
    }

    if (o.pattern === 'dots') {
      var dn = Math.max(6, segs);
      var d2 = TAU / dn;
      var rad = Math.max(0.9, r * 0.016);
      for (var p = 0; p < dn; p++) {
        var pa = p * d2;
        var pa2 = o.t * 0.6 + p * 0.4;
        ctx.globalAlpha = scint(p) * 0.55 + 0.45;
        ctx.beginPath();
        ctx.arc(Math.cos(pa) * r, Math.sin(pa) * r, rad * (0.75 + 0.35 * Math.sin(pa2)), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (o.pattern === 'sweep') {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(0, 0, r, -0.16, Math.PI * 1.06);
      ctx.stroke();
      return;
    }

    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  }

  /* ═══════════════ core styles ═══════════════ */
  function drawCore(ctx, style, cr, cw, pal, t, e, simple, scale) {
    /* cw.w is ≤ 0.827 by construction — the 85% ceiling is structural */
    var whiteA = cw.w;
    var hotA = cw.hot;
    var ink = pal.rgb;
    var hot = pal.hotRgb;

    if (style === 'point') {
      var pr = Math.max(1.5, cr * 0.40);
      var pg = ctx.createRadialGradient(0, 0, 0, 0, 0, pr * 7.5);
      pg.addColorStop(0, 'rgba(' + hot + ',' + (hotA * 0.9) + ')');
      pg.addColorStop(0.30, 'rgba(' + ink + ',' + (hotA * 0.26) + ')');
      pg.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(0, 0, pr * 7.5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,' + whiteA + ')';
      ctx.beginPath(); ctx.arc(0, 0, pr, 0, TAU); ctx.fill();
      return;
    }

    if (style === 'solid') {
      var sg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
      sg.addColorStop(0,    'rgba(255,255,255,' + whiteA + ')');
      sg.addColorStop(0.30, 'rgba(' + hot + ',' + (hotA * 0.95) + ')');
      sg.addColorStop(0.68, 'rgba(' + ink + ',' + (0.48 * hotA) + ')');
      sg.addColorStop(1,    'rgba(' + ink + ',0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();
      return;
    }

    if (style === 'pulsing') {
      var br = cr * (1 + Math.sin(t * 1.9 * e.pulse) * 0.14);
      var pg2 = ctx.createRadialGradient(0, 0, 0, 0, 0, br);
      pg2.addColorStop(0,    'rgba(255,255,255,' + whiteA + ')');
      pg2.addColorStop(0.26, 'rgba(' + hot + ',' + hotA + ')');
      pg2.addColorStop(0.58, 'rgba(' + ink + ',' + (0.40 * hotA) + ')');
      pg2.addColorStop(1,    'rgba(' + ink + ',0)');
      ctx.fillStyle = pg2;
      ctx.beginPath(); ctx.arc(0, 0, br, 0, TAU); ctx.fill();

      var shell = br * (1.5 + Math.sin(t * 1.9 * e.pulse + Math.PI) * 0.11);
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.17 * hotA) + ')';
      ctx.lineWidth = Math.max(0.6, scale);
      ctx.beginPath(); ctx.arc(0, 0, shell, 0, TAU); ctx.stroke();
      return;
    }

    if (style === 'twin') {
      var sep = cr * 0.62;
      var orb = t * 0.55 * Math.max(0.15, e.spin);
      for (var k = 0; k < 2; k++) {
        var ang = orb + k * Math.PI;
        var x = Math.cos(ang) * sep, y = Math.sin(ang) * sep;
        var tr = cr * 0.52;
        var g1 = ctx.createRadialGradient(x, y, 0, x, y, tr * 2.1);
        g1.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
        g1.addColorStop(0.28, 'rgba(' + hot + ',' + (hotA * 0.85) + ')');
        g1.addColorStop(1, 'rgba(' + ink + ',0)');
        ctx.fillStyle = g1;
        ctx.beginPath(); ctx.arc(x, y, tr * 2.1, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.30 * hotA) + ')';
      ctx.lineWidth = Math.max(0.5, scale * 0.8);
      ctx.beginPath(); ctx.arc(0, 0, sep, 0, TAU); ctx.stroke();
      return;
    }

    if (style === 'caged') {
      var rg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
      rg.addColorStop(0,    'rgba(255,255,255,' + whiteA + ')');
      rg.addColorStop(0.36, 'rgba(' + hot + ',' + (hotA * 0.90) + ')');
      rg.addColorStop(0.74, 'rgba(' + ink + ',' + (0.36 * hotA) + ')');
      rg.addColorStop(1,    'rgba(' + ink + ',0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();

      var bars = 10;
      var barR = cr * 1.34;
      for (var b = 0; b < bars; b++) {
        var ba = (b / bars) * TAU + t * 0.22 * Math.max(0.15, e.spin);
        ctx.strokeStyle = 'rgba(' + ink + ',' + (0.34 * hotA) + ')';
        ctx.lineWidth = Math.max(1, scale * 1.5);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ba) * cr * 1.06, Math.sin(ba) * cr * 1.06);
        ctx.lineTo(Math.cos(ba) * barR, Math.sin(ba) * barR);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.42 * hotA) + ')';
      ctx.lineWidth = Math.max(0.7, scale);
      ctx.beginPath(); ctx.arc(0, 0, barR, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,' + (whiteA * 0.9) + ')';
      ctx.beginPath(); ctx.arc(0, 0, cr * 0.3, 0, TAU); ctx.fill();
      return;
    }

    if (style === 'sun') {
      var rays = 44;
      for (var i = 0; i < rays; i++) {
        var ra = (i / rays) * TAU + t * 0.10 * Math.max(0.15, e.spin);
        var seed = hash(3, i);
        var len = cr * (0.30 + seed * 0.55) * (1 + Math.sin(t * 1.4 + i) * 0.08 * e.breathe);
        var a = (0.12 + seed * 0.30) * hotA;
        ctx.strokeStyle = 'rgba(' + (seed > 0.7 ? hot : ink) + ',' + a + ')';
        ctx.lineWidth = Math.max(0.5, scale * 0.9);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra) * cr * 0.9, Math.sin(ra) * cr * 0.9);
        ctx.lineTo(Math.cos(ra) * (cr * 0.9 + len), Math.sin(ra) * (cr * 0.9 + len));
        ctx.stroke();
      }
      var sg2 = ctx.createRadialGradient(0, 0, 0, 0, 0, cr * 0.9);
      sg2.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
      sg2.addColorStop(0.5, 'rgba(' + hot + ',' + (hotA * 0.75) + ')');
      sg2.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = sg2;
      ctx.beginPath(); ctx.arc(0, 0, cr * 0.9, 0, TAU); ctx.fill();
      return;
    }

    if (style === 'void') {
      var vr = cr * 0.92;
      var rim = ctx.createRadialGradient(0, 0, vr * 0.55, 0, 0, vr * 1.30);
      rim.addColorStop(0, 'rgba(' + ink + ',0)');
      rim.addColorStop(0.68, 'rgba(' + ink + ',' + (0.55 * hotA) + ')');
      rim.addColorStop(0.82, 'rgba(' + hot + ',' + (0.75 * hotA) + ')');
      rim.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = rim;
      ctx.beginPath(); ctx.arc(0, 0, vr * 1.30, 0, TAU); ctx.fill();

      ctx.fillStyle = pal.mode === 'evil' ? 'rgba(6,2,3,0.94)' : 'rgba(4,10,20,0.94)';
      ctx.beginPath(); ctx.arc(0, 0, vr * 0.86, 0, TAU); ctx.fill();

      var vp = ctx.createRadialGradient(0, 0, 0, 0, 0, vr * 0.42);
      vp.addColorStop(0, 'rgba(255,255,255,' + (whiteA * 0.8) + ')');
      vp.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = vp;
      ctx.beginPath(); ctx.arc(0, 0, vr * 0.42, 0, TAU); ctx.fill();
      return;
    }

    if (style === 'fracture') {
      var cg2 = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
      cg2.addColorStop(0, 'rgba(255,255,255,' + whiteA + ')');
      cg2.addColorStop(0.34, 'rgba(' + hot + ',' + (hotA * 0.88) + ')');
      cg2.addColorStop(1, 'rgba(' + ink + ',0)');
      ctx.fillStyle = cg2;
      ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();

      if (!simple) {
        var bolts = 5;
        for (var bi = 0; bi < bolts; bi++) {
          var seg = Math.max(3, Math.round(9 * scale));
          var seedB = hash(bi + 1, Math.floor(t * 7));
          var baseAng = (bi / bolts) * TAU + t * 0.4;
          var rr3 = cr * 1.02;
          ctx.strokeStyle = 'rgba(' + hot + ',' + (0.30 + seedB * 0.35) + ')';
          ctx.lineWidth = Math.max(0.6, scale);
          ctx.beginPath();
          ctx.moveTo(Math.cos(baseAng) * rr3, Math.sin(baseAng) * rr3);
          for (var sj = 1; sj <= seg; sj++) {
            var progA = baseAng + (sj / seg) * 0.55;
            var jitter = (hash(bi * 17 + sj, Math.floor(t * 7)) - 0.5) * 0.34;
            var jr = rr3 * (1 + jitter * 0.42) * (1 + sj * 0.02);
            ctx.lineTo(Math.cos(progA + jitter * 0.1) * jr, Math.sin(progA + jitter * 0.1) * jr);
          }
          ctx.stroke();
        }
      }
      return;
    }

    /* reactor — the house style */
    var reac = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    reac.addColorStop(0,    'rgba(255,255,255,' + whiteA + ')');
    reac.addColorStop(0.36, 'rgba(' + hot + ',' + (hotA * 0.80) + ')');
    reac.addColorStop(0.76, 'rgba(' + ink + ',' + (0.34 * hotA) + ')');
    reac.addColorStop(1,    'rgba(' + ink + ',0)');
    ctx.fillStyle = reac;
    ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();

    var cgR = cr * 1.62;
    var spin = t * 0.18 * Math.max(0.12, e.spin);
    ctx.strokeStyle = 'rgba(' + ink + ',' + (0.36 * hotA) + ')';
    ctx.lineWidth = Math.max(0.6, scale * 1.1);
    ctx.beginPath(); ctx.arc(0, 0, cgR, 0.5 + spin, 1.42 + spin); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, cgR, 0.5 + Math.PI + spin, 1.42 + Math.PI + spin); ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,' + (whiteA * 0.92) + ')';
    ctx.beginPath(); ctx.arc(0, 0, cr * 0.33, 0, TAU); ctx.fill();
  }

  /* ═══════════════ offscreen still (PNG export) ═══════════════ */
  function renderStill(variant, state, pxW, pxH, prepTime, opts) {
    opts = opts || {};
    var cv = document.createElement('canvas');
    cv.width = pxW; cv.height = pxH;
    var orb = new Orb(cv, {
      scale: Math.max(0.35, pxW / 900),
      bottomPad: pxH * 0.06,
      topPad: pxH * 0.05
    });
    orb.w = pxW; orb.h = pxH; orb.dpr = 1;
    orb.ctx.setTransform(1, 0, 0, 1, 0, 0);
    var ctx = orb.ctx;

    var pal = Palette.get(variant.mode);
    ctx.fillStyle = variant.mode === 'evil' ? '#050506' : '#0A1628';
    ctx.fillRect(0, 0, pxW, pxH);

    var bgGrad = ctx.createRadialGradient(pxW * 0.5, pxH * 0.52, 0, pxW * 0.5, pxH * 0.52, Math.max(pxW, pxH) * 0.68);
    bgGrad.addColorStop(0, 'rgba(' + pal.rgb + ',0.10)');
    bgGrad.addColorStop(0.52, 'rgba(' + pal.rgb + ',0.028)');
    bgGrad.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, pxW, pxH);

    paintScenePlate(ctx, variant, pxW, pxH);

    orb.config = variant;
    orb.mode = variant.mode;
    orb.state = state;
    orb.time = prepTime || 2.2;
    for (var i = 0; i < 4; i++) {
      var pr = variant.rings.perRing[i] || variant.rings.perRing[0];
      orb.spins[i] = 0.7 + i * 1.1 + (pr && pr.direction < 0 ? 0.45 : 0);
    }
    orb._reindex();
    orb.draw();
    return cv;
  }

  /* Scene plates for stills — the same families the live Scene paints, drawn
     once at any size. Keep this in step with scene.js when a scene is added. */
  function paintScenePlate(ctx, v, w, h) {
    var pal = Palette.get(v.mode);
    var ink = pal.rgb, d = v.scene.density;
    var type = v.scene.type;
    ctx.lineWidth = 1;

    if (type === 'plain' || type === 'void') return;

    function rng(seed) {
      return function () {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
    }

    if (type === 'grid') {
      var step = Math.max(18, w / 14 - d * w / 40);
      var a = 0.028 + d * 0.06;
      ctx.strokeStyle = 'rgba(' + ink + ',' + a + ')';
      ctx.beginPath();
      for (var x = 0; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
      for (var y = 0; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
      ctx.stroke();
      return;
    }
    if (type === 'hex') {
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
    if (type === 'stars') {
      var rnd = rng(20260101);
      var n = Math.round(40 + d * 260);
      for (var i = 0; i < n; i++) {
        var sx = rnd() * w, sy = rnd() * h, sz = rnd() * rnd() * 2 + 0.4;
        ctx.fillStyle = 'rgba(' + ink + ',' + Math.min(0.8, (0.1 + rnd() * 0.5) * (0.5 + d * 0.6)) + ')';
        ctx.beginPath(); ctx.arc(sx, sy, sz, 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    if (type === 'rings') {
      var rcx = w / 2, rcy = h * 0.52;
      var maxR = Math.max(w, h) * 0.78;
      var stepR = maxR / (10 + d * 26);
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.03 + d * 0.05) + ')';
      for (var rr = stepR; rr < maxR; rr += stepR) {
        ctx.beginPath(); ctx.arc(rcx, rcy, rr, 0, Math.PI * 2); ctx.stroke();
      }
      return;
    }
    if (type === 'circuit') {
      var rnd2 = rng(777);
      var m = Math.round(8 + d * 22);
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.05 + d * 0.09) + ')';
      for (var c = 0; c < m; c++) {
        var px2 = rnd2() * w, py2 = rnd2() * h;
        ctx.beginPath();
        ctx.moveTo(px2, py2);
        for (var segI = 0; segI < 4; segI++) {
          if (segI % 2 === 0) px2 += (rnd2() - 0.5) * w * 0.34;
          else py2 += (rnd2() - 0.5) * h * 0.34;
          ctx.lineTo(px2, py2);
        }
        ctx.stroke();
        ctx.beginPath(); ctx.arc(px2, py2, Math.max(1.5, w * 0.002), 0, Math.PI * 2); ctx.stroke();
      }
      return;
    }
    if (type === 'topo') {
      var tcx = w / 2, tcy = h * 0.5;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.035 + d * 0.055) + ')';
      for (var band = 0; band < 16; band++) {
        var br2 = (band + 1) * Math.max(w, h) * (0.05 + d * 0.012);
        ctx.beginPath();
        for (var a2 = 0; a2 <= Math.PI * 2 + 0.01; a2 += 0.12) {
          var wob = 1 + Math.sin(a2 * 3 + band * 0.7) * 0.06 + Math.cos(a2 * 5 - band * 1.1) * 0.035;
          var px3 = tcx + Math.cos(a2) * br2 * wob * 1.35;
          var py3 = tcy + Math.sin(a2) * br2 * wob;
          if (a2 === 0) ctx.moveTo(px3, py3); else ctx.lineTo(px3, py3);
        }
        ctx.stroke();
      }
      return;
    }
    if (type === 'hud') {
      var hx = w / 2, hy = h * 0.52;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.05 + d * 0.09) + ')';
      var arm = Math.min(w, h) * 0.42;
      ctx.beginPath();
      ctx.moveTo(hx - arm, hy); ctx.lineTo(hx - arm * 0.34, hy);
      ctx.moveTo(hx + arm * 0.34, hy); ctx.lineTo(hx + arm, hy);
      ctx.moveTo(hx, hy - arm); ctx.lineTo(hx, hy - arm * 0.34);
      ctx.moveTo(hx, hy + arm * 0.34); ctx.lineTo(hx, hy + arm);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(hx, hy, arm * 0.98, 0, Math.PI * 2); ctx.stroke();
      return;
    }
  }

  /* hot-white rgb lives on the palette so the renderer never hardcodes a colour */
  Palette.NORMAL.hotRgb = '234,251,255';
  Palette.EVIL.hotRgb = '255,217,206';

  global.Orb = Orb;
  global.OrbClock = Clock;
  global.OrbStill = renderStill;
  global.OrbEnergy = ENERGY;
})(window);
