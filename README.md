# JARVIS ORB THEME LAB

A curation surface for the **ORB** — the reactor core at the centre of JARVIS. Compose orb variants from parts, score them against the five motion states, flip the whole lab between NORMAL and EVIL lighting, star your favourites, and export a machine-readable theme pack that the production system can import.

This is a design instrument, not the production orb. Nothing is fetched; everything is generated locally. No accounts, keys or credentials.

## Open it

No build step, no dependencies, no server required.

```bash
# option 1 — just open the file
open index.html

# option 2 — serve it (recommended, so downloads behave normally)
python3 -m http.server 8080
# then visit http://localhost:8080
```

## What is in here

| File | What it does |
| --- | --- |
| `index.html` | The four screens: Lab, Library, Compare, Export |
| `styles.css` | The locked kit (navy + cyan) and the EVIL restyle, driven by animatable CSS custom properties |
| `src/palette.js` | The only place colour is defined, per mode |
| `src/scene.js` | Background scenes: grid / hex / stars / plain, painted once per change |
| `src/config.js` | The variant parameter contract, defaults, strict validation, and the house presets |
| `src/orb.js` | The renderer: segmented rings, reactor core, all five motion states, one shared rAF loop |
| `src/library.js` | Saved variants and stars, persisted in `localStorage` |
| `src/compare.js` | Two live orbs side by side, state-synced |
| `src/export.js` | Theme pack serialisation, PNG stills, and import validation |
| `src/app.js` | Wiring: every control lands on the live orb immediately |

## The five motion states

Locked. Every variant must read correctly in all five, in both modes.

- **Idle** — slow breathing pulse
- **Listening** — the ring brightens, a fine ripple travels outward
- **Thinking** — arcs chase one another, an orbiting node
- **Speaking** — the core pulses as if with a voice
- **Working** — a steady spin with a progress arc on the outer rail

## The theme-pack format

Exported as `jarvis-orb-theme-pack.json`. Every starred variant is included; if nothing is starred the file falls back to the full library, and the `_about` header records which happened.

```json
{
  "_about": {
    "what": "JARVIS ORB THEME PACK",
    "format": "jarvis-orb-theme-pack",
    "formatVersion": 1,
    "exportedAt": "2026-01-01T00:00:00.000Z",
    "source": "starred favourites only",
    "selection": "starred favourites only — Sam's picks",
    "fieldGuide": { "core.brightness": "number 0.15–0.85 · HARD CEILING 0.85 of full white" },
    "states": ["idle", "listening", "thinking", "speaking", "working"]
  },
  "count": 1,
  "variants": [
    {
      "name": "House Default",
      "mode": "normal",
      "rings": {
        "count": 3,
        "segments": 48,
        "pattern": "broken",
        "speed": 1,
        "direction": 1,
        "perRing": [
          { "speed": 1, "direction": 1 },
          { "speed": 0.72, "direction": -1 },
          { "speed": 1.45, "direction": 1 }
        ]
      },
      "core": { "style": "reactor", "size": 0.45, "brightness": 0.72 },
      "glow": { "radius": 1, "intensity": 0.85, "edge": 0.7 },
      "scene": { "type": "grid", "density": 0.55 },
      "motion": {
        "character": "standard",
        "reduced": false,
        "energy": { "idle": 1, "listening": 1, "thinking": 1, "speaking": 1, "working": 1 }
      }
    }
  ]
}
```

| Field | Values |
| --- | --- |
| `mode` | `normal` (cyan on navy) · `evil` (red on black) |
| `rings.count` | integer 1–4 |
| `rings.segments` | integer 6–96 |
| `rings.pattern` | `full` · `broken` · `tickscale` · `double` · `scatter` · `dots` · `sweep` |
| `rings.speed` | number 0.2–3 |
| `rings.direction` | `1` clockwise · `-1` counter-clockwise |
| `rings.perRing` | array (length ≥ `rings.count`) of `{ speed, direction }`, index 0 outermost |
| `core.style` | `solid` · `reactor` · `pulsing` · `point` · `twin` · `caged` · `sun` · `void` · `fracture` |
| `core.size` | number 0.15–1 |
| `core.brightness` | number 0.15–0.85 — **hard ceiling, never above 85% of full white** |
| `glow.radius` | number 0.3–2 |
| `glow.intensity` | number 0–1 |
| `glow.edge` | number 0–1 |
| `scene.type` | `grid` · `hex` · `stars` · `rings` · `circuit` · `topo` · `hud` · `plain` · `void` |
| `scene.density` | number 0–1 |
| `motion.character` | `calm` · `standard` · `alive` |
| `motion.reduced` | boolean |
| `motion.energy` | object, optional, keyed by the five states, each number 0–2 — how much of a voice each state gets. `1` is the locked kit |

Two additions to the base shape, both optional on import:

- `rings.perRing` — the only way to express per-ring rotation, which "rotation speed + direction per ring" requires.
- `motion.energy` — per-state energy. The five states are locked; this scales the amplitude of each one individually (0 = still, 2 = double). A pack without it imports cleanly at 1 for every state.

Everything else matches the specified shape exactly. The lab's own bookkeeping (`starred`, `preset`, the saved state used for stills) never leaves the browser — a pack carries parameters only.

Import validates every field against these ranges. A malformed file is rejected whole, with every problem listed — never a silent half-load.

## What the lab does

- **The Stage** — the orb is alive the moment the page opens, in all five motion states and both lighting modes. The state strip under it shows the same variant in all five states at once. **PHONE** toggles the phone-frame preview (hidden by default below 640px, where the stage already is the phone view). The scene pills switch between nine background families.
- **The Parts Bench** — rings (1–4, 6–96 segments, seven arc patterns, per-ring speed and direction), nine core styles, glow, scene, motion character, reduced motion, per-state energy and mode. Every group has its own reset. **UNDO** (⌘Z) walks back, and the bench draft resumes on reload.
- **The Variant Library** — 30 house presets and everything you save, each a live miniature, with search, sort, filter, star, rename, duplicate, delete.
- **Compare** — two live orbs side by side under a shared state and scene, or, with state sync off, a state of its own per side. **PICK A PAIR** chooses for you. **What differs** lists every parameter that differs with both values. **LINK PAIR** copies a `#c=` URL that reopens that exact pairing, state and scene.
- **Export** — theme pack JSON (with a preview you can read before downloading, and a copy button per variant), a still PNG per variant or one contact sheet, and a 4-second WebM loop where the browser can record canvas video. Import validates every field and rejects a bad file whole.

## Keyboard

| Key | Action |
| --- | --- |
| `1`–`5` | Idle · Listening · Thinking · Speaking · Working |
| `E` | Flip to EVIL |
| `N` | Flip to NORMAL |
| `R` | Randomise inside the kit |
| `F` | Expand the orb full-screen |
| `Esc` | Close the expand view or the help card |
| `?` | This list |
| `⌘Z` | Undo the last bench change (slider drags collapse to one step) |
| `⇧⌘Z` | Redo what you undid |
| `Space` | Auto-cycle the five states |
| `[` `]` | Step to the previous or next state |

Share links carry the composition in the URL (`#v=…`), so a variant can be sent to Price without saving it to the library first.

The bench draft, the library, and your stars all live in `localStorage` and resume on reload.

## Self test

Open `tests.html` (or the "Run the self test" link in the help card). It runs 12 checks against the real modules: the house default validates, the pack record keeps the required shape, the pack round-trips through JSON, all 29 house presets are valid and ship, the 85% ceiling holds, a malformed pack is rejected whole with every problem listed, garbage is not a pack, every enum value is accepted, a still renders a real PNG plate, an EVIL still carries no cyan, and the two palettes share no colour. All 12 pass.

## Storage

Saved variants and stars live in `localStorage` under `jarvis.orb.theme.lab.v1`; edits to the house presets under `jarvis.orb.theme.lab.presets.v1`. Clearing site data resets the lab. House presets can always be restored from the Library screen.
