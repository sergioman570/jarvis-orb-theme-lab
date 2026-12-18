/* app.js — wiring. Every control below lands on the live orb immediately. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var current = Config.houseDefault();     // the composition on the bench
  var currentId = null;                    // which library item it came from, if any
  var state = 'idle';
  var mode = 'normal';
  var view = 'lab';
  var lib = new Library();
  var cmp = null;
  var auto = null;
  var brandOrb = null;
  var filter = 'all';
  var searchQuery = '';
  var cardOrbs = [];
  var cardObserver = null;
  var busy = false;
  var scopeAll = false;
  var sortMode = 'default';
  var lightboxOrb = null;
  var lightboxOpen = false;
  var helpOpen = false;

  var dirty = false;
  var DRAFT_KEY = 'jarvis.orb.theme.lab.draft.v1';
  var undoStack = [];
  var redoStack = [];
  var UNDO_MAX = 80;
  var draftTimer = null;
  var perfChecked = false;

  /* ═══════════════ persistence: the bench draft ═══════════════ */
  function scheduleDraft() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      draftTimer = null;
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(Config.normalize(current)));
      } catch (e) { /* storage blocked: the lab still works, it just forgets */ }
    }, 400);
  }

  function readDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      var check = Config.validate(parsed);
      if (!check.ok) return null;
      return Config.normalize(parsed);
    } catch (e) { return null; }
  }

  /* ═══════════════ undo ═══════════════ */
  function updateUndoBtn() {
    var b = $('undoBtn');
    if (b) b.disabled = undoStack.length === 0;
    var r = $('redoBtn');
    if (r) r.disabled = redoStack.length === 0;
  }

  var lastUndoAt = 0, lastUndoPath = null;

  function pushUndo(path) {
    dirty = true;
    var now = Date.now();
    /* a drag is one gesture, not eighty edits */
    if (path && path === lastUndoPath && now - lastUndoAt < 700) { lastUndoAt = now; return; }
    undoStack.push(JSON.stringify(current));
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0;                 // a new change clears the redo trail
    lastUndoAt = now;
    lastUndoPath = path || null;
    updateUndoBtn();
  }

  function undo() {
    if (!undoStack.length) { toast('Nothing to undo.', 'err'); return; }
    lastUndoAt = 0; lastUndoPath = null;
    redoStack.push(JSON.stringify(current));
    if (redoStack.length > UNDO_MAX) redoStack.shift();
    var prev = JSON.parse(undoStack.pop());
    var keepName = current.name;
    current = Config.normalize(prev);
    current.name = keepName;
    adoptConfig(current, 'Undone.');
    updateUndoBtn();
  }

  function redo() {
    if (!redoStack.length) { toast('Nothing to redo.', 'err'); return; }
    var next = JSON.parse(redoStack.pop());
    undoStack.push(JSON.stringify(current));
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    var keepName = current.name;
    current = Config.normalize(next);
    current.name = keepName;
    adoptConfig(current, 'Redone.');
  }

  /* put a config on the bench and refresh everything that reads it */
  function adoptConfig(cfg, note) {
    current = cfg;
    dirty = false;
    mode = current.mode;
    document.documentElement.setAttribute('data-mode', mode);
    $('modeLabel').textContent = mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('brandSub').textContent = mode === 'evil' ? 'EVIL LIGHT' : 'NORMAL LIGHT';
    $('modeSwitch').setAttribute('aria-pressed', mode === 'evil' ? 'true' : 'false');
    $$('[data-bind="mode"] button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.val === mode);
    });
    if (brandOrb) {
      var bc = Config.houseDefault();
      bc.mode = mode;
      brandOrb.setConfig(bc);
    }
    refreshControlReadouts();
    applyOrb();
    refreshExportList();
    if (cmp) { cmp.refreshSelects(); cmp.render(); }
    scheduleDraft();
    if (note) toast(note);
  }

  /* ═══════════════ share link ═══════════════ */
  function encodeShare(variant) {
    var json = JSON.stringify(Config.toPackRecord(variant));
    return btoa(unescape(encodeURIComponent(json))).replace(/=+$/, '');
  }

  function readPairHash(body) {
    var parts = body.split('!');
    if (parts.length < 4) return { ok: false };
    var a = decodeVariant(parts[0]), b = decodeVariant(parts[1]);
    if (!a.ok || !b.ok) return { ok: false };
    var st = parts[2], sc = parts[3];
    if (Config.STATE_KEYS.indexOf(st) < 0) return { ok: false };
    if (Config.SCENES.indexOf(sc) < 0 && sc !== 'own') return { ok: false };
    return { ok: true, a: a.variant, b: b.variant, state: st, scene: sc };
  }

  function decodeShare(str) {
    try {
      var json = decodeURIComponent(escape(atob(str)));
      var parsed = JSON.parse(json);
      var res = Config.validate(parsed);
      if (!res.ok) return { ok: false, errors: res.errors };
      return { ok: true, variant: Config.normalize(parsed) };
    } catch (e) {
      return { ok: false, errors: ['The link could not be read: ' + e.message] };
    }
  }

  /* the same variant, as a URL-safe code, for a share link or a pairing */
  function encodeVariant(v) {
    var json = JSON.stringify(Config.toPackRecord(v));
    return btoa(unescape(encodeURIComponent(json))).replace(/=+$/, '');
  }
  function decodeVariant(code) {
    try {
      var json = decodeURIComponent(escape(atob(code)));
      var parsed = JSON.parse(json);
      var res = Config.validate(parsed);
      if (!res.ok) return { ok: false, errors: res.errors };
      return { ok: true, variant: Config.normalize(parsed) };
    } catch (e) {
      return { ok: false, errors: ['Could not be read: ' + e.message] };
    }
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) toast(okMsg); else toast('Could not reach the clipboard — the text is in the console.', 'err') || console.log(text);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }

  /* ═══════════════ toasts ═══════════════
     One at a time, in a queue: several short toasts never stack up over the
     stage. An error takes a little longer on screen. */
  var toastQueue = [];
  var toastBusy = false;

  function toast(msg, kind) {
    if (toastQueue.length > 5) toastQueue.shift();
    toastQueue.push({ msg: msg, kind: kind });
    if (!toastBusy) nextToast();
  }

  function nextToast() {
    var item = toastQueue.shift();
    if (!item) { toastBusy = false; return; }
    toastBusy = true;
    var host = $('toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (item.kind === 'err' ? ' is-err' : '');
    el.textContent = item.msg;
    host.innerHTML = '';
    host.appendChild(el);
    var linger = item.kind === 'err' ? 4800 : 3000;
    setTimeout(function () {
      el.classList.add('is-out');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        nextToast();
      }, 240);
    }, linger);
  }

  /* ═══════════════ mode ═══════════════ */
  function setMode(next, opts) {
    opts = opts || {};
    var prev = mode;
    mode = next === 'evil' ? 'evil' : 'normal';
    if (prev !== mode && !opts.silent && current) pushUndo('mode');
    document.documentElement.setAttribute('data-mode', mode);
    $('modeLabel').textContent = mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('brandSub').textContent = mode === 'evil' ? 'EVIL LIGHT' : 'NORMAL LIGHT';
    $('modeSwitch').setAttribute('aria-pressed', mode === 'evil' ? 'true' : 'false');

    $$('[data-bind="mode"] button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.val === mode);
    });

    /* the sweep: Sam sees the whole surface turn */
    if (!opts.silent) {
      var sw = $('sweep');
      sw.classList.remove('run');
      void sw.offsetWidth;
      sw.classList.add('run');
    }

    current.mode = mode;
    if (brandOrb) {
      var brandCfg = Config.houseDefault();
      brandCfg.mode = mode;
      brandOrb.setConfig(brandCfg);
    }
    applyOrb();
    if (prev !== mode && opts.announce !== false && !opts.silent) {
      toast(mode === 'evil' ? 'EVIL lighting — black and red across the whole lab.' : 'NORMAL lighting restored — cyan on navy.');
    }
    refreshExportList();
    scheduleDraft();
    if (cmp) cmp.render();
  }

  /* ═══════════════ the orb on the stage ═══════════════ */
  var mainOrb, phoneOrb, mainScene, phoneScene;
  var stripOrbs = [];

  function buildStateStrip() {
    $$('#stateStrip button').forEach(function (b) {
      var cv = b.querySelector('canvas');
      var orb = new Orb(cv, { scale: 0.2, simple: true, fit: true });
      orb.setState(b.dataset.strip);
      stripOrbs.push(orb);
      b.addEventListener('click', function () {
        stopAuto();
        setState(b.dataset.strip);
      });
    });
  }

  function applyOrb() {
    if (!mainOrb) return;
    mainOrb.setConfig(current);
    phoneOrb.setConfig(current);
    mainOrb.setState(state);
    phoneOrb.setState(state);

    mainScene.set(current.scene.type, current.scene.density, current.mode);
    phoneScene.set(current.scene.type, current.scene.density, current.mode);

    stripOrbs.forEach(function (o) { o.setConfig(current); });

    $$('#stageScenePills button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.scene === current.scene.type);
    });
    $('stageModeTag').textContent = current.mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('stageModeTag').classList.toggle('tag-evil', current.mode === 'evil');
    var baseName = currentId && lib.get(currentId) ? lib.get(currentId).name : (current.name || 'Untitled composition');
    var displayName = baseName + (dirty ? ' · edited' : '');
    $('stageName').textContent = displayName;
    $('phoneStateName').textContent = Config.STATE_NAMES[state] || 'Idle';

    if (lightboxOrb && lightboxOpen) {
      lightboxOrb.setConfig(current);
      lightboxOrb.setState(state);
      $('lightboxName').textContent = displayName;
      $('lightboxTag').textContent = current.mode === 'evil' ? 'EVIL' : 'NORMAL';
      $('lightboxTag').classList.toggle('tag-evil', current.mode === 'evil');
      $$('#lightboxStates button').forEach(function (x) {
        x.classList.toggle('is-active', x.dataset.state === state);
      });
    }
  }

  function setState(next) {
    state = next;
    $$('#stateSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.state === next);
      b.setAttribute('aria-pressed', b.dataset.state === next ? 'true' : 'false');
    });
    $$('#cmpStateSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.state === next);
    });
    $('stateCopy').textContent = Config.STATE_COPY[next] || '';
    $('phoneStateName').textContent = Config.STATE_NAMES[next] || 'Idle';
    $$('#stateStrip button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.strip === next);
    });
    mainOrb.setState(next);
    phoneOrb.setState(next);
    if (cmp) cmp.setState(next);
  }

  /* ═══════════════ control binding ═══════════════ */
  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj);
  }
  function setPath(obj, path, val) {
    var parts = path.split('.');
    var last = parts.pop();
    var target = parts.reduce(function (o, k) { return o[k]; }, obj);
    target[last] = val;
  }

  function fmtValue(path, val) {
    switch (path) {
      case 'rings.segments': return String(Math.round(val));
      case 'rings.speed': return Number(val).toFixed(2) + '×';
      case 'core.size': return Math.round(val * 100) + '%';
      case 'core.brightness': return Math.round(val * 100) + '%';
      case 'glow.radius': return Number(val).toFixed(2) + '×';
      case 'glow.intensity': return Math.round(val * 100) + '%';
      case 'glow.edge': return Math.round(val * 100) + '%';
      case 'scene.density': return Math.round(val * 100) + '%';
      default: return String(val);
    }
  }

  function paintRange(input) {
    var min = parseFloat(input.min), max = parseFloat(input.max), v = parseFloat(input.value);
    var pct = max === min ? 0 : ((v - min) / (max - min)) * 100;
    input.style.setProperty('--pct', pct + '%');
  }

  function refreshControlReadouts() {
    /* ranges: value from config, label updated, track painted */
    $$('input[type="range"][data-bind]').forEach(function (inp) {
      var path = inp.dataset.bind;
      var val = getPath(current, path);
      inp.value = val;
      paintRange(inp);
      var out = document.querySelector('[data-val="' + path + '"]');
      if (out) out.textContent = fmtValue(path, val);
    });

    /* segmented controls */
    $$('.seg[data-bind]').forEach(function (seg) {
      var path = seg.dataset.bind;
      var val = getPath(current, path);
      $$('button', seg).forEach(function (b) {
        var bv = b.dataset.val;
        var cmpVal = seg.dataset.kind === 'int' ? String(parseInt(bv, 10)) : bv;
        var on = String(val) === cmpVal;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });

    /* selects */
    $$('select[data-bind]').forEach(function (sel) {
      sel.value = getPath(current, sel.dataset.bind);
    });

    /* switches */
    $$('.switch[data-bind]').forEach(function (sw) {
      var on = !!getPath(current, sw.dataset.bind);
      sw.classList.toggle('is-on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    });

    /* the pattern + scene swatch grids are radio groups, not <select>s */
    $$('#patternGrid button').forEach(function (b) {
      var on = b.dataset.val === current.rings.pattern;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    var patternField = $('pattern');
    if (patternField) patternField.value = current.rings.pattern;
    $$('#sceneGrid button').forEach(function (b) {
      var on = b.dataset.val === current.scene.type;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });

    buildRingRows();
    syncStateSliders();
  }

  function buildStateSliders() {
    var host = $('stateSliders');
    if (!host || host.children.length) return;
    host.innerHTML = '';
    Config.STATE_KEYS.forEach(function (k) {
      var row = document.createElement('div');
      row.className = 'state-row';
      row.innerHTML =
        '<label for="se-' + k + '">' + Config.STATE_NAMES[k] + '</label>' +
        '<input id="se-' + k + '" type="range" min="0" max="2" step="0.05" data-state-e="' + k + '" aria-label="' + Config.STATE_NAMES[k] + ' energy">' +
        '<span class="sval" data-sval="' + k + '">1.00×</span>';
      host.appendChild(row);
    });
  }

  function syncStateSliders() {
    buildStateSliders();
    Config.STATE_KEYS.forEach(function (k) {
      var inp = document.querySelector('[data-state-e="' + k + '"]');
      if (!inp) return;
      var val = current.motion.energy[k];
      inp.value = val;
      paintRange(inp);
      var out = document.querySelector('[data-sval="' + k + '"]');
      if (out) out.textContent = Number(val).toFixed(2) + '×';
    });
  }

  function setValue(path, raw, kind) {
    var val;
    if (kind === 'int') val = Math.round(parseFloat(raw));
    else if (kind === 'str' || kind === 'bool') val = raw;
    else val = parseFloat(raw);

    var lim = Config.LIMITS[path];
    if (lim) {
      var n = typeof val === 'number' ? val : parseFloat(val);
      val = Math.max(lim[0], Math.min(lim[1], isFinite(n) ? n : lim[0]));
    }
    if (path === 'core.brightness') val = Math.min(Config.BRIGHTNESS_CEILING, val);
    if (getPath(current, path) === val) return;
    pushUndo(path);
    setPath(current, path, val);

    /* rings.speed / rings.direction are the globals that seed every ring */
    if (path === 'rings.speed' || path === 'rings.direction') {
      for (var i = 0; i < 4; i++) {
        current.rings.perRing[i].speed = current.rings.speed;
        current.rings.perRing[i].direction = current.rings.direction;
      }
    }
    if (path === 'rings.count' || path === 'rings.segments') {
      /* perRing must stay long enough */
      while (current.rings.perRing.length < 4) {
        current.rings.perRing.push({ speed: current.rings.speed, direction: current.rings.direction });
      }
    }
    applyOrb();
    syncField(path);
    if (path === 'rings.speed' || path === 'rings.direction') { refreshControlReadouts(); }
    scheduleDraft();
  }

  /* update only the widgets bound to one path (keeps drag buttery) */
  function syncField(path) {
    $$('input[type="range"][data-bind="' + path + '"]').forEach(function (inp) {
      inp.value = getPath(current, path);
      paintRange(inp);
    });
    var out = document.querySelector('[data-val="' + path + '"]');
    if (out) out.textContent = fmtValue(path, getPath(current, path));
    $$('.seg[data-bind="' + path + '"]').forEach(function (seg) {
      var val = getPath(current, path);
      $$('button', seg).forEach(function (b) {
        var bv = seg.dataset.kind === 'int' ? String(parseInt(b.dataset.val, 10)) : b.dataset.val;
        var on = String(val) === bv;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
    $$('select[data-bind="' + path + '"]').forEach(function (sel) { sel.value = getPath(current, path); });
    $$('.switch[data-bind="' + path + '"]').forEach(function (sw) {
      var on = !!getPath(current, path);
      sw.classList.toggle('is-on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    if (path === 'rings.pattern') {
      $$('#patternGrid button').forEach(function (b) {
        var on = b.dataset.val === current.rings.pattern;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      var pf = $('pattern');
      if (pf) pf.value = current.rings.pattern;
    }
    if (path === 'scene.type') {
      $$('#sceneGrid button').forEach(function (b) {
        var on = b.dataset.val === current.scene.type;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
    }
  }

  /* ── per-ring rows ──────────────────────────────────────── */
  function buildRingRows() {
    var host = $('ringRows');
    if (!host) return;
    var count = current.rings.count;
    if (host.children.length !== 4) {
      host.innerHTML = '';
      for (var i = 0; i < 4; i++) {
        var row = document.createElement('div');
        row.className = 'ring-row';
        row.dataset.ring = String(i);
        row.innerHTML =
          '<span class="rname">R' + (i + 1) + '</span>' +
          '<input type="range" min="0.2" max="3" step="0.05" data-ring="' + i + '" aria-label="Ring ' + (i + 1) + ' speed">' +
          '<span class="rval" data-rval="' + i + '">1.00×</span>' +
          '<button class="dir-btn" data-rdir="' + i + '" title="Direction" aria-label="Ring ' + (i + 1) + ' direction"></button>';
        host.appendChild(row);
      }
    }
    $$('.ring-row', host).forEach(function (row) {
      var i = parseInt(row.dataset.ring, 10);
      var on = i < count;
      row.classList.toggle('is-off', !on);
      var pr = current.rings.perRing[i] || { speed: 1, direction: 1 };
      var inp = row.querySelector('input');
      inp.value = pr.speed;
      paintRange(inp);
      row.querySelector('[data-rval]').textContent = Number(pr.speed).toFixed(2) + '×';
      var dir = row.querySelector('[data-rdir]');
      dir.textContent = pr.direction === 1 ? '↻' : '↺';
      dir.classList.toggle('is-ccw', pr.direction === -1);
      dir.title = pr.direction === 1 ? 'Clockwise (click for counter-clockwise)' : 'Counter-clockwise (click for clockwise)';
    });
  }

  /* ═══════════════ library rendering ═══════════════ */
  /* The empty state is a whole-screen condition, not a grid child: it only shows
     when the gallery itself holds nothing. The badge is refreshed here too, so it
     is never stale after a reload or an import. */
  function renderLibBadge() {
    var badge = $('libCount');
    if (badge) badge.textContent = String(lib.count());
  }

  function renderLibrary() {
    var grid = $('libGrid');
    var items = lib.all();
    var starredCount = lib.starred().length;
    var savedCount = lib.saved().length;
    var q = searchQuery.trim().toLowerCase();

    /* the visible list is decided once, first: the hints and the grid read it */
    var list = items.filter(function (v) {
      if (filter === 'starred') return v.starred;
      if (filter === 'normal') return v.mode !== 'evil';
      if (filter === 'evil') return v.mode === 'evil';
      return true;
    });
    if (q) {
      list = list.filter(function (v) { return v.name.toLowerCase().indexOf(q) >= 0; });
    }
    list = sortVariants(list, sortMode);

    renderLibBadge();
    $('cAll').textContent = String(items.length);
    $('cStar').textContent = String(starredCount);
    $('cNormal').textContent = String(items.filter(function (v) { return v.mode !== 'evil'; }).length);
    $('cEvil').textContent = String(items.filter(function (v) { return v.mode === 'evil'; }).length);

    $('libSub').textContent = savedCount
      ? items.length + ' variants · ' + savedCount + ' saved by you · ' + starredCount + ' starred'
      : items.length + ' house presets · nothing saved yet · ' + starredCount + ' starred';

    $('libHint').textContent = q
      ? list.length + ' of ' + items.length + ' match “' + searchQuery.trim() + '”.' +
        (starredCount ? ' ' + starredCount + ' starred.' : '')
      : (starredCount
        ? starredCount + ' starred — these are what the theme pack ships.'
        : 'Nothing starred yet: the pack will fall back to every variant.');

    /* tear down old minis */
    cardOrbs.forEach(function (o) { o.destroy(); });
    cardOrbs = [];
    if (cardObserver) { cardObserver.disconnect(); cardObserver = null; }

    grid.innerHTML = '';
    $('libEmpty').hidden = items.length > 0;
    list.forEach(function (v) {
      grid.appendChild(buildCard(v));
    });

    if (!list.length && items.length) {
      var note = document.createElement('div');
      note.className = 'empty';
      var why = q ? 'No variant is called “' + esc(searchQuery.trim()) + '”.'
        : (filter === 'starred'
          ? 'You have not starred anything yet. Hit the star on a card to mark a favourite — starred variants are what the export ships.'
          : 'No variants in this lighting yet.');
      note.innerHTML = '<h3>Nothing matches</h3><p>' + why + '</p>';
      grid.appendChild(note);
    }

    observeCards();
  }

  var ENERGY_RANK = { calm: 0, standard: 1, alive: 2 };

  function sortVariants(list, mode) {
    var out = list.slice();
    switch (mode) {
      case 'name':
        out.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
        break;
      case 'starred':
        out.sort(function (a, b) {
          if (a.starred !== b.starred) return a.starred ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true });
        });
        break;
      case 'mode':
        out.sort(function (a, b) {
          if (a.mode !== b.mode) return a.mode === 'evil' ? 1 : -1;
          return a.name.localeCompare(b.name, undefined, { numeric: true });
        });
        break;
      case 'energy':
        out.sort(function (a, b) {
          var d = (ENERGY_RANK[b.motion.character] || 0) - (ENERGY_RANK[a.motion.character] || 0);
          if (d) return d;
          return b.rings.speed - a.rings.speed;
        });
        break;
      case 'newest':
        /* presets keep their order; saved variants (added later) come first */
        out.sort(function (a, b) {
          if (a.preset !== b.preset) return a.preset ? 1 : -1;
          return 0;
        });
        break;
      default:
        break;
    }
    return out;
  }

  function buildCard(v) {
    var card = document.createElement('article');
    card.className = 'card' + (v.starred ? ' is-starred' : '');
    card.dataset.id = v.id;

    var thumb = document.createElement('div');
    thumb.className = 'card-thumb';
    thumb.title = 'Load ' + v.name + ' into the lab';
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'button');
    thumb.setAttribute('aria-label', 'Load ' + v.name + ' into the lab');

    var bgHost = document.createElement('div');
    bgHost.className = 'card-bg';
    thumb.appendChild(bgHost);

    var canvas = document.createElement('canvas');
    thumb.appendChild(canvas);

    var modeTag = document.createElement('span');
    modeTag.className = 'card-mode' + (v.mode === 'evil' ? ' is-evil' : '');
    modeTag.textContent = v.mode === 'evil' ? 'EVIL' : 'NORMAL';
    thumb.appendChild(modeTag);

    var stateTag = document.createElement('span');
    stateTag.className = 'card-state';
    thumb.appendChild(stateTag);

    var body = document.createElement('div');
    body.className = 'card-body';

    var titleRow = document.createElement('div');
    titleRow.className = 'card-title';

    var nameInput = document.createElement('input');
    nameInput.className = 'card-name';
    nameInput.value = v.name;
    nameInput.setAttribute('aria-label', 'Rename ' + v.name);
    nameInput.maxLength = 42;
    nameInput.addEventListener('change', function () {
      var clean = nameInput.value.trim();
      if (!clean) { nameInput.value = v.name; return; }
      lib.rename(v.id, clean);
      if (currentId === v.id) current.name = clean;
      toast('Renamed to "' + clean + '".');
      applyOrb();
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });
    nameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
    });

    var star = document.createElement('button');
    star.className = 'star-btn';
    star.innerHTML = '★';
    star.setAttribute('aria-pressed', v.starred ? 'true' : 'false');
    star.title = v.starred ? 'Starred — ships in the pack' : 'Star this variant';
    star.setAttribute('aria-label', (v.starred ? 'Unstar ' : 'Star ') + v.name);
    star.addEventListener('click', function (e) {
      e.stopPropagation();
      var updated = lib.toggleStar(v.id);
      toast(updated.starred ? '"' + updated.name + '" starred — it ships in the pack.' : '"' + updated.name + '" unstarred.');
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });

    titleRow.appendChild(nameInput);
    titleRow.appendChild(star);

    var tagline = document.createElement('div');
    tagline.className = 'card-tagline';
    tagline.textContent = (v.preset ? 'House preset · ' : 'Saved · ') +
      OrbNames.pattern[v.rings.pattern] + ' · ' + OrbNames.character[v.motion.character];

    var actions = document.createElement('div');
    actions.className = 'card-actions';

    var loadBtn = iconBtn('LOAD', 'Load into the lab', function (e) {
      e.stopPropagation();
      loadVariant(v.id);
    });
    var dupBtn = iconBtn('DUP', 'Duplicate', function (e) {
      e.stopPropagation();
      var copy = lib.duplicate(v.id);
      toast('Duplicated as "' + copy.name + '".');
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });
    var compareBtn = iconBtn('VS', 'Compare this variant', function (e) {
      e.stopPropagation();
      sendToCompare(v.id);
    });
    var delBtn = iconBtn('DEL', v.preset ? 'Remove this preset from the gallery (restorable)' : 'Delete this variant', function (e) {
      e.stopPropagation();
      var name = v.name;
      lib.remove(v.id);
      toast(v.preset ? '"' + name + '" removed from the gallery. Restore House Presets brings it back.' : '"' + name + '" deleted.');
      if (currentId === v.id) { currentId = null; applyOrb(); }
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });
    delBtn.classList.add('danger');

    actions.appendChild(loadBtn);
    actions.appendChild(dupBtn);
    actions.appendChild(compareBtn);
    actions.appendChild(delBtn);

    body.appendChild(titleRow);
    body.appendChild(tagline);
    body.appendChild(actions);

    thumb.addEventListener('click', function () { loadVariant(v.id); });
    thumb.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); loadVariant(v.id); }
    });
    card.appendChild(thumb);
    card.appendChild(body);

    /* live miniature */
    var scene = new Scene(bgHost);
    scene.set(v.scene.type, v.scene.density, v.mode);
    var orb = new Orb(canvas, { scale: 0.34, simple: true });
    orb.setConfig(Config.normalize(v));
    /* the miniature shows the state the variant was saved in */
    var savedState = Config.STATE_NAMES[v.savedState] ? v.savedState : 'idle';
    orb.setState(savedState);
    stateTag.textContent = savedState + ' · live';
    orb.sceneRef = scene;
    cardOrbs.push(orb);
    card._orb = orb;
    return card;
  }

  function iconBtn(label, title, fn) {
    var b = document.createElement('button');
    b.className = 'icon-btn';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', fn);
    return b;
  }

  /* only animate minis that are on screen; on a slow machine they all become
     stills and every card says so */
  function markCardLive(card, live) {
    var tag = card.querySelector('.card-state');
    if (!tag) return;
    tag.textContent = (card._orb ? card._orb.state : 'idle') + (live ? ' · live' : ' · still');
  }

  function observeCards() {
    var slow = document.documentElement.getAttribute('data-perf') === 'low';
    if (slow) {
      cardOrbs.forEach(function (o) { o.stop(); o.draw(); });
      $$('#libGrid .card').forEach(function (c) { markCardLive(c, false); });
      return;
    }
    if (!('IntersectionObserver' in window)) {
      cardOrbs.forEach(function (o) { o.start(); });
      $$('#libGrid .card').forEach(function (c) { markCardLive(c, true); });
      return;
    }
    cardObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var card = entry.target;
        var orb = card._orb;
        if (!orb) return;
        if (entry.isIntersecting) orb.start(); else orb.stop();
        markCardLive(card, entry.isIntersecting);
      });
    }, { rootMargin: '120px' });
    $$('#libGrid .card').forEach(function (c) { cardObserver.observe(c); });
  }

  function loadVariant(id) {
    var v = lib.get(id);
    if (!v) return;
    current = Config.normalize(v);
    currentId = v.id;
    dirty = false;
    current.name = v.name;
    mode = current.mode;
    document.documentElement.setAttribute('data-mode', mode);
    $('modeLabel').textContent = mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('brandSub').textContent = mode === 'evil' ? 'EVIL LIGHT' : 'NORMAL LIGHT';
    $('modeSwitch').setAttribute('aria-pressed', mode === 'evil' ? 'true' : 'false');
    if (brandOrb) {
      var bc = Config.houseDefault();
      bc.mode = mode;
      brandOrb.setConfig(bc);
    }
    refreshControlReadouts();
    applyOrb();
    refreshExportList();
    switchView('lab');
    toast('"' + v.name + '" loaded on the bench.');
  }

  function sendToCompare(id) {
    if (!cmp.picks.a || !cmp.picks.b) cmp.picks.a = id;
    else if (cmp.picks.a === id) cmp.picks.b = cmp.picks.b;
    else cmp.picks.b = id;
    if (cmp.picks.a === cmp.picks.b) {
      /* keep sides distinct — drop to the other slot */
      var other = lib.all().filter(function (v) { return v.id !== id; })[0];
      cmp.picks.b = other ? other.id : id;
    }
    cmp.refreshSelects();
    cmp.render();
    switchView('compare');
  }

  /* ═══════════════ views ═══════════════ */
  function switchView(next) {
    view = next;
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + next); });
    $$('.tab').forEach(function (t) {
      t.classList.toggle('is-active', t.dataset.view === next);
      t.setAttribute('aria-selected', t.dataset.view === next ? 'true' : 'false');
    });

    if (next === 'library') renderLibrary();
    if (next === 'compare') { cmp.refreshSelects(); cmp.refreshStateSelects(); cmp.mount(); }
    if (next === 'export') refreshExportList();

    /* every orb burns frames only while its own screen is up */
    var onLab = next === 'lab';
    var onLibrary = next === 'library';
    var onCompare = next === 'compare';

    if (onLab) {
      mainOrb.start(); phoneOrb.start();
      stripOrbs.forEach(function (o) { o.start(); });
    } else {
      mainOrb.stop(); phoneOrb.stop();
      stripOrbs.forEach(function (o) { o.stop(); });
    }

    if (onLibrary) {
      observeCards();
    } else {
      cardOrbs.forEach(function (o) { o.stop(); });
    }

    cmp.setActive(onCompare);
  }

  /* ═══════════════ export screen ═══════════════ */
  /* scopeAll ships the whole library. In the default scope, starred variants
     ship; with nothing starred the pack falls back to the full library, and the
     _about header and the note below both say so. */
  function packSelection() {
    if (scopeAll) return lib.all();
    var starred = lib.starred();
    return starred.length ? starred : lib.all();
  }

  function refreshExportList() {
    renderLibBadge();
    var emptyEl = $('libEmpty');
    if (emptyEl) emptyEl.hidden = lib.count() > 0;
    var sel = packSelection();
    var starred = lib.starred();
    var fallback = !scopeAll && starred.length === 0;
    var host = $('exportList');
    if (!host) return;

    $('scopeLabel').textContent = scopeAll ? 'Whole library' : 'Starred only';
    $('scopeSwitch').classList.toggle('is-on', scopeAll);
    $('scopeSwitch').setAttribute('aria-checked', scopeAll ? 'true' : 'false');
    $('scopeSwitch').title = scopeAll
      ? 'Shipping every variant in the library — flip for starred only'
      : 'Shipping starred variants only — flip for the whole library';
    $('scopeSwitch').setAttribute('aria-label',
      'Ship the whole library instead of starred variants only');

    if (scopeAll) {
      $('scopeNote').textContent = 'Shipping all ' + sel.length + ' variants in the library (' + starred.length + ' starred).';
    } else if (fallback) {
      $('scopeNote').textContent = 'Nothing is starred, so the pack falls back to all ' + lib.count() + ' variants. The _about header records this.';
    } else {
      $('scopeNote').textContent = 'Shipping ' + sel.length + ' starred variant' + (sel.length === 1 ? '' : 's') + '. Flip the switch to ship the whole library instead.';
    }

    host.innerHTML = '';
    if (!sel.length) {
      host.innerHTML = '<p class="panel-note">The library is empty — restore the house presets or save a composition first.</p>';
    }
    sel.forEach(function (v, i) {
      var row = document.createElement('div');
      row.className = 'export-row';
      var col = v.mode === 'evil' ? '#FF3B2F' : '#00CFFF';
      var ringsCopy = v.rings.count + (v.rings.count === 1 ? ' ring' : ' rings');
      row.innerHTML =
        '<span class="swatch" style="--sc:' + col + '"></span>' +
        '<span><span class="ename">' + esc(v.name) + '</span>' +
        '<div class="espec">' + ringsCopy + ' · ' + OrbNames.pattern[v.rings.pattern].toLowerCase() +
        ' · ' + OrbNames.core[v.core.style].toLowerCase() + ' · ' + OrbNames.character[v.motion.character].toLowerCase() + '</div></span>' +
        '<span class="ebadges">' +
        '<span class="mini-tag' + (v.mode === 'evil' ? ' on' : '') + '">' + (v.mode === 'evil' ? 'EVIL' : 'NORMAL') + '</span>' +
        (v.starred ? '<span class="mini-tag on">★</span>' : '') +
        '</span>' +
        '<button class="clone" data-copy="' + i + '" title="Copy this variant as JSON">COPY</button>' +
        '<button class="clone" data-still="' + i + '" title="Download this variant as a PNG still">PNG</button>' +
        '<button class="clone" data-link="' + i + '" title="Copy a link that reopens this variant">LINK</button>';
      host.appendChild(row);
    });

    /* format sample */
    var sample = sel[0] ? Config.toPackRecord(sel[0]) : Config.toPackRecord(Config.houseDefault());
    var json = JSON.stringify({
      _about: { what: 'JARVIS ORB THEME PACK', format: 'jarvis-orb-theme-pack', formatVersion: 1 },
      count: sel.length,
      variants: [sample]
    }, null, 2);
    $('formatSample').innerHTML = esc(json)
      .replace(/&quot;_about&quot;/g, '<span class="k">&quot;_about&quot;</span>')
      .replace(/&quot;variants&quot;/g, '<span class="k">&quot;variants&quot;</span>')
      .replace(/&quot;count&quot;/g, '<span class="k">&quot;count&quot;</span>');
  }

  function doExportPack() {
    var sel = packSelection();
    if (!sel.length) { toast('Nothing to export — the library is empty.', 'err'); return; }
    var source = scopeAll ? 'every variant in the library'
      : (lib.starred().length ? 'starred favourites only' : 'the full library, because nothing was starred');
    Exporter.downloadPack(sel, source);
    toast('Theme pack exported — ' + sel.length + ' variant' + (sel.length === 1 ? '' : 's') + ' in ' + Exporter.FILE_NAME + '.');
  }

  function doExportStills() {
    var sel = packSelection();
    if (!sel.length) { toast('Nothing to export — the library is empty.', 'err'); return; }
    if (busy) { toast('Still export is already running.', 'err'); return; }
    busy = true;
    toast('Rendering ' + sel.length + ' still' + (sel.length === 1 ? '' : 's') + ' — your browser will ask where to save them.');
    var states = sel.map(function (v) { return v.savedState || 'idle'; });
    var stillSize = parseInt($('stillSize').value, 10) || 1280;
    Exporter.downloadStills(sel, states, function (v, done, idx, failure) {
      if (done) {
        busy = false;
        toast('All stills exported (' + sel.length + ' PNGs at ' + stillSize + '×' + stillSize + ', one per variant).');
      } else if (failure) {
        toast('Could not encode "' + v.name + '" as PNG.', 'err');
      }
      /* per-file toasts are skipped deliberately — browsers prompt per download */
    });
  }

  function handleImport(file) {
    var report = $('importReport');
    report.hidden = false;
    report.className = 'import-report';
    report.textContent = 'Reading ' + file.name + '…';

    var reader = new FileReader();
    reader.onload = function () {
      var res = Exporter.parsePack(String(reader.result));
      if (!res.ok) {
        report.className = 'import-report err';
        report.innerHTML = '<strong>Rejected — ' + esc(file.name) + '</strong>' +
          '<ul>' + res.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
          (res.more ? '<li>…and ' + res.more + ' more.</li>' : '') +
          '</ul><p style="margin-top:6px">Nothing was imported. Fix the file and try again.</p>';
        toast('Import rejected: ' + res.errors.length + ' problem' + (res.errors.length === 1 ? '' : 's') + ' in the file.', 'err');
        return;
      }
      var added = lib.importMany(res.variants);
      report.className = 'import-report ok';
      report.innerHTML = '<strong>Imported ' + added.length + ' variant' + (added.length === 1 ? '' : 's') + '.</strong>' +
        '<ul>' + added.slice(0, 12).map(function (v) { return '<li>' + esc(v.name) + '</li>'; }).join('') +
        (added.length > 12 ? '<li>…and ' + (added.length - 12) + ' more.</li>' : '') + '</ul>' +
        (res.about && res.about.exportedAt ? '<p style="margin-top:6px">Source pack exported ' + esc(res.about.exportedAt) + '.</p>' : '');
      toast('Imported ' + added.length + ' variant' + (added.length === 1 ? '' : 's') + ' into the library.');
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    };
    reader.onerror = function () {
      report.className = 'import-report err';
      report.textContent = 'Could not read that file from disk.';
      toast('Could not read that file.', 'err');
    };
    reader.readAsText(file);
  }

  /* ═══════════════ save ═══════════════ */
  function refreshNameHints() {
    var next = OrbLibrary.nextDefaultName(lib.all());
    ['benchName', 'libName', 'quickName'].forEach(function (id) {
      var inp = $(id);
      if (inp) inp.placeholder = next;
    });
  }

  function saveCurrent(nameInput, starred) {
    var typed = (nameInput && nameInput.value || '').trim();
    /* blank field = take the offered default name (Variant 01, Variant 02 …) */
    var base = typed || OrbLibrary.nextDefaultName(lib.all());
    var unique = OrbLibrary.uniqueName(lib.all(), base);
    var v = lib.add(current, { starred: !!starred, state: state });
    lib.rename(v.id, unique);
    v.name = unique;
    currentId = v.id;
    current.name = unique;
    dirty = false;
    if (nameInput) nameInput.value = '';
    applyOrb();
    refreshNameHints();
    renderLibrary();
    refreshExportList();
    if (cmp) { cmp.refreshSelects(); cmp.render(); }
    toast(starred ? 'Saved and starred "' + unique + '" — it ships in the pack.'
                  : 'Saved as "' + unique + '". It is in the library now.');
  }

  /* ═══════════════ wiring ═══════════════ */
  function wire() {
    /* ── top-level tabs ── */
    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchView(t.dataset.view); });
    });

    /* ── mode ── */
    $('modeSwitch').addEventListener('click', function () {
      setMode(mode === 'evil' ? 'normal' : 'evil');
    });
    $$('[data-bind="mode"] button').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.val); });
    });

    /* ── state switcher ── */
    $$('#stateSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        stopAuto();
        setState(b.dataset.state);
      });
    });

    /* ── auto cycle ── */
    $('autoBtn').addEventListener('click', function () {
      if (auto && auto.running) { stopAuto(); return; }
      auto = new AutoCycle(function (s) { setState(s); });
      auto.start(state);
      $('autoBtn').classList.add('is-on');
      $('autoBtn').setAttribute('aria-pressed', 'true');
      toast('Auto cycle running — all five states in sequence.');
    });

    /* ── scene pills on the stage ── */
    $$('#stageScenePills button').forEach(function (b) {
      b.addEventListener('click', function () {
        current.scene.type = b.dataset.scene;
        syncField('scene.type');
        applyOrb();
        buildRingRows();
      });
    });

    /* ── ranges ── */
    $$('input[type="range"][data-bind]').forEach(function (inp) {
      var path = inp.dataset.bind;
      inp.addEventListener('input', function () {
        setValue(path, inp.value, inp.dataset.kind);
        paintRange(inp);
      });
    });

    /* ── segmented controls ── */
    $$('.seg[data-bind]').forEach(function (seg) {
      var path = seg.dataset.bind;
      $$('button', seg).forEach(function (b) {
        b.addEventListener('click', function () {
          if (path === 'mode') { setMode(b.dataset.val); return; }
          var val = seg.dataset.kind === 'int' ? parseInt(b.dataset.val, 10) : b.dataset.val;
          setValue(path, val, seg.dataset.kind);
          if (path === 'rings.count') buildRingRows();
          if (path === 'motion.character' && !current.motion.character) current.motion.character = 'standard';
        });
      });
    });

    /* ── selects ── */
    $$('select[data-bind]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        setValue(sel.dataset.bind, sel.value, 'str');
      });
    });

    /* ── switches ── */
    $$('.switch[data-bind]').forEach(function (sw) {
      var path = sw.dataset.bind;
      var fire = function () {
        var cur = !!getPath(current, path);
        pushUndo(path);
        setPath(current, path, !cur);
        scheduleDraft();
        applyOrb();
        syncField(path);
        toast(path === 'motion.reduced'
          ? (!cur ? 'Reduced motion on — the theatre is stripped, every state stays legible.' : 'Reduced motion off — full theatre restored.')
          : 'Updated.');
      };
      sw.addEventListener('click', fire);
      sw.addEventListener('keydown', function (e) {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fire(); }
      });
    });

    /* ── per-ring controls (delegated) ── */
    $('ringRows').addEventListener('input', function (e) {
      var t = e.target;
      if (t.matches('input[data-ring]')) {
        var i = parseInt(t.dataset.ring, 10);
        var nextSpeed = Math.max(0.2, Math.min(3, parseFloat(t.value) || 1));
        if (current.rings.perRing[i].speed === nextSpeed) return;
        pushUndo('ring' + i + '.speed');
        current.rings.perRing[i].speed = nextSpeed;
        scheduleDraft();
        paintRange(t);
        var out = $('ringRows').querySelector('[data-rval="' + i + '"]');
        if (out) out.textContent = current.rings.perRing[i].speed.toFixed(2) + '×';
        applyOrb();
      }
    });
    $('ringRows').addEventListener('click', function (e) {
      var d = e.target.closest('[data-rdir]');
      if (!d) return;
      var i = parseInt(d.dataset.rdir, 10);
      pushUndo('ring' + i + '.direction');
      current.rings.perRing[i].direction *= -1;
      scheduleDraft();
      applyOrb();
      buildRingRows();
      toast('Ring ' + (i + 1) + ' now spins ' + (current.rings.perRing[i].direction === 1 ? 'clockwise' : 'counter-clockwise') + '.');
    });

    /* ── pattern swatch grid ── */
    $$('#patternGrid button').forEach(function (b) {
      b.addEventListener('click', function () {
        setValue('rings.pattern', b.dataset.val, 'str');
        syncField('rings.pattern');
      });
    });

    /* ── scene swatch grid (mirrors the stage pills) ── */
    $$('#sceneGrid button').forEach(function (b) {
      b.addEventListener('click', function () {
        setValue('scene.type', b.dataset.val, 'str');
        syncField('scene.type');
        applyOrb();
      });
    });

    /* ── randomise within the kit ── */
    $('randomBtn').addEventListener('click', function () { randomise(); });

    /* ── lightbox ── */
    $('lightboxBtn').addEventListener('click', openLightbox);
    $('lightboxClose').addEventListener('click', closeLightbox);
    $('lightbox').addEventListener('click', function (e) {
      if (e.target === $('lightbox')) closeLightbox();
    });
    $$('#lightboxStates button').forEach(function (b) {
      b.addEventListener('click', function () {
        setState(b.dataset.state);
        $$('#lightboxStates button').forEach(function (x) {
          x.classList.toggle('is-active', x === b);
        });
      });
    });

    /* ── library search ── */
    $('libSearch').addEventListener('input', function () {
      searchQuery = this.value || '';
      renderLibrary();
    });

    /* ── library sort ── */
    $('libSort').addEventListener('change', function () {
      sortMode = this.value;
      renderLibrary();
      toast('Sorted by ' + this.options[this.selectedIndex].text.toLowerCase() + '.');
    });

    /* ── save & star ── */
    $('saveStarBtn').addEventListener('click', function () {
      saveCurrent($('benchName'), true);
    });

    /* ── phone-frame preview toggle ── */
    $('phoneToggle').addEventListener('click', function () {
      var col = document.querySelector('.phone-col');
      var hidden = col.classList.toggle('is-hidden');
      this.setAttribute('aria-pressed', hidden ? 'false' : 'true');
      toast(hidden ? 'Phone preview hidden.' : 'Phone preview on — the same orb at phone size.');
    });

    /* ── undo ── */
    $('undoBtn').addEventListener('click', undo);
    $('redoBtn').addEventListener('click', redo);

    /* ── help ── */
    $('helpBtn').addEventListener('click', openHelp);
    $('helpClose').addEventListener('click', closeHelp);
    $('helpbox').addEventListener('click', function (e) {
      if (e.target === $('helpbox')) closeHelp();
    });

    /* ── share link ── */
    $('linkBtn').addEventListener('click', function () {
      var code = encodeShare(current);
      var base = location.href.split('#')[0];
      var url = base + '#v=' + code;
      history.replaceState(null, '', '#v=' + code);
      copyText(url, 'Link copied — it reopens this composition exactly.');
    });

    /* ── per-state energy ── */
    $('stateSliders').addEventListener('input', function (e) {
      var t = e.target;
      if (!t.matches('input[data-state-e]')) return;
      var k = t.dataset.stateE;
      var raw = parseFloat(t.value);
      var val = isFinite(raw) ? Math.max(0, Math.min(2, raw)) : 1;
      if (current.motion.energy[k] === val) return;
      pushUndo();
      current.motion.energy[k] = val;
      paintRange(t);
      var out = document.querySelector('[data-sval="' + k + '"]');
      if (out) out.textContent = val.toFixed(2) + '×';
      applyOrb();
      scheduleDraft();
    });
    $('stateSliders').addEventListener('change', function (e) {
      var t = e.target;
      if (!t.matches('input[data-state-e]')) return;
      toast(Config.STATE_NAMES[t.dataset.stateE] + ' energy ' +
        Number(current.motion.energy[t.dataset.stateE]).toFixed(2) + '× — ' +
        (current.motion.energy[t.dataset.stateE] === 1 ? 'the locked kit.' : 'a deliberate deviation.'));
    });

    /* ── group collapse ── */
    $$('.group-toggle').forEach(function (h) {
      h.addEventListener('click', function () {
        var g = h.parentNode.parentNode;
        var collapsed = g.getAttribute('data-collapsed') === 'true';
        g.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
        h.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
        h.querySelector('.group-chev').textContent = collapsed ? '−' : '+';
      });
    });

    /* ── reset one part of the kit, keep the rest ── */
    $$('.group-reset').forEach(function (b) {
      b.addEventListener('click', function () {
        var group = b.dataset.resetGroup;
        var name = b.closest('.group').querySelector('.group-toggle span').textContent;
        if (group === 'mode') { setMode('normal'); toast('Mode reset — NORMAL lighting.'); return; }
        var d = Config.houseDefault();
        var changed = 0;
        if (group === 'rings') {
          pushUndo('reset-rings');
          current.rings = Config.clone(d.rings);
          changed = 5;
        } else if (group === 'core') {
          pushUndo('reset-core');
          current.core = Config.clone(d.core);
          changed = 3;
        } else if (group === 'glow') {
          pushUndo('reset-glow');
          current.glow = Config.clone(d.glow);
          changed = 3;
        } else if (group === 'scene') {
          pushUndo('reset-scene');
          current.scene = Config.clone(d.scene);
          changed = 2;
        } else if (group === 'motion') {
          pushUndo('reset-motion');
          current.motion.character = d.motion.character;
          current.motion.reduced = d.motion.reduced;
          changed = 2;
        } else if (group === 'energy') {
          pushUndo('reset-energy');
          current.motion.energy = Config.clone(d.motion.energy);
          changed = 5;
        }
        refreshControlReadouts();
        applyOrb();
        scheduleDraft();
        refreshExportList();
        if (cmp) cmp.render();
        toast(name.trim() + ' reset to the house default' + (changed > 1 ? ' (' + changed + ' fields).' : '.'));
      });
    });

    /* ── reset ── */
    $('resetBtn').addEventListener('click', function () {
      pushUndo('reset');
      currentId = null;
      adoptConfig(Config.houseDefault(), 'House default restored — navy and cyan, standard reactor.');
    });

    /* ── save buttons ── */
    $('benchSave').addEventListener('click', function () { saveCurrent($('benchName')); });
    $('libSave').addEventListener('click', function () { saveCurrent($('libName')); });
    $('quickSave').addEventListener('click', function () { saveCurrent($('quickName')); });
    [$('benchName'), $('libName'), $('quickName')].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveCurrent(inp); }
      });
    });

    /* ── library toolbar ── */
    $$('.filters .chip').forEach(function (c) {
      c.addEventListener('click', function () {
        filter = c.dataset.filter;
        $$('.filters .chip').forEach(function (x) { x.classList.toggle('is-active', x === c); });
        renderLibrary();
      });
    });
    $('restorePresets').addEventListener('click', function () {
      var n = lib.restorePresets();
      toast('House presets restored (' + n + ' in the gallery).');
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });
    $('clearAll').addEventListener('click', function () {
      var n = lib.clearSaved();
      if (!n) { toast('No saved variants to clear — the house presets stay.', 'err'); return; }
      toast('Cleared ' + n + ' saved variant' + (n === 1 ? '' : 's') + '. Presets untouched.');
      renderLibrary();
      refreshExportList();
      if (cmp) { cmp.refreshSelects(); cmp.render(); }
    });
    $('emptyGoLab').addEventListener('click', function () {
      lib.restorePresets();
      renderLibrary();
      switchView('lab');
      toast('Presets restored — compose something and save it.');
    });

    /* ── compare ── */
    $('cmpSelA').addEventListener('change', function () { cmp.setPick('a', this.value); });
    $('cmpSelB').addEventListener('change', function () { cmp.setPick('b', this.value); });
    $$('#cmpStateSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#cmpStateSeg button').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        cmp.setState(b.dataset.state);
        stopAuto();
        setState(b.dataset.state);
      });
    });
    $$('#cmpSceneSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#cmpSceneSeg button').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        cmp.setScene(b.dataset.scene);
      });
    });
    $('syncSwitch').addEventListener('click', function () {
      var on = !cmp.sync;
      cmp.setSync(on);
      $('syncSwitch').classList.toggle('is-on', on);
      $('syncSwitch').setAttribute('aria-checked', on ? 'true' : 'false');
      toast(on ? 'State sync on — both orbs run the same motion state.'
                : 'State sync off — each side picks its own state below its name.');
    });
    ['A', 'B'].forEach(function (k) {
      $('cmpState' + k).addEventListener('change', function () {
        cmp.setStateFor(k.toLowerCase(), this.value);
        toast((k === 'A' ? 'Left' : 'Right') + ' side: ' + Config.STATE_NAMES[this.value] + '.');
      });
    });
    $('syncSwitch').addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.click(); }
    });
    $('cmpSwap').addEventListener('click', function () {
      cmp.swap();
      toast('Sides swapped.');
    });
    $('cmpLink').addEventListener('click', function () {
      var a = lib.get(cmp.picks.a), b = lib.get(cmp.picks.b);
      if (!a || !b) { toast('Pick two variants first — there is nothing to link.', 'err'); return; }
      var code = [encodeVariant(a), encodeVariant(b), cmp.state, cmp.scene].join('!');
      var url = location.href.split('#')[0] + '#c=' + code;
      history.replaceState(null, '', '#c=' + code);
      copyText(url, 'Pairing link copied — it reopens these two, this state, this scene.');
    });
    $('cmpRandom').addEventListener('click', function () {
      if (!cmp.randomPair()) { toast('Save two variants first — there is nothing to pair.', 'err'); return; }
      var a = lib.get(cmp.picks.a), b = lib.get(cmp.picks.b);
      toast('Paired "' + a.name + '" with "' + b.name + '".');
    });
    $('cmpStarBoth').addEventListener('click', function () {
      var a = lib.get(cmp.picks.a), b = lib.get(cmp.picks.b);
      var n = 0;
      [a, b].forEach(function (v) {
        if (v && !v.starred) { lib.toggleStar(v.id); n++; }
      });
      cmp.render();
      renderLibrary();
      refreshExportList();
      toast(n ? 'Starred ' + n + ' variant' + (n === 1 ? '' : 's') + ' — both ship in the pack.' : 'Both were already starred.');
    });
    $$('[data-star]').forEach(function (b) {
      b.addEventListener('click', function () {
        var slot = b.dataset.star;
        var id = cmp.picks[slot];
        if (!id) { toast('Nothing on that side to star.', 'err'); return; }
        var v = lib.toggleStar(id);
        cmp.render();
        renderLibrary();
        refreshExportList();
        toast(v.starred ? '"' + v.name + '" starred.' : '"' + v.name + '" unstarred.');
      });
    });
    $$('[data-load]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = cmp.picks[b.dataset.load];
        if (!id) { toast('Nothing on that side to open.', 'err'); return; }
        loadVariant(id);
      });
    });

    /* ── export: copy one variant's JSON, or take its still ── */
    $('exportList').addEventListener('click', function (e) {
      var still = e.target.closest('[data-still]');
      if (still) {
        var listS = packSelection();
        var vs = listS[parseInt(still.dataset.still, 10)];
        if (!vs) return;
        var px = parseInt($('stillSize').value, 10) || 1280;
        Exporter.stills([vs], [vs.savedState || 'idle'], function (v, done, idx, failure) {
          if (done) toast('"' + vs.name + '" exported as a ' + px + '×' + px + ' PNG (' + (vs.savedState || 'idle') + ' state).');
          else if (failure) toast('Could not encode "' + vs.name + '" as PNG.', 'err');
        }, px);
        return;
      }
      var linkBtn = e.target.closest('[data-link]');
      if (linkBtn) {
        var listL = packSelection();
        var vl = listL[parseInt(linkBtn.dataset.link, 10)];
        if (!vl) return;
        var url = location.href.split('#')[0] + '#v=' + encodeShare(vl);
        copyText(url, 'Link to "' + vl.name + '" copied — it reopens this variant exactly.');
        return;
      }
      var b = e.target.closest('[data-copy]');
      if (!b) return;
      var sel = packSelection();
      var v = sel[parseInt(b.dataset.copy, 10)];
      if (!v) return;
      copyText(JSON.stringify(Config.toPackRecord(v), null, 2), '"' + v.name + '" copied as JSON.');
    });

    /* ── export ── */
    $('scopeSwitch').addEventListener('click', function () {
      scopeAll = !scopeAll;
      refreshExportList();
      toast(scopeAll ? 'Pack scope: every variant in the library.' : 'Pack scope: starred only.');
    });
    $('scopeSwitch').addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.click(); }
    });
    $('dlPack').addEventListener('click', doExportPack);
    $('previewPackBtn').addEventListener('click', function () {
      var pre = $('packPreview');
      var open = !pre.hidden;
      if (open) {
        pre.hidden = true;
        this.setAttribute('aria-expanded', 'false');
        this.textContent = 'PREVIEW THE PACK JSON';
        return;
      }
      var sel = packSelection();
      if (!sel.length) { toast('Nothing to preview — the library is empty.', 'err'); return; }
      var source = scopeAll ? 'every variant in the library'
        : (lib.starred().length ? 'starred favourites only' : 'the full library, because nothing was starred');
      var pack = Exporter.buildPack(sel, source);
      pre.textContent = JSON.stringify(pack, null, 2);
      pre.hidden = false;
      this.setAttribute('aria-expanded', 'true');
      this.textContent = 'HIDE THE PACK JSON';
      pre.scrollTop = 0;
    });
    $('dlStills').addEventListener('click', doExportStills);
    $('dlLoop').addEventListener('click', function () {
      if (!Exporter.canRecord()) {
        toast('This browser cannot record canvas video — use Export stills instead.', 'err');
        return;
      }
      if (busy) { toast('A still export is already running.', 'err'); return; }
      busy = true;
      toast('Recording 4 seconds of "' + ($('stageName').textContent || 'this variant') + '"…');
      var ok = Exporter.recordLoop(current, state, 4, 720, function (blob) {
        busy = false;
        if (!blob || !blob.size) { toast('The recording came back empty — try once more.', 'err'); return; }
        Exporter.download(blob, 'orb-' + Exporter.slug(current.name) + '-' + state + '-loop.webm');
        toast('Loop exported — orb-' + Exporter.slug(current.name) + '-' + state + '-loop.webm.');
      });
      if (!ok) { busy = false; toast('This browser cannot record canvas video.', 'err'); }
    });
    $('dlSheet').addEventListener('click', function () {
      var sel = packSelection();
      if (!sel.length) { toast('Nothing to plate — the library is empty.', 'err'); return; }
      var states = sel.map(function (v) { return v.savedState || 'idle'; });
      Exporter.downloadSheet(sel, states);
      toast('Contact sheet made — ' + sel.length + ' variant' + (sel.length === 1 ? '' : 's') + ' in jarvis-orb-stills.png.');
    });

    /* import */
    var drop = $('dropZone');
    var fileInput = $('importFile');
    drop.addEventListener('click', function () { fileInput.click(); });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(fileInput.files || []);
      files.forEach(function (f, i) { setTimeout(function () { handleImport(f); }, i * 180); });
      fileInput.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (e) {
      var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      files.forEach(function (f, i) { setTimeout(function () { handleImport(f); }, i * 180); });
    });

    /* keyboard: 1-5 states, N/E mode */
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        var tg = (e.target.tagName || '').toLowerCase();
        if (tg === 'input' || tg === 'textarea') return;
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      var map = { '1': 'idle', '2': 'listening', '3': 'thinking', '4': 'speaking', '5': 'working' };
      if (map[e.key]) { stopAuto(); setState(map[e.key]); }
      else if (e.key === '?') openHelp();
      else if (e.key.toLowerCase() === 'e') setMode(mode === 'evil' ? 'normal' : 'evil');
      else if (e.key.toLowerCase() === 'n') setMode('normal');
      else if (e.key.toLowerCase() === 'r') randomise();
      else if (e.key === 'Escape') { if (helpOpen) closeHelp(); else closeLightbox(); }
      else if (e.key.toLowerCase() === 'f' && !lightboxOpen && !helpOpen) openLightbox();
      else if ((e.key === '[' || e.key === ']') && tag !== 'button') {
        e.preventDefault();
        stopAuto();
        var keys = Config.STATE_KEYS;
        var at = keys.indexOf(state);
        var step = e.key === ']' ? 1 : -1;
        setState(keys[(at + step + keys.length) % keys.length]);
      }
      else if (e.key === ' ' && tag !== 'button' && !lightboxOpen && !helpOpen) {
        e.preventDefault();
        $('autoBtn').click();
      }
    });

    /* a shared link can arrive after the lab is already open */
    window.addEventListener('hashchange', function () {
      if (location.hash.indexOf('#c=') === 0) {
        var pair = readPairHash(location.hash.slice(3));
        if (!pair.ok) { toast('That pairing link is not valid — the bench is untouched.', 'err'); return; }
        cmp.setPair(pair.a, pair.b, pair.state, pair.scene);
        setState(pair.state);
        switchView('compare');
        toast('Opened the shared pairing — ' + pair.a.name + ' vs ' + pair.b.name + '.');
        return;
      }
      if (location.hash.indexOf('#v=') !== 0) return;
      var dec = decodeShare(location.hash.slice(3));
      if (!dec.ok) {
        toast('That link is not a valid variant — the bench is untouched.', 'err');
        return;
      }
      dec.variant.preset = false;
      dec.variant.starred = false;
      dec.variant.name = dec.variant.name || 'Shared variant';
      currentId = null;
      adoptConfig(dec.variant, 'Opened the shared composition "' + dec.variant.name + '".');
    });

    /* library persistence errors surface honestly */
    lib.on(function (kind, payload) {
      if (kind === 'storage-error') {
        toast('Saved variants could not be written to localStorage — this browser is blocking storage.', 'err');
      }
    });
  }

  /* ═══════════════ randomise ═══════════════
     Picks inside the kit's own vocabulary — never an out-of-range value, never
     a broken combination. Bias is deliberate: it prefers legible compositions
     (enough segments, edges strong enough to see) over chaos. */
  function randomise() {
    var C = Config;
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
    function range(lo, hi) { return lo + Math.random() * (hi - lo); }
    function intRange(lo, hi) { return Math.round(range(lo, hi)); }

    var count = intRange(1, 4);
    var pattern = pick(C.PATTERNS);
    var segments;
    if (pattern === 'tickscale' || pattern === 'dots') segments = intRange(48, 96);
    else if (pattern === 'broken' || pattern === 'scatter') segments = intRange(18, 60);
    else segments = intRange(30, 90);

    var global = +(range(0.4, 1.8)).toFixed(2);
    var globalDir = Math.random() > 0.5 ? 1 : -1;
    var perRing = [];
    for (var i = 0; i < 4; i++) {
      perRing.push({
        speed: +(range(0.3, 2.2)).toFixed(2),
        direction: i === 0 ? globalDir : (Math.random() > 0.5 ? 1 : -1)
      });
    }
    perRing[0].speed = global;

    var next = {
      version: 1,
      name: 'Randomised',
      mode: current.mode,
      rings: {
        count: count, segments: segments, pattern: pattern,
        speed: global, direction: globalDir, perRing: perRing
      },
      core: {
        style: pick(C.CORE_STYLES),
        size: +range(0.24, 0.72).toFixed(2),
        brightness: +range(0.5, C.BRIGHTNESS_CEILING).toFixed(2)
      },
      glow: {
        radius: +range(0.6, 1.9).toFixed(2),
        intensity: +range(0.45, 1).toFixed(2),
        edge: +range(0.4, 1).toFixed(2)
      },
      scene: { type: pick(C.SCENES), density: +range(0.2, 0.95).toFixed(2) },
      motion: {
        character: pick(C.CHARACTERS),
        reduced: current.motion.reduced
      },
      starred: false,
      preset: false
    };

    pushUndo('randomise');
    current = C.normalize(next);
    currentId = null;
    refreshControlReadouts();
    applyOrb();
    refreshExportList();
    if (cmp) cmp.render();
    toast('Randomised inside the kit — ' + C.PATTERN_NAMES[pattern].toLowerCase() + ' rings, ' +
      C.CORE_NAMES[current.core.style].toLowerCase() + ' core.');
  }

  /* ═══════════════ help ═══════════════ */
  function openHelp() {
    helpOpen = true;
    $('helpbox').hidden = false;
  }
  function closeHelp() {
    helpOpen = false;
    $('helpbox').hidden = true;
  }

  /* ═══════════════ lightbox ═══════════════ */
  function openLightbox() {
    var box = $('lightbox');
    box.hidden = false;
    lightboxOpen = true;
    $('lightboxName').textContent = $('stageName').textContent;
    $('lightboxTag').textContent = current.mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('lightboxTag').classList.toggle('tag-evil', current.mode === 'evil');
    $$('#lightboxStates button').forEach(function (x) {
      x.classList.toggle('is-active', x.dataset.state === state);
    });
    if (!lightboxOrb) {
      lightboxOrb = new Orb($('lightboxOrb'), { scale: 1.4, bottomPad: 120 });
    }
    lightboxOrb.resize();
    lightboxOrb.setConfig(current);
    lightboxOrb.setState(state);
    lightboxOrb.start();
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    if (!lightboxOpen) return;
    var box = $('lightbox');
    box.hidden = true;
    lightboxOpen = false;
    if (lightboxOrb) lightboxOrb.stop();
    document.body.style.overflow = '';
  }

  function stopAuto() {
    if (auto) { auto.stop(); auto = null; }
    var b = $('autoBtn');
    if (b) { b.classList.remove('is-on'); b.setAttribute('aria-pressed', 'false'); }
  }

  /* ═══════════════ boot ═══════════════ */
  function boot() {
    mainOrb = new Orb($('mainOrb'), { scale: 1, bottomPad: 104, topPad: 34 });
    phoneOrb = new Orb($('phoneOrb'), { scale: 0.42, simple: false });
    mainScene = new Scene($('stageBg'));
    phoneScene = new Scene($('phoneBg'));

    mainOrb.start();
    phoneOrb.start();
    buildStateStrip();
    stripOrbs.forEach(function (o) { o.start(); });
    /* compare starts quiet; its screen wakes it */

    brandOrb = new Orb($('brandOrb'), { scale: 0.16, simple: true });
    brandOrb.setConfig(Config.houseDefault());
    brandOrb.setState('idle');
    brandOrb.start();

    cmp = new Compare(lib, {
      onRender: function () {
        /* nothing extra — Compare draws itself */
      }
    });

    wire();

    /* on a phone the stage already is the phone view; the frame opts in */
    if (window.innerWidth <= 640) {
      document.querySelector('.phone-col').classList.add('is-hidden');
      $('phoneToggle').setAttribute('aria-pressed', 'false');
    }

    /* boot order: share link, then the bench draft, then the locked kit */
    current = Config.houseDefault();
    var resumed = null;
    var bootedView = 'lab';
    var bootedPair = null;

    if (location.hash.indexOf('#c=') === 0) {
      var pair = readPairHash(location.hash.slice(3));
      if (pair.ok) {
        bootedPair = pair;
        current = Config.normalize(pair.a);
        currentId = null;
        mode = current.mode;
        resumed = 'Opened the shared pairing — ' + pair.a.name + ' vs ' + pair.b.name + '.';
        bootedView = 'compare';
      } else {
        toast('That pairing link is not valid — opened the house default instead.', 'err');
      }
    } else if (location.hash.indexOf('#v=') === 0) {
      var dec = decodeShare(location.hash.slice(3));
      if (dec.ok) {
        current = dec.variant;
        current.preset = false;
        resumed = 'Opened the shared composition "' + current.name + '".';
      } else {
        toast('That share link is not a valid variant — loaded the house default instead.', 'err');
      }
    } else {
      var draft = readDraft();
      if (draft) {
        current = draft;
        /* a resumed draft that is not the locked kit is marked as edited */
        dirty = JSON.stringify(Config.toPackRecord(draft)) !==
          JSON.stringify(Config.toPackRecord(Config.houseDefault()));
        resumed = dirty ? 'Resumed your last composition — it differs from the house default.'
                        : 'Resumed your last composition.';
      }
    }

    /* honour the system's reduced-motion wish on first run */
    if (!resumed && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.motion.reduced = true;
      resumed = 'Reduced motion is on — your system asks for it.';
    }

    mode = current.mode;
    document.documentElement.setAttribute('data-mode', mode);
    $('modeLabel').textContent = mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('brandSub').textContent = mode === 'evil' ? 'EVIL LIGHT' : 'NORMAL LIGHT';
    $('modeSwitch').setAttribute('aria-pressed', mode === 'evil' ? 'true' : 'false');
    $$('[data-bind="mode"] button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.val === mode);
    });
    if (brandOrb) {
      var bc = Config.houseDefault();
      bc.mode = mode;
      brandOrb.setConfig(bc);
    }

    /* if the clock reports slow frames, drop the renderers' pixel ratio once */
    setInterval(function () {
      if (perfChecked) return;
      if (OrbClock.count() === 0) return;
      if (OrbClock.cost() > 26) {
        perfChecked = true;
        document.documentElement.setAttribute('data-perf', 'low');
        if (view === 'library') { cardOrbs.forEach(function (o) { o.stop(); o.draw(); }); observeCards(); }
        toast('Slow frames — the library switched to still miniatures.');
      }
    }, 2500);

    updateUndoBtn();
    refreshNameHints();
    refreshControlReadouts();
    applyOrb();
    setState('idle');
    if (bootedPair) {
      /* the pairing carries its own state and scene */
      cmp.setPair(bootedPair.a, bootedPair.b, bootedPair.state, bootedPair.scene);
      setState(bootedPair.state);
    }
    switchView(bootedView);
    cmp.mount();
    refreshExportList();

    /* first-run nicety: if nothing is starred, say it plainly on the export screen */
    if (resumed) {
      toast(resumed);
    } else if (!lib.starred().length) {
      setTimeout(function () {
        toast('Lab is live. Compose, star your favourites, then export the pack.');
      }, 600);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
