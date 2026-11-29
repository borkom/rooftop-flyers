# Rooftop Flyers 3D — plan

Goal: turn the desktop sky into a real perspective 3D rooftop scene. Phone, server protocol, QR/pairing,
Test flight, fullscreen and LAN/Tailscale behaviour stay exactly as they are.

## Technical choices
- **No new dependency.** A small hand-written WebGL 1 renderer (`public/gl.js`) instead of three.js.
  The scene only needs flat-shaded paper meshes, fog, points and lines. It ships with the app, works
  offline, and needs no install step (installing `three` was not permitted in this session anyway).
- **Pure, testable modules**, all served by `server.js`:
  - `plane-mesh.js`: a folded dart built from 10 triangles. Two-panel wings with a crease and dihedral, a
    keel folded below the spine, and three paper tones per colour. Crease/outline edges are drawn as ink lines.
  - `flight.js`: a deterministic banking-glide simulator. `angle` sets the bank and turn direction;
    `power` sets speed, climb, distance and airtime. A small phugoid/S-wander and coordinated turns
    (yaw rate ∝ tan bank) keep it lively. Every plane starts below the frame near the railing and climbs
    clear of the rail. That is the "handoff" from the phone.
  - `city.js`: a seeded paper-cut city. Five depth rows of extruded towers (lighter and hazier with
    distance), lit windows, water tanks and antennas, a foreground rooftop with parapet, railing, vent and
    water tank, plus drifting paper clouds.
  - `sky3d.js`: the renderer. A full-screen sunset gradient shader with a striped sun projected from world
    space, exponential sunset fog for depth, lambert plus warm ambient light, and a separate key light on
    planes so they stand out against the sky. It also draws point-sprite trails, launch confetti, a gentle
    camera lean toward the newest plane, and handles DPR cap, resize and context loss/restore.
  - `sky2d.js`: the existing p5 renderer, moved unchanged behind a `start2D(root)` function.
- `sky.js` keeps the UI, socket and pairing code. It picks a renderer: WebGL, unless
  `?renderer=2d` is set or WebGL is unavailable, in which case it loads `/p5.js` on demand and runs 2D.
  `#sky[data-renderer]` reports which one is active, and `data-airborne` is kept as before.
- **Reduced motion:** no camera lean, cloud drift, trails or confetti, and no S-wander. Planes start in
  mid-air past the railing and glide slowly straight along their flick direction, then fade out.
- Up to 24 planes at once (the oldest is retired), the same limit as 2D.
- The test hook `window.rooftopSky` exposes the plane state, screen projections and a render-diff
  visibility probe, so the browser tests can check what is actually drawn.

## Tests (written first, run red, then green)
- `test/flight.test.js` (node): the mesh is folded (dihedral, keel below spine, symmetric, unit normals,
  non-coplanar panels). Flights: left flick → banks/turns left, right → right; more power → farther and
  longer; the plane clears the railing; reduced-motion variant; the simulation is deterministic.
- `test/browser.js` (Chromium + SwiftShader WebGL): renderer is `webgl`; the phone tap and touch flick
  still work; planes sent from a node phone at different angle/power go the right way and the right
  distance; each plane is visible on screen in its own colour; several planes are airborne together;
  reduced motion works; forcing WebGL off falls back to the p5 2D canvas; sky reload and relaunch work;
  no page errors. Saves a mid-flight screenshot to `$TMPDIR`.
