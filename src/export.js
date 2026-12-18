/* export.js — the point of the whole lab.
   Serialises starred variants into a self-describing theme pack, downloads stills,
   and validates imports hard (a bad file is rejected whole, never half-loaded). */
(function (global) {
  'use strict';

  var FILE_NAME = 'jarvis-orb-theme-pack.json';

  function humanDate(d) {
    return d.toISOString().replace('T', ' ').slice(0, 16) + 'Z';
  }

  function buildPack(variants, source) {
    var now = new Date();
    var pack = {
      _about: {
        what: 'JARVIS ORB THEME PACK',
        purpose: 'A machine-readable set of orb variants exported from JARVIS ORB THEME LAB for import into JARVIS as the production reactor theme.',
        generator: 'JARVIS ORB THEME LAB',
        format: 'jarvis-orb-theme-pack',
        formatVersion: 1,
        exportedAt: now.toISOString(),
        exportedAtReadable: humanDate(now),
        source: source,
        selection: source === 'the full library, because nothing was starred'
          ? 'the full library, because nothing was starred at export time'
          : (source === 'starred favourites only'
            ? 'starred favourites only — Sam\u2019s picks'
            : source),
        fieldGuide: {
          'name': 'string · the label Sam gave this variant',
          'mode': '"normal" | "evil" · NORMAL is cyan-on-navy; EVIL is red-on-black',
          'rings.count': 'integer 1–4 · how many concentric segmented rings',
          'rings.segments': 'integer 6–96 · segment resolution of every ring',
          'rings.pattern': '"full" | "broken" | "tickscale" | "double"',
          'rings.speed': 'number 0.2–3 · global spin multiplier',
          'rings.direction': '1 = clockwise, -1 = counter-clockwise',
          'rings.perRing': 'array (length ≥ rings.count) of { speed: 0.2–3, direction: 1|-1 } — per-ring override, index 0 is the outermost ring',
          'core.style': '"solid" | "reactor" | "pulsing" | "point"',
          'core.size': 'number 0.15–1 · core radius as a fraction of the ring assembly',
          'core.brightness': 'number 0.15–0.85 · HARD CEILING 0.85 of full white; never above',
          'glow.radius': 'number 0.3–2 · bloom reach around the core',
          'glow.intensity': 'number 0–1 · bloom strength',
          'glow.edge': 'number 0–1 · lit-edge strength on the rings',
          'scene.type': '"grid" | "hex" | "stars" | "plain"',
          'scene.density': 'number 0–1 · scene line/star density',
          'motion.character': '"calm" | "standard" | "alive" · scales every animation\'s energy',
          'motion.reduced': 'boolean · reduced-motion pose (near-still, every state still legible)',
          'motion.energy': 'object keyed idle/listening/thinking/speaking/working, each 0–2 · per-state energy, 1 is the locked kit',
          'rings.direction': '1 = clockwise, -1 = counter-clockwise · global spin direction',
          'rings.perRing': 'array of { speed 0.2–3, direction 1|-1 }, index 0 outermost · the per-ring override'
        },
        states: ['idle', 'listening', 'thinking', 'speaking', 'working']
      },
      count: variants.length,
      variants: variants.map(function (v) { return Config.toPackRecord(v); })
    };
    return pack;
  }

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    /* a browser that ignores `download` opens a tab instead — with target set
       that tab is separate and the lab keeps running */
    a.target = '_blank';
    a.rel = 'noopener';
    a.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.parentNode.removeChild(a);
    }, 1200);
  }

  function downloadPack(variants, source) {
    var pack = buildPack(variants, source);
    var text = JSON.stringify(pack, null, 2);
    download(new Blob([text], { type: 'application/json;charset=utf-8' }), FILE_NAME);
    return pack;
  }

  /* ── PNG stills ─────────────────────────────────────────────── */
  function canvasToBlob(cv, cb) {
    if (cv.toBlob) cv.toBlob(function (b) { cb(b); }, 'image/png');
    else {
      var data = cv.toDataURL('image/png').split(',')[1];
      var bin = atob(data), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      cb(new Blob([arr], { type: 'image/png' }));
    }
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'variant';
  }

  function stillCanvas(variant, state, size) {
    size = size || 1280;
    return OrbStill(variant, state, size, size);
  }

  function downloadStills(variants, states, onProgress, size) {
    var px = size || 1280;
    var i = 0;
    function next() {
      if (i >= variants.length) { onProgress && onProgress(null, true); return; }
      var v = variants[i];
      var st = states[i % states.length];
      var cv = stillCanvas(v, st, px);
      canvasToBlob(cv, function (blob) {
        if (!blob) {
          onProgress && onProgress(v, false, i, 'encode-failed');
        } else {
          download(blob, 'orb-' + slug(v.name) + '-' + st + '.png');
          onProgress && onProgress(v, false, i);
        }
        i++;
        /* stagger so browsers do not swallow concurrent downloads */
        setTimeout(next, 650);
      });
    }
    next();
  }

  /* ── contact sheet — every variant on one plate ─────────────── */
  function contactSheet(variants, states, cell) {
    cell = cell || 300;
    var cols = Math.min(4, Math.max(1, variants.length));
    var rows = Math.ceil(variants.length / cols);
    var pad = 18, label = 26;
    var cv = document.createElement('canvas');
    cv.width = cols * cell + pad * (cols + 1);
    cv.height = rows * (cell + label) + pad * (rows + 1);
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#081120';
    ctx.fillRect(0, 0, cv.width, cv.height);

    variants.forEach(function (v, i) {
      var cx = i % cols, cy = Math.floor(i / cols);
      var x = pad + cx * (cell + pad);
      var y = pad + cy * (cell + label + pad);
      var still = stillCanvas(v, states[i % states.length], cell);
      ctx.drawImage(still, x, y);
      ctx.strokeStyle = v.mode === 'evil' ? 'rgba(255,59,47,0.55)' : 'rgba(0,207,255,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      ctx.fillStyle = '#EAF4FF';
      ctx.font = '10px ui-monospace, Menlo, monospace';
      ctx.fillText(String(v.name).slice(0, Math.floor(cell / 7)), x + 2, y + cell + 16);
    });
    return cv;
  }

  function downloadSheet(variants, states) {
    var cv = contactSheet(variants, states, 300);
    canvasToBlob(cv, function (blob) {
      download(blob, 'jarvis-orb-stills.png');
    });
    return cv;
  }

  /* ── animated loop — a few seconds of the orb, as WebM ─────────
     Uses canvas.captureStream + MediaRecorder. Where the browser has no
     MediaRecorder the caller gets null and says so honestly. */
  function canRecord() {
    return typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      !!HTMLCanvasElement.prototype.captureStream;
  }

  function pickVideoType() {
    var types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < types.length; i++) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) return types[i];
    }
    return '';
  }

  function recordLoop(variant, state, seconds, px, onDone) {
    if (!canRecord()) return false;
    seconds = seconds || 4;
    px = px || 720;

    var out = document.createElement('canvas');
    out.width = px; out.height = px;
    var octx = out.getContext('2d');

    var work = document.createElement('canvas');
    work.width = px; work.height = px;
    var orb = new Orb(work, { scale: px / 900, bottomPad: px * 0.06, topPad: px * 0.05 });
    orb.w = px; orb.h = px; orb.dpr = 1;
    orb.ctx.setTransform(1, 0, 0, 1, 0, 0);
    orb.config = variant; orb.mode = variant.mode; orb.state = state;
    orb.spins = [0.7, 1.8, 2.9, 0.4];
    orb._reindex();

    var pal = Palette.get(variant.mode);
    var bg = document.createElement('canvas');
    bg.width = px; bg.height = px;
    var bctx = bg.getContext('2d');
    bctx.fillStyle = variant.mode === 'evil' ? '#050506' : '#0A1628';
    bctx.fillRect(0, 0, px, px);
    var g = bctx.createRadialGradient(px * 0.5, px * 0.52, 0, px * 0.5, px * 0.52, px * 0.68);
    g.addColorStop(0, 'rgba(' + pal.rgb + ',0.10)');
    g.addColorStop(0.52, 'rgba(' + pal.rgb + ',0.028)');
    g.addColorStop(1, 'rgba(' + pal.rgb + ',0)');
    bctx.fillStyle = g;
    bctx.fillRect(0, 0, px, px);

    var stream = out.captureStream(60);
    var type = pickVideoType();
    var rec;
    try {
      rec = type ? new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 })
        : new MediaRecorder(stream);
    } catch (e) { return false; }

    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      onDone(new Blob(chunks, { type: 'video/webm' }));
    };

    var t0 = 0;
    function frame(now) {
      if (!t0) t0 = now;
      var t = (now - t0) / 1000;
      orb.render(t, 0.016);
      octx.drawImage(bg, 0, 0);
      octx.drawImage(work, 0, 0);
      if (t < seconds) requestAnimationFrame(frame);
      else if (rec.state !== 'inactive') rec.stop();
    }

    rec.start();
    requestAnimationFrame(frame);
    return true;
  }

  /* ── import ─────────────────────────────────────────────────── */
  function parsePack(text) {
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { ok: false, errors: ['Not valid JSON: ' + e.message] };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, errors: ['The file is not a JSON object.'] };
    }
    var list = data.variants;
    if (!Array.isArray(list)) {
      return { ok: false, errors: ['No "variants" array found at the top level.'] };
    }
    if (!list.length) {
      return { ok: false, errors: ['The "variants" array is empty — nothing to import.'] };
    }
    if (list.length > 200) {
      return { ok: false, errors: ['That pack holds ' + list.length + ' variants; the lab takes up to 200 at once.'] };
    }

    var errors = [];
    var ok = [];
    list.forEach(function (raw, idx) {
      var res = Config.validate(raw);
      if (!res.ok) {
        res.errors.forEach(function (e) { errors.push('variant ' + (idx + 1) + ' — ' + e); });
      } else {
        ok.push(raw);
      }
    });

    if (errors.length) {
      return {
        ok: false,
        errors: errors.slice(0, 24),
        more: Math.max(0, errors.length - 24),
        aboutNote: data._about ? 'The file carries a _about header, but its variants failed validation.' : null
      };
    }
    return { ok: true, variants: ok, about: data._about || null };
  }

  global.Exporter = {
    FILE_NAME: FILE_NAME,
    buildPack: buildPack,
    downloadPack: downloadPack,
    downloadStills: downloadStills,
    stills: downloadStills,
    stillCanvas: stillCanvas,
    parsePack: parsePack,
    contactSheet: contactSheet,
    downloadSheet: downloadSheet,
    recordLoop: recordLoop,
    canRecord: canRecord,
    slug: slug,
    download: download
  };
})(window);
