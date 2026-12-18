/* compare.js — two variants, both live, same state and scene. The decision surface. */
(function (global) {
  'use strict';

  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function Compare(lib, hooks) {
    this.lib = lib;
    this.hooks = hooks || {};
    this.state = 'idle';
    this.sync = true;
    this.scene = 'grid';
    this.picks = { a: null, b: null };
    this.guests = {};          // linked variants that are not in the library
    this.guestSeq = 0;
    this.orbs = { a: null, b: null };
    this.scenes = { a: null, b: null };
    this.states = { a: 'idle', b: 'idle' };
    this.autoTimer = null;
    this.autoIndex = 0;
    this._buildOrbs();
  }

  Compare.prototype._buildOrbs = function () {
    var self = this;
    ['a', 'b'].forEach(function (k) {
      var canvas = document.getElementById('cmpOrb' + k.toUpperCase());
      var bgHost = document.getElementById('cmpBg' + k.toUpperCase());
      if (!canvas || !bgHost) return;
      self.orbs[k] = new Orb(canvas, { scale: 0.62 });
      self.scenes[k] = new Scene(bgHost);
    });
  };

  /* only the compare screen clocks its two orbs */
  Compare.prototype.setActive = function (on) {
    ['a', 'b'].forEach(function (k) {
      var orb = this.orbs[k];
      if (!orb) return;
      if (on) orb.start(); else orb.stop();
    }, this);
  };

  Compare.prototype.mount = function () {
    /* autoselect the first two entries so Compare is never empty */
    var items = this.lib.all();
    if (!this.picks.a && items.length) this.picks.a = (this.lib.starred()[0] || items[0]).id;
    if (!this.picks.b && items.length > 1) {
      var starred = this.lib.starred();
      var candidate = starred[1] || items[1];
      this.picks.b = candidate.id;
    }
    this.refreshSelects();
    this.render();
  };

  /* the shared bar drives both orbs while synced; once unsynced, each side
     picks its own state from its own select */
  Compare.prototype.setSync = function (on) {
    this.sync = !!on;
    if (this.sync) {
      this.states.a = this.state;
      this.states.b = this.state;
    } else {
      /* start each side from the state they last shared */
      this.states.a = this.state;
      this.states.b = this.state;
    }
    this.render();
  };

  Compare.prototype.setStateFor = function (slot, state) {
    if (this.sync) return;
    this.states[slot] = state;
    this.render();
  };

  Compare.prototype.refreshStateSelects = function () {
    var keys = Config.STATE_KEYS;
    var self = this;
    ['a', 'b'].forEach(function (k) {
      var sel = document.getElementById('cmpState' + k.toUpperCase());
      if (!sel) return;
      sel.innerHTML = keys.map(function (s) {
        return '<option value="' + s + '"' + (self.states[k] === s ? ' selected' : '') + '>' +
          Config.STATE_NAMES[s] + '</option>';
      }).join('');
    });
  };

  Compare.prototype.lookup = function (id) {
    return this.lib.get(id) || this.guests[id] || null;
  };

  /* a linked variant that already lives in the library links to it */
  Compare.prototype.findInLibrary = function (v) {
    var rec = JSON.stringify(Config.toPackRecord(v));
    var all = this.lib.all();
    for (var i = 0; i < all.length; i++) {
      if (JSON.stringify(Config.toPackRecord(all[i])) === rec) return all[i].id;
    }
    return null;
  };

  Compare.prototype.addGuest = function (variant) {
    var id = 'guest-' + (++this.guestSeq);
    var v = Config.normalize(variant);
    v.preset = false;
    this.guests[id] = v;
    return id;
  };

  /* a pairing: two variants (library or linked), a motion state and a scene */
  Compare.prototype.setPair = function (a, b, state, scene) {
    this.guests = {};
    this.guestSeq = 0;
    this.picks.a = this.findInLibrary(a) || this.addGuest(a);
    this.picks.b = this.findInLibrary(b) || this.addGuest(b);
    this.state = Config.STATE_KEYS.indexOf(state) >= 0 ? state : 'idle';
    this.scene = scene === 'own' || Config.SCENES.indexOf(scene) >= 0 ? scene : 'grid';
    this.sync = true;
    this.refreshSelects();
    this.render();
  };

  Compare.prototype.refreshSelects = function () {
    var items = this.lib.all().slice();
    var self = this;
    Object.keys(this.guests).forEach(function (id) {
      var g = self.guests[id];
      if (self.picks.a === id || self.picks.b === id) items.push(g);
    });
    ['A', 'B'].forEach(function (k) {
      var sel = document.getElementById('cmpSel' + k);
      if (!sel) return;
      var current = this.picks[k.toLowerCase()];
      sel.innerHTML = '';
      /* guests are addressed by their own id, not by a library lookup */
      items.forEach(function (v) {
        var opt = document.createElement('option');
        var id = v.id || (function () {
          for (var gid in self.guests) if (self.guests[gid] === v) return gid;
          return v.name;
        })();
        opt.value = id;
        opt.textContent = (v.starred ? '★ ' : '') + v.name + (v.mode === 'evil' ? ' · EVIL' : '');
        if (id === current) opt.selected = true;
        sel.appendChild(opt);
      });
    }, this);
  };


  Compare.prototype.setPick = function (slot, id) {
    this.picks[slot] = id;
    this.render();
  };

  Compare.prototype.setState = function (state) {
    this.state = state;
    ['a', 'b'].forEach(function (k) {
      if (this.sync) this.states[k] = state;
    }, this);
    if (!this.sync) {
      /* unsynced: the other side keeps its own state */
    }
    this.render();
  };

  Compare.prototype.toggleSync = function () {
    this.sync = !this.sync;
    if (this.sync) { this.states.a = this.state; this.states.b = this.state; }
    return this.sync;
  };

  Compare.prototype.setScene = function (scene) {
    this.scene = scene;
    this.render();
  };

  Compare.prototype.randomPair = function () {
    var items = this.lib.all();
    if (items.length < 2) return false;
    var a = Math.floor(Math.random() * items.length);
    var b = Math.floor(Math.random() * (items.length - 1));
    if (b >= a) b++;
    this.picks.a = items[a].id;
    this.picks.b = items[b].id;
    this.refreshSelects();
    this.render();
    return true;
  };

  Compare.prototype.swap = function () {
    var t = this.picks.a;
    this.picks.a = this.picks.b;
    this.picks.b = t;
    this.refreshSelects();
    this.render();
  };

  Compare.prototype.render = function () {
    var self = this;
    ['a', 'b'].forEach(function (k) {
      var id = self.picks[k];
      var v = id ? self.lookup(id) : null;
      var orb = self.orbs[k], scene = self.scenes[k];
      var tag = document.getElementById('cmpTag' + k.toUpperCase());
      var meta = document.getElementById('cmpMeta' + k.toUpperCase());
      var starBtn = document.querySelector('[data-star="' + k + '"]');
      var slot = document.querySelector('.cmp-slot[data-slot="' + k + '"]');
      var sel = document.getElementById('cmpSel' + k.toUpperCase());

      if (sel && sel.value !== id && id) sel.value = id;

      if (!v) {
        if (orb) orb.setConfig(Config.houseDefault());
        if (meta) meta.innerHTML = '';
        return;
      }

      /* scene: shared, or each variant's own */
      var sceneType = self.scene === 'own' ? v.scene.type : self.scene;
      var sceneDensity = self.scene === 'own' ? v.scene.density : Math.max(v.scene.density, 0.45);
      if (scene) scene.set(sceneType, sceneDensity, v.mode);

      var view = Config.normalize(v);
      view.mode = v.mode;
      /* while synced the shared state wins; unsynced keeps the variant's own */
      var state = self.sync ? self.state : (self.states[k] || 'idle');
      if (orb) { orb.setConfig(view); orb.setState(state); }

      if (tag) {
        tag.textContent = v.mode === 'evil' ? 'EVIL' : 'NORMAL';
        tag.classList.toggle('tag-evil', v.mode === 'evil');
      }
      if (starBtn) {
        starBtn.setAttribute('aria-pressed', v.starred ? 'true' : 'false');
        starBtn.title = v.starred ? 'Unstar ' + v.name : 'Star ' + v.name;
      }
      if (slot) slot.classList.toggle('is-starred', !!v.starred);

      if (meta) {
        meta.innerHTML = [
          pill(CoreNames[v.core.style] + ' core'),
          pill(v.rings.count + ' ring' + (v.rings.count > 1 ? 's' : '')),
          pill(PatternNames[v.rings.pattern]),
          pill(CharNames[v.motion.character]),
          pill(SceneNames[v.scene.type]),
          v.preset ? pill('house preset') : pill('yours')
        ].join('');
      }
    });

    /* the state controls follow the sync toggle */
    var sharedSeg = document.getElementById('cmpStateSeg');
    if (sharedSeg) sharedSeg.classList.toggle('is-locked', !this.sync);
    $$('#cmpStateSeg button').forEach(function (b) {
      b.disabled = !self.sync;
      b.classList.toggle('is-active', self.sync && b.dataset.state === self.state);
    });
    ['a', 'b'].forEach(function (k) {
      var sel = document.getElementById('cmpState' + k.toUpperCase());
      if (!sel) return;
      sel.disabled = self.sync;
      if (sel.value !== self.states[k]) sel.value = self.states[k];
    });

    this.updateDiff();
    this.updateVerdict();
    if (this.hooks.onRender) this.hooks.onRender(this);
  };

  Compare.prototype.updateDiff = function () {
    var host = document.getElementById('cmpDiff');
    var rows = document.getElementById('cmpDiffRows');
    if (!host || !rows) return;
    var a = this.lookup(this.picks.a), b = this.lookup(this.picks.b);
    if (!a || !b || a.id === b.id) { host.hidden = true; rows.innerHTML = ''; return; }

    var html = [], same = 0;
    FIELD_LABELS.forEach(function (f) {
      var va = f[2](a), vb = f[2](b);
      if (va === vb) { same++; return; }
      html.push('<div class="diff-row"><span class="dname">' + esc(f[1]) + '</span>' +
        '<span class="dva">' + esc(va) + '</span><span class="darrow">≠</span>' +
        '<span class="dvb">' + esc(vb) + '</span></div>');
    });
    /* per-ring speed and direction are compared ring by ring */
    var n = Math.max(a.rings.count, b.rings.count);
    for (var i = 0; i < n; i++) {
      var pa = a.rings.perRing[i] || a.rings.perRing[0];
      var pb = b.rings.perRing[i] || b.rings.perRing[0];
      if (!pa || !pb) continue;
      if (pa.speed !== pb.speed) {
        html.push('<div class="diff-row"><span class="dname">Ring ' + (i + 1) + ' speed</span>' +
          '<span class="dva">' + Number(pa.speed).toFixed(2) + '×</span><span class="darrow">≠</span>' +
          '<span class="dvb">' + Number(pb.speed).toFixed(2) + '×</span></div>');
      }
      if (pa.direction !== pb.direction) {
        html.push('<div class="diff-row"><span class="dname">Ring ' + (i + 1) + ' direction</span>' +
          '<span class="dva">' + (pa.direction > 0 ? '↻' : '↺') + '</span><span class="darrow">≠</span>' +
          '<span class="dvb">' + (pb.direction > 0 ? '↻' : '↺') + '</span></div>');
      }
    }

    if (!html.length) {
      rows.innerHTML = '<p class="diff-same">Every parameter matches — only the names differ.</p>';
      host.hidden = false;
      return;
    }
    rows.innerHTML = html.join('');
    host.hidden = false;
  };

  Compare.prototype.updateVerdict = function () {
    var el = document.getElementById('cmpVerdict');
    if (!el) return;
    var a = this.lookup(this.picks.a), b = this.lookup(this.picks.b);
    if (!a || !b) {
      this.updateDiff();
      el.textContent = 'Pick two variants to begin. Both orbs are live — judge the motion, not the still.';
      return;
    }
    if (a.id === b.id) {
      el.textContent = 'Both sides hold "' + a.name + '". Pick a different variant on the right to make a real comparison.';
      return;
    }
    var stateName = Config.STATE_NAMES[this.sync ? this.state : 'idle'] || 'Idle';
    var bothStarred = a.starred && b.starred;
    var diff = [];
    if (a.mode !== b.mode) diff.push('different lighting');
    if (a.rings.pattern !== b.rings.pattern) diff.push('different arc patterns');
    if (a.core.style !== b.core.style) diff.push('different cores');
    if (a.motion.character !== b.motion.character) diff.push('different energy');
    var diffText = diff.length ? diff.join(', ') : 'same family, different settings';
    el.innerHTML = '<strong>' + esc(a.name) + '</strong> vs <strong>' + esc(b.name) + '</strong> — ' +
      esc(stateName) + ' state, ' + diffText + '. ' +
      (bothStarred ? 'Both are starred, so both ship in the pack.' : 'Star the one that wins and it goes into the pack.');
  };

  /* the exact fields that differ, with both values — the decisive read */
  var FIELD_LABELS = [
    ['mode', 'Lighting', function (v) { return v.mode === 'evil' ? 'EVIL' : 'NORMAL'; }],
    ['rings.count', 'Ring count', function (v) { return String(v.rings.count); }],
    ['rings.segments', 'Segments', function (v) { return String(v.rings.segments); }],
    ['rings.pattern', 'Arc pattern', function (v) { return PatternNames[v.rings.pattern]; }],
    ['rings.speed', 'Spin rate', function (v) { return Number(v.rings.speed).toFixed(2) + '×'; }],
    ['rings.direction', 'Spin direction', function (v) { return v.rings.direction > 0 ? 'clockwise' : 'counter-clockwise'; }],
    ['core.style', 'Core style', function (v) { return CoreNames[v.core.style]; }],
    ['core.size', 'Core size', function (v) { return Math.round(v.core.size * 100) + '%'; }],
    ['core.brightness', 'Core brightness', function (v) { return Math.round(v.core.brightness * 100) + '%'; }],
    ['glow.radius', 'Glow radius', function (v) { return Number(v.glow.radius).toFixed(2) + '×'; }],
    ['glow.intensity', 'Glow intensity', function (v) { return Math.round(v.glow.intensity * 100) + '%'; }],
    ['glow.edge', 'Lit-edge strength', function (v) { return Math.round(v.glow.edge * 100) + '%'; }],
    ['scene.type', 'Background', function (v) { return SceneNames[v.scene.type]; }],
    ['scene.density', 'Scene density', function (v) { return Math.round(v.scene.density * 100) + '%'; }],
    ['motion.character', 'Motion character', function (v) { return CharNames[v.motion.character]; }],
    ['motion.reduced', 'Reduced motion', function (v) { return v.motion.reduced ? 'on' : 'off'; }],
    ['motion.energy.idle', 'Idle energy', function (v) { return Number(v.motion.energy.idle).toFixed(2) + '×'; }],
    ['motion.energy.listening', 'Listening energy', function (v) { return Number(v.motion.energy.listening).toFixed(2) + '×'; }],
    ['motion.energy.thinking', 'Thinking energy', function (v) { return Number(v.motion.energy.thinking).toFixed(2) + '×'; }],
    ['motion.energy.speaking', 'Speaking energy', function (v) { return Number(v.motion.energy.speaking).toFixed(2) + '×'; }],
    ['motion.energy.working', 'Working energy', function (v) { return Number(v.motion.energy.working).toFixed(2) + '×'; }]
  ];

  /* ── shared auto-cycle, used by both Lab and Compare ─────── */
  var ORDER = ['idle', 'listening', 'thinking', 'speaking', 'working'];
  var DWELL = 3400;

  function AutoCycle(onState) {
    this.onState = onState;
    this.running = false;
    this.i = 0;
    this._timer = null;
  }
  AutoCycle.prototype.start = function (fromState) {
    var self = this;
    this.running = true;
    var idx = ORDER.indexOf(fromState || 'idle');
    this.i = idx >= 0 ? idx : 0;
    this.onState(ORDER[this.i]);
    this._tick();
  };
  AutoCycle.prototype._tick = function () {
    var self = this;
    if (!this.running) return;
    this._timer = setTimeout(function () {
      if (!self.running) return;
      self.i = (self.i + 1) % ORDER.length;
      self.onState(ORDER[self.i]);
      self._tick();
    }, DWELL);
  };
  AutoCycle.prototype.stop = function () {
    this.running = false;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
  };

  var CoreNames = Config.CORE_NAMES;
  var PatternNames = Config.PATTERN_NAMES;
  var CharNames = Config.CHARACTER_NAMES;
  var SceneNames = Config.SCENE_NAMES;

  function pill(text) { return '<span class="meta-pill">' + esc(text) + '</span>'; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  global.Compare = Compare;
  global.AutoCycle = AutoCycle;
  global.OrbNames = {
    core: CoreNames, pattern: PatternNames, character: CharNames, scene: SceneNames, esc: esc
  };
})(window);
