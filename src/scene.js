/* scene.js — the background behind the orb.
   Painted once per resize / density / type / mode change; it never animates,
   so a scene costs nothing per frame. Eight families, all in the accent tint
   so NORMAL is cyan and EVIL is red without a second code path. */
(function (global) {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function Scene(host) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.type = 'grid';
    this.density = 0.55;
    this.mode = 'normal';
    this.w = 0; this.h = 0;
    var self = this;
    this._ro = new ResizeObserver(function () { self.paint(); });
    this._ro.observe(host);
    this.paint();
  }

  Scene.prototype.set = function (type, density, mode) {
    var changed = type !== this.type || density !== this.density || mode !== this.mode;
    this.type = type; this.density = density; this.mode = mode;
    if (changed) this.paint();
  };

  Scene.prototype.paint = function () {
    var host = this.host, c = this.canvas, ctx = this.ctx;
    var w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.w = w; this.h = h;

    var pal = Palette.get(this.mode);
    var d = this.density;
    var ink = pal.rgb;

    /* the floor glow every scene sits in */
    var g = ctx.createRadialGradient(w * 0.5, h * 0.54, 0, w * 0.5, h * 0.54, Math.max(w, h) * 0.64);
    g.addColorStop(0, 'rgba(' + ink + ',' + (0.075 + d * 0.05) + ')');
    g.addColorStop(0.44, 'rgba(' + ink + ',' + (0.024 + d * 0.018) + ')');
    g.addColorStop(1, 'rgba(' + ink + ',0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    if (this.type === 'plain' || this.type === 'void') return;

    ctx.lineWidth = 1;

    /* ── grid ─────────────────────────────────────────── */
    if (this.type === 'grid') {
      var step = 58 - d * 42;
      var a = 0.030 + d * 0.075;
      ctx.strokeStyle = 'rgba(' + ink + ',' + a + ')';
      ctx.beginPath();
      for (var x = (w * 0.5) % step; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
      for (var y = (h * 0.5) % step; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(' + ink + ',' + (a * 1.9) + ')';
      ctx.beginPath();
      for (var x2 = (w * 0.5) % (step * 5); x2 < w; x2 += step * 5) { ctx.moveTo(Math.round(x2) + 0.5, 0); ctx.lineTo(Math.round(x2) + 0.5, h); }
      for (var y2 = (h * 0.5) % (step * 5); y2 < h; y2 += step * 5) { ctx.moveTo(0, Math.round(y2) + 0.5); ctx.lineTo(w, Math.round(y2) + 0.5); }
      ctx.stroke();
      return;
    }

    /* ── hex ──────────────────────────────────────────── */
    if (this.type === 'hex') {
      var r = 62 - d * 42;
      var hw = Math.sqrt(3) * r;
      var vstep = r * 1.5;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (0.035 + d * 0.07) + ')';
      ctx.beginPath();
      var row = 0;
      for (var cy = -r; cy < h + r; cy += vstep, row++) {
        var offset = (row % 2) ? hw * 0.5 : 0;
        for (var cx = -hw; cx < w + hw; cx += hw) {
          var px = cx + offset;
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

    /* ── stars ────────────────────────────────────────── */
    if (this.type === 'stars') {
      var rand = mulberry32(1337);
      var n = Math.round(38 + d * 300);
      for (var i = 0; i < n; i++) {
        var sx = rand() * w, sy = rand() * h;
        var near = 1 - Math.min(1, Math.abs(sy - h * 0.5) / (h * 0.75));
        var size = rand() * rand() * 1.9 + 0.35;
        var alpha = (0.10 + rand() * 0.55) * (0.45 + near * 0.55) * (0.55 + d * 0.6);
        ctx.fillStyle = 'rgba(' + ink + ',' + Math.min(0.85, alpha) + ')';
        ctx.beginPath();
        ctx.arc(sx, sy, size, 0, Math.PI * 2);
        ctx.fill();
        if (size > 1.5 && rand() > 0.72) {
          ctx.strokeStyle = 'rgba(' + ink + ',' + (alpha * 0.5) + ')';
          ctx.beginPath();
          ctx.moveTo(sx - size * 2.6, sy); ctx.lineTo(sx + size * 2.6, sy);
          ctx.moveTo(sx, sy - size * 2.6); ctx.lineTo(sx, sy + size * 2.6);
          ctx.stroke();
        }
      }
      return;
    }

    /* ── rings — topographic instrument rings ─────────── */
    if (this.type === 'rings') {
      var cxr = w * 0.5, cyr = h * 0.54;
      var maxR = Math.max(w, h) * 0.8;
      var count = Math.round(9 + d * 26);
      var stepR = maxR / count;
      for (var ri = 1; ri <= count; ri++) {
        var rr = ri * stepR;
        var fade = 1 - (ri / count) * 0.7;
        ctx.strokeStyle = 'rgba(' + ink + ',' + ((0.028 + d * 0.052) * fade) + ')';
        ctx.beginPath();
        ctx.arc(cxr, cyr, rr, 0, Math.PI * 2);
        ctx.stroke();
        /* every fourth ring gets tick marks, like a dial face */
        if (ri % 4 === 0) {
          ctx.beginPath();
          for (var ti = 0; ti < 72; ti++) {
            var ta = (ti / 72) * Math.PI * 2;
            var len = (ti % 6 === 0) ? rr * 0.022 : rr * 0.010;
            ctx.moveTo(cxr + Math.cos(ta) * rr, cyr + Math.sin(ta) * rr);
            ctx.lineTo(cxr + Math.cos(ta) * (rr + len), cyr + Math.sin(ta) * (rr + len));
          }
          ctx.stroke();
        }
      }
      return;
    }

    /* ── circuit — right-angled traces with nodes ─────── */
    if (this.type === 'circuit') {
      var rc = mulberry32(4242);
      var traces = Math.round(7 + d * 24);
      for (var ci = 0; ci < traces; ci++) {
        var px2 = rc() * w, py2 = rc() * h;
        var a2 = (0.045 + d * 0.075) * (0.5 + rc() * 0.7);
        ctx.strokeStyle = 'rgba(' + ink + ',' + a2 + ')';
        ctx.beginPath();
        ctx.moveTo(px2, py2);
        var legs = 3 + Math.floor(rc() * 3);
        for (var li = 0; li < legs; li++) {
          var dist = (0.06 + rc() * 0.16) * (w + h) * 0.5;
          if (li % 2 === 0) px2 += (rc() > 0.5 ? dist : -dist);
          else py2 += (rc() > 0.5 ? dist : -dist);
          ctx.lineTo(px2, py2);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px2, py2, 1.6 + rc() * 1.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      return;
    }

    /* ── topo — contour lines ─────────────────────────── */
    if (this.type === 'topo') {
      var tcx = w * 0.5, tcy = h * 0.5;
      var bands = Math.round(10 + d * 16);
      var spread = Math.max(w, h) * (0.045 + d * 0.02);
      for (var b = 0; b < bands; b++) {
        var br = spread * (b + 1);
        ctx.strokeStyle = 'rgba(' + ink + ',' + ((0.03 + d * 0.05) * (1 - b / (bands * 1.4))) + ')';
        ctx.beginPath();
        for (var a3 = 0; a3 <= Math.PI * 2 + 0.02; a3 += 0.1) {
          var wob = 1 + Math.sin(a3 * 3 + b * 0.55) * 0.07 + Math.cos(a3 * 5 - b * 0.9) * 0.04;
          var qx = tcx + Math.cos(a3) * br * wob * 1.4;
          var qy = tcy + Math.sin(a3) * br * wob;
          if (a3 === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
        }
        ctx.closePath();
        ctx.stroke();
      }
      return;
    }

    /* ── hud — crosshair deck with distance marks ─────── */
    if (this.type === 'hud') {
      var hx = w * 0.5, hy = h * 0.54;
      var arm = Math.min(w, h) * 0.46;
      var ha = 0.05 + d * 0.085;
      ctx.strokeStyle = 'rgba(' + ink + ',' + ha + ')';
      ctx.beginPath();
      ctx.moveTo(hx - arm, hy); ctx.lineTo(hx - arm * 0.3, hy);
      ctx.moveTo(hx + arm * 0.3, hy); ctx.lineTo(hx + arm, hy);
      ctx.moveTo(hx, hy - arm); ctx.lineTo(hx, hy - arm * 0.3);
      ctx.moveTo(hx, hy + arm * 0.3); ctx.lineTo(hx, hy + arm);
      ctx.stroke();

      /* range ladder down both sides */
      var rungs = Math.round(6 + d * 14);
      ctx.beginPath();
      for (var ri2 = 0; ri2 < rungs; ri2++) {
        var ly = hy - arm + (ri2 / rungs) * arm * 2;
        var lw2 = (ri2 % 5 === 0) ? 14 : 7;
        ctx.moveTo(hx - arm, ly); ctx.lineTo(hx - arm + lw2, ly);
        ctx.moveTo(hx + arm - lw2, ly); ctx.lineTo(hx + arm, ly);
      }
      ctx.stroke();

      /* corner brackets */
      var bw = Math.min(w, h) * 0.13;
      var pad = Math.min(w, h) * 0.06;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (ha * 1.5) + ')';
      [[pad, pad, 1, 1], [w - pad, pad, -1, 1], [pad, h - pad, 1, -1], [w - pad, h - pad, -1, -1]].forEach(function (c2) {
        ctx.beginPath();
        ctx.moveTo(c2[0], c2[1] + bw * c2[3]);
        ctx.lineTo(c2[0], c2[1]);
        ctx.lineTo(c2[0] + bw * c2[2], c2[1]);
        ctx.stroke();
      });
      return;
    }
  };

  Scene.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  };

  global.Scene = Scene;
})(window);
