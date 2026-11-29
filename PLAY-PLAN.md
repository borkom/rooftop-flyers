# Rooftop Flyers: play edition — plan

Everything stays on the LAN server: no new dependencies and no public services. The original renderer,
2D fallback, QR pairing and relay rules stay as they are; new fields are added on top. Each milestone
writes its tests first (node `test/*.test.js` + `test/browser.js`), watches them fail, then makes them pass.

## Shared protocol (milestone 1)
- `public/marks.js` (pure, no DOM) is imported by the phone, the sky **and** `server.js`, so there is one
  validator. `marks = {sticker, doodle}`: `sticker ∈ none|star|bolt|heart`; `doodle` is a 12×8 one-bit
  grid packed as exactly 24 lowercase hex chars, or `null`. An all-zero doodle becomes `null`. Anything else
  rejects the throw. The server only forwards fields it has validated, never the raw client object.
  The payload stays well below the existing 4 KB Socket.IO cap.
- The server assigns ids; clients never pick them. Per room: `planeId` (increasing, room-scoped) and a
  random per-socket `pilot`. A phone gets `{ok, id}` in its launch ack. The sky receives
  `plane {id, pilot, color, angle, power, marks}`.
- **Follow ownership** (camera comes in milestone 4): `follow` from a phone always means that socket's
  **own most recent** plane. The client cannot name a plane id. Each room has one lock `{socket, id, until}`.
  It is refused if another socket's lock is still active, if this socket has no plane, or if the plane
  is older than the longest flight. Rate limit: 1/s per socket. The sky receives `follow {id, ms}`.
  Room state is deleted when the last socket leaves.

## A. Stickers + doodle (milestone 1, this one)
- Phone: sticker chips (None/Star/Bolt/Heart) and a collapsible 12×8 "doodle your wing" grid
  (drag to paint/erase, Clear). The SVG plane preview shows both mirrored on both wings. The phone remembers
  them in `localStorage`, and saved values are validated again when loaded.
- 3D: `plane-mesh.js` exposes the wing as a cone from the nose (`wingPoint(side,s,d)`), with grid columns
  split exactly at the crease. That keeps every doodle cell and sticker triangle flat on one folded panel.
  `buildMarkMesh(marks)` gives thin coplanar geometry on the top and underside of both wings. Each plane
  has its own buffers, which are freed when the plane retires and rebuilt after a GL context loss. The
  stickers use high-contrast colours with an ink outline, and the doodle is drawn in ink.
- 2D fallback: a small sticker glyph by the plane, with no doodle (deliberately minimal).
- Tests: validator and encoding fuzz; geometry on the panel planes and inside the panel triangles, mirrored;
  relay sanitising, ids and room isolation; follow ownership; browser: the phone picks a sticker and draws,
  the sky gets the marks, and a render-diff probe proves the marks are visible on the 3D wing.

## B. Cloud rings, chime, windsocks (milestone 2)
- Seeded big rings (radius ≈ 1.6 m, hit tolerance +35%) on the typical glide envelope, as glowing additive
  torus strips. A hit sets the ring's glow and brightens the trail. Ring hits are scored on the sky only,
  which is deterministic.
- `audio.js`: WebAudio is created **only** after a desktop "Sound on" click, with a mute toggle and the
  choice saved. A short pentatonic chime plays on each ring hit, limited to a few per second.
- 2–3 windsocks on the rooftops. The room wind (direction and strength) drifts slowly. An updraft column
  near one socket gives gentle lift. `flight.js` takes `wind` as a pure input, with tests on drift
  direction and bounded effect. Reduced motion: wind still applies but the socks swing less, so the
  game stays playable.

## C. Cooperative window lighting + lantern parade (milestone 3)
- Every ring hit (or long flight) lights N city windows that the whole room shares. A progress bar on
  the sky shows it, and phones get the same `progress` via the server (the sky reports at most 2/s,
  clamped and monotonic). At 100% a ~12 s lantern parade plays: paper lanterns float up, every phone shows
  "We lit the city!", then it resets. No scores, ranks or losers. Reduced motion: lanterns fade in place.

## D. Follow camera (milestone 4)
- Phone "Follow my plane" button, enabled after a successful launch. The sky eases the camera toward
  `follow.id` for `ms` (≈4 s), then eases back to wide. Wide is the default. The server lock means one
  phone cannot take over while another follow is active. Reduced motion: the camera cuts instead of
  sweeping. If the plane is gone, the sky ignores the follow.

## E. Cloud puff / sheep (milestone 5, optional)
- About 1 in 4 clear ring misses, seeded, pops a small cloud puff that sometimes turns into a paper sheep
  for ~2 s. Purely cosmetic and never on a hit. Reduced motion: a static puff. Drop it if it clutters.

## Safety notes (all milestones)
Bounded inputs everywhere, per-socket rate limits, room-scoped broadcasts only, and loopback-only tests.
No deploy and no tailnet. The default `npm start` is unchanged.
