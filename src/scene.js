/* scene.js — the background behind the orb: grid / hex / stars / plain.
   Painted once per resize or density change; it never animates, so it costs nothing per frame. */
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

    /* gentle floor glow so the orb has something to sit in */
    var g = ctx.createRadialGradient(w * 0.5, h * 0.56, 0, w * 0.5, h * 0.56, Math.max(w, h) * 0.62);
    g.addColorStop(0, 'rgba(' + ink + ',' + (0.085 + d * 0.05) + ')');
    g.addColorStop(0.45, 'rgba(' + ink + ',' + (0.028 + d * 0.018) + ')');
    g.addColorStop(1, 'rgba(' + ink + ',0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    if (this.type === 'plain') return;

    ctx.lineWidth = 1;

    if (this.type === 'grid') {
      var step = 58 - d * 42;                       // 58px at 0 · 16px at 1
      var a = 0.030 + d * 0.075;
      ctx.strokeStyle = 'rgba(' + ink + ',' + a + ')';
      ctx.beginPath();
      for (var x = (w * 0.5) % step; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
      for (var y = (h * 0.5) % step; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
      ctx.stroke();

      /* heavier every 5th line — the reactor deck feel */
      ctx.strokeStyle = 'rgba(' + ink + ',' + (a * 1.9) + ')';
      ctx.beginPath();
      for (var x2 = (w * 0.5) % (step * 5); x2 < w; x2 += step * 5) { ctx.moveTo(Math.round(x2) + 0.5, 0); ctx.lineTo(Math.round(x2) + 0.5, h); }
      for (var y2 = (h * 0.5) % (step * 5); y2 < h; y2 += step * 5) { ctx.moveTo(0, Math.round(y2) + 0.5); ctx.lineTo(w, Math.round(y2) + 0.5); }
      ctx.stroke();
      return;
    }

    if (this.type === 'hex') {
      var r = 62 - d * 42;                          // hex circumradius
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
    }
  };

  Scene.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  };

  global.Scene = Scene;
})(window);
