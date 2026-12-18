/* library.js — saved variants + house presets, persisted in localStorage.
   Minis are LIVE orbs: each card owns a small canvas driven by the shared clock,
   and cards that scroll out of view rest themselves so the frame budget stays flat. */
(function (global) {
  'use strict';

  var KEY = 'jarvis.orb.theme.lab.v1';
  var PRESET_KEY = 'jarvis.orb.theme.lab.presets.v1';

  function uid() {
    return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function Library() {
    this.items = [];
    this.presetIds = [];
    this.listeners = [];
    this._load();
  }

  Library.prototype.on = function (fn) { this.listeners.push(fn); };
  Library.prototype.emit = function (kind, payload) {
    for (var i = 0; i < this.listeners.length; i++) this.listeners[i](kind, payload);
  };

  Library.prototype._load = function () {
    var presets = Config.presets().map(function (p) {
      p.id = 'preset-' + p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      p.preset = true;
      return p;
    });

    var savedStars = {};
    var savedPresets = {};
    var savedNames = {};
    try {
      var rawP = localStorage.getItem(PRESET_KEY);
      if (rawP) savedPresets = JSON.parse(rawP) || {};
    } catch (e) { savedPresets = {}; }
    /* savedPresets: { id: { starred, name } } — user edits applied to presets */

    this.items = presets.map(function (p) {
      var patch = savedPresets[p.id];
      if (patch) {
        if (patch.starred) p.starred = true;
        if (patch.name) p.name = patch.name;
      }
      savedStars[p.id] = p.starred;
      savedNames[p.id] = p.name;
      p.id = p.id;
      return p;
    });
    this.presetIds = this.items.map(function (p) { return p.id; });

    var saved = [];
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) saved = parsed;
      }
    } catch (e) { saved = []; }

    saved.forEach(function (v) {
      if (!v || typeof v !== 'object') return;
      var n = Config.normalize(v, 'Variant');
      n.id = typeof v.id === 'string' ? v.id : uid();
      n.preset = false;
      n.starred = v.starred === true;
      /* keep the saved state used for the still export */
      n.savedState = Config.STATE_NAMES[v.savedState] ? v.savedState : 'idle';
      this.items.push(n);
    }, this);

    if (!this.items.length) this.items = presets;
  };

  Library.prototype._persist = function () {
    var presetsPatch = {};
    for (var i = 0; i < this.items.length; i++) {
      var v = this.items[i];
      if (v.preset) presetsPatch[v.id] = { starred: !!v.starred, name: v.name };
    }
    var saved = this.items.filter(function (v) { return !v.preset; }).map(function (v) {
      var rec = Config.toPackRecord(v);
      rec.id = v.id;
      rec.starred = !!v.starred;
      rec.savedState = v.savedState || 'idle';
      return rec;
    });
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
      localStorage.setItem(PRESET_KEY, JSON.stringify(presetsPatch));
    } catch (e) {
      this.emit('storage-error', e);
    }
  };

  Library.prototype.all = function () { return this.items.slice(); };
  Library.prototype.get = function (id) {
    for (var i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i];
    return null;
  };
  Library.prototype.saved = function () {
    return this.items.filter(function (v) { return !v.preset; });
  };
  Library.prototype.starred = function () {
    return this.items.filter(function (v) { return v.starred; });
  };
  Library.prototype.count = function () { return this.items.length; };

  Library.prototype.add = function (variant, opts) {
    opts = opts || {};
    var rec = Config.normalize(variant, nextDefaultName(this.items));
    rec.id = uid();
    rec.preset = false;
    rec.starred = opts.starred === true;
    rec.savedState = opts.state || 'idle';
    this.items.push(rec);
    this._persist();
    this.emit('add', rec);
    return rec;
  };

  Library.prototype.update = function (id, mutator, silent) {
    var v = this.get(id);
    if (!v) return null;
    mutator(v);
    this._persist();
    if (!silent) this.emit('update', v);
    return v;
  };

  Library.prototype.toggleStar = function (id) {
    var v = this.get(id);
    if (!v) return null;
    v.starred = !v.starred;
    this._persist();
    this.emit('star', v);
    return v;
  };

  Library.prototype.rename = function (id, name) {
    var v = this.get(id);
    if (!v) return null;
    var clean = String(name || '').trim().slice(0, 42);
    if (!clean) return v;
    v.name = clean;
    this._persist();
    this.emit('update', v);
    return v;
  };

  Library.prototype.duplicate = function (id) {
    var v = this.get(id);
    if (!v) return null;
    var copy = Config.normalize(v, v.name + ' copy');
    copy.name = uniqueName(this.items, v.name + ' copy');
    copy.id = uid();
    copy.preset = false;
    copy.starred = false;
    copy.savedState = v.savedState || 'idle';
    this.items.push(copy);
    this._persist();
    this.emit('add', copy);
    return copy;
  };

  Library.prototype.remove = function (id) {
    var v = this.get(id);
    if (!v) return false;
    if (v.preset) {
      /* presets can be hidden, never destroyed — restore brings them back */
      this.items = this.items.filter(function (x) { return x.id !== id; });
      this._persist();
      this.emit('remove', v);
      return true;
    }
    this.items = this.items.filter(function (x) { return x.id !== id; });
    this._persist();
    this.emit('remove', v);
    return true;
  };

  Library.prototype.clearSaved = function () {
    var gone = this.saved().length;
    this.items = this.items.filter(function (v) { return v.preset; });
    this._persist();
    this.emit('reset', null);
    return gone;
  };

  Library.prototype.restorePresets = function () {
    var fresh = Config.presets().map(function (p) {
      p.id = 'preset-' + p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      p.preset = true;
      return p;
    });
    var existing = {};
    this.items.forEach(function (v) { if (v.preset) existing[v.id] = v; });
    var restored = fresh.map(function (p) {
      return existing[p.id] ? existing[p.id] : p;
    });
    var savedOnly = this.items.filter(function (v) { return !v.preset; });
    this.items = restored.concat(savedOnly);
    this._persist();
    this.emit('reset', null);
    return restored.length;
  };

  Library.prototype.importMany = function (records) {
    var added = [];
    for (var i = 0; i < records.length; i++) {
      var rec = Config.normalize(records[i], nextDefaultName(this.items));
      rec.id = uid();
      rec.preset = false;
      rec.starred = records[i].starred === true;
      rec.savedState = 'idle';
      this.items.push(rec);
      added.push(rec);
    }
    this._persist();
    this.emit('add', added);
    return added;
  };

  /* ── naming helpers ──────────────────────────────────────── */
  function nextDefaultName(items) {
    var n = 1;
    var names = {};
    items.forEach(function (v) { names[v.name.toLowerCase()] = true; });
    while (names[('variant ' + String(n).padStart(2, '0'))]) n++;
    return 'Variant ' + String(n).padStart(2, '0');
  }

  function uniqueName(items, base) {
    var names = {};
    items.forEach(function (v) { names[v.name.toLowerCase()] = true; });
    if (!names[base.toLowerCase()]) return base;
    var n = 2;
    while (names[(base + ' ' + n).toLowerCase()]) n++;
    return base + ' ' + n;
  }

  global.Library = Library;
  global.OrbLibrary = { uid: uid, nextDefaultName: nextDefaultName, uniqueName: uniqueName };
})(window);
