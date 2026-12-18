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
  var cardOrbs = [];
  var cardObserver = null;
  var busy = false;
  var scopeAll = false;

  /* ═══════════════ toasts ═══════════════ */
  function toast(msg, kind) {
    var host = $('toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (kind === 'err' ? ' is-err' : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(function () {
      el.classList.add('is-out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, kind === 'err' ? 5200 : 3200);
  }

  /* ═══════════════ mode ═══════════════ */
  function setMode(next, opts) {
    opts = opts || {};
    var prev = mode;
    mode = next === 'evil' ? 'evil' : 'normal';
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
    if (cmp) cmp.render();
  }

  /* ═══════════════ the orb on the stage ═══════════════ */
  var mainOrb, phoneOrb, mainScene, phoneScene;

  function applyOrb() {
    if (!mainOrb) return;
    mainOrb.setConfig(current);
    phoneOrb.setConfig(current);
    mainOrb.setState(state);
    phoneOrb.setState(state);

    mainScene.set(current.scene.type, current.scene.density, current.mode);
    phoneScene.set(current.scene.type, current.scene.density, current.mode);

    $$('#stageScenePills button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.scene === current.scene.type);
    });
    $('stageModeTag').textContent = current.mode === 'evil' ? 'EVIL' : 'NORMAL';
    $('stageModeTag').classList.toggle('tag-evil', current.mode === 'evil');
    $('stageName').textContent = currentId && lib.get(currentId) ? lib.get(currentId).name : (current.name || 'Untitled composition');
    $('phoneStateName').textContent = Config.STATE_NAMES[state] || 'Idle';
  }

  function setState(next) {
    state = next;
    $$('#stateSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.state === next);
    });
    $$('#cmpStateSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.state === next);
    });
    $('stateCopy').textContent = Config.STATE_COPY[next] || '';
    $('phoneStateName').textContent = Config.STATE_NAMES[next] || 'Idle';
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
        b.classList.toggle('is-active', String(val) === cmpVal);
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

    buildRingRows();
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
        b.classList.toggle('is-active', String(val) === bv);
      });
    });
    $$('select[data-bind="' + path + '"]').forEach(function (sel) { sel.value = getPath(current, path); });
    $$('.switch[data-bind="' + path + '"]').forEach(function (sw) {
      var on = !!getPath(current, path);
      sw.classList.toggle('is-on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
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

    renderLibBadge();
    $('cAll').textContent = String(items.length);
    $('cStar').textContent = String(starredCount);
    $('cNormal').textContent = String(items.filter(function (v) { return v.mode !== 'evil'; }).length);
    $('cEvil').textContent = String(items.filter(function (v) { return v.mode === 'evil'; }).length);

    $('libSub').textContent = savedCount
      ? items.length + ' variants · ' + savedCount + ' saved by you · ' + starredCount + ' starred'
      : items.length + ' house presets · nothing saved yet · ' + starredCount + ' starred';

    $('libHint').textContent = starredCount
      ? starredCount + ' starred — these are what the theme pack ships.'
      : 'Nothing starred yet: the pack will fall back to every variant.';

    /* tear down old minis */
    cardOrbs.forEach(function (o) { o.destroy(); });
    cardOrbs = [];
    if (cardObserver) { cardObserver.disconnect(); cardObserver = null; }

    var list = items.filter(function (v) {
      if (filter === 'starred') return v.starred;
      if (filter === 'normal') return v.mode !== 'evil';
      if (filter === 'evil') return v.mode === 'evil';
      return true;
    });

    grid.innerHTML = '';
    $('libEmpty').hidden = items.length > 0;
    list.forEach(function (v) {
      grid.appendChild(buildCard(v));
    });

    if (!list.length && items.length) {
      var note = document.createElement('div');
      note.className = 'empty';
      note.innerHTML = '<h3>Nothing matches that filter</h3><p>' +
        (filter === 'starred' ? 'You have not starred anything yet. Hit the star on a card to mark a favourite — starred variants are what the export ship.'
          : 'No variants in this lighting yet.') + '</p>';
      grid.appendChild(note);
    }

    observeCards();
  }

  function buildCard(v) {
    var card = document.createElement('article');
    card.className = 'card' + (v.starred ? ' is-starred' : '');
    card.dataset.id = v.id;

    var thumb = document.createElement('div');
    thumb.className = 'card-thumb';
    thumb.title = 'Load ' + v.name + ' into the lab';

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
    stateTag.textContent = 'idle · live';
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
      toast('Renamed to "' + clean + '".');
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
      if (currentId === v.id) { currentId = null; }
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
    card.appendChild(thumb);
    card.appendChild(body);

    /* live miniature */
    var scene = new Scene(bgHost);
    scene.set(v.scene.type, v.scene.density, v.mode);
    var orb = new Orb(canvas, { scale: 0.34, simple: true });
    orb.setConfig(Config.normalize(v));
    orb.setState('idle');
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

  /* only animate minis that are on screen */
  function observeCards() {
    if (!('IntersectionObserver' in window)) {
      cardOrbs.forEach(function (o) { o.start(); });
      return;
    }
    cardObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var card = entry.target;
        var orb = card._orb;
        if (!orb) return;
        if (entry.isIntersecting) orb.start(); else orb.stop();
      });
    }, { rootMargin: '120px' });
    $$('#libGrid .card').forEach(function (c) { cardObserver.observe(c); });
  }

  function loadVariant(id) {
    var v = lib.get(id);
    if (!v) return;
    current = Config.normalize(v);
    currentId = v.id;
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
    if (next === 'compare') { cmp.refreshSelects(); cmp.mount(); }
    if (next === 'export') refreshExportList();

    /* minis only burn frames while the library is up */
    if (next !== 'library') {
      cardOrbs.forEach(function (o) { o.stop(); });
    } else {
      observeCards();
    }
  }

  /* ═══════════════ export screen ═══════════════ */
  /* scopeAll is an explicit override: once Sam flips it on, the pack ships the
     whole library whether or not anything is starred. The fallback below only
     applies to the default "starred" scope. */
  function packSelection() {
    return scopeAll ? lib.all() : lib.starred();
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

    $('scopeLabel').textContent = scopeAll ? 'Every variant' : 'Starred only';
    $('scopeSwitch').classList.toggle('is-on', scopeAll);
    $('scopeSwitch').setAttribute('aria-checked', scopeAll ? 'true' : 'false');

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
      return;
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
        '</span>';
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
    Exporter.downloadStills(sel, states, function (v, done, idx) {
      if (done) {
        busy = false;
        toast('All stills exported (' + sel.length + ' PNGs, one per variant).');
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
  function saveCurrent(nameInput) {
    var typed = (nameInput && nameInput.value || '').trim();
    var base = typed || current.name || OrbLibrary.nextDefaultName(lib.all());
    var unique = OrbLibrary.uniqueName(lib.all(), base);
    var v = lib.add(current, { starred: false, state: state });
    lib.rename(v.id, unique);
    v.name = unique;
    currentId = v.id;
    current.name = unique;
    if (nameInput) nameInput.value = '';
    applyOrb();
    renderLibrary();
    refreshExportList();
    if (cmp) { cmp.refreshSelects(); cmp.render(); }
    toast('Saved as "' + unique + '". It is in the library now.');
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
        setPath(current, path, !cur);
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
        current.rings.perRing[i].speed = Math.max(0.2, Math.min(3, parseFloat(t.value) || 1));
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
      current.rings.perRing[i].direction *= -1;
      applyOrb();
      buildRingRows();
      toast('Ring ' + (i + 1) + ' now spins ' + (current.rings.perRing[i].direction === 1 ? 'clockwise' : 'counter-clockwise') + '.');
    });

    /* ── group collapse ── */
    $$('.group-head').forEach(function (h) {
      h.addEventListener('click', function () {
        var g = h.parentNode;
        var collapsed = g.getAttribute('data-collapsed') === 'true';
        g.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
        h.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
        h.querySelector('.group-chev').textContent = collapsed ? '−' : '+';
      });
    });

    /* ── reset ── */
    $('resetBtn').addEventListener('click', function () {
      current = Config.houseDefault();
      currentId = null;
      refreshControlReadouts();
      mode = current.mode;
      document.documentElement.setAttribute('data-mode', mode);
      $('modeLabel').textContent = 'NORMAL';
      $('brandSub').textContent = 'NORMAL LIGHT';
      $('modeSwitch').setAttribute('aria-pressed', 'false');
      if (brandOrb) brandOrb.setConfig(Config.houseDefault());
      applyOrb();
      refreshExportList();
      if (cmp) cmp.render();
      toast('House default restored — navy and cyan, standard reactor.');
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
      var on = cmp.toggleSync();
      $('syncSwitch').classList.toggle('is-on', on);
      $('syncSwitch').setAttribute('aria-checked', on ? 'true' : 'false');
      cmp.render();
      toast(on ? 'State sync on — both orbs run the same motion state.' : 'State sync off — each side keeps its own state.');
    });
    $('syncSwitch').addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.click(); }
    });
    $('cmpSwap').addEventListener('click', function () {
      cmp.swap();
      toast('Sides swapped.');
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
    $('dlStills').addEventListener('click', doExportStills);

    /* import */
    var drop = $('dropZone');
    var fileInput = $('importFile');
    drop.addEventListener('click', function () { fileInput.click(); });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleImport(fileInput.files[0]);
      fileInput.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleImport(f);
    });

    /* keyboard: 1-5 states, N/E mode */
    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      var map = { '1': 'idle', '2': 'listening', '3': 'thinking', '4': 'speaking', '5': 'working' };
      if (map[e.key]) { stopAuto(); setState(map[e.key]); }
      else if (e.key.toLowerCase() === 'e') setMode(mode === 'evil' ? 'normal' : 'evil');
      else if (e.key.toLowerCase() === 'n') setMode('normal');
    });

    /* library persistence errors surface honestly */
    lib.on(function (kind, payload) {
      if (kind === 'storage-error') {
        toast('Saved variants could not be written to localStorage — this browser is blocking storage.', 'err');
      }
    });
  }

  function stopAuto() {
    if (auto) { auto.stop(); auto = null; }
    var b = $('autoBtn');
    if (b) { b.classList.remove('is-on'); b.setAttribute('aria-pressed', 'false'); }
  }

  /* ═══════════════ boot ═══════════════ */
  function boot() {
    mainOrb = new Orb($('mainOrb'), { scale: 1, bottomPad: 84, topPad: 44 });
    phoneOrb = new Orb($('phoneOrb'), { scale: 0.42, simple: false });
    mainScene = new Scene($('stageBg'));
    phoneScene = new Scene($('phoneBg'));

    mainOrb.start();
    phoneOrb.start();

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

    current = Config.houseDefault();
    refreshControlReadouts();
    applyOrb();
    setState('idle');
    switchView('lab');
    cmp.mount();
    refreshExportList();

    /* first-run nicety: if nothing is starred, say it plainly on the export screen */
    if (!lib.starred().length) {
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
