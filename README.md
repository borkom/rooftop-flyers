# Rooftop Flyers

A two-screen paper airplane toy: your phone is the launchpad, your desktop is the sky. No account, app install, or cloud service. The game does not need internet after dependencies are installed.

## Play on home Wi-Fi

1. Install Node.js 22 or newer on the computer that will show the sky. Clone or download this repository, then open a terminal in the folder that contains `package.json`.
2. Run `npm ci --omit=dev`, then `npm start`. Leave that terminal open. If your computer asks about firewall access, allow it on your **private home network only**.
3. On the same computer, open **http://localhost:4317**. The *Test flight* button works without a phone.
4. Connect the phone to the same home Wi-Fi. Use its camera to scan the boarding-pass QR code. Pick a color, then flick upward or tap *Launch plane*. More than one phone can scan the same pass. Use *Fullscreen* on the desktop when ready.

If the QR opens `localhost` on the phone or picks the wrong network, open the desktop page using `http://YOUR_DESKTOP_WIFI_IP:4317` instead, then scan the new code. Make sure neither device is on a guest network with device isolation. The *Open launchpad* link reveals the same address as the QR. If you only want to test locally, right-click that link and open it in another tab (or launch with `HOST=127.0.0.1 npm start` on macOS/Linux).

Stop the server with Ctrl+C. This is a LAN toy: do not port-forward it or expose it directly to the public internet. Restarting the browser tab with the same desktop URL keeps its room code; opening the root URL without a code gives a new boarding pass.

## 3D sky and 2D fallback

The desktop shows a real-time 3D view from a rooftop at sunset. You look over the railing at a layered paper-cut city that fades into haze. Each flick sends a folded paper plane in your chosen color up past the railing and into a banking glide. Flick direction sets which way it turns. Flick power sets its speed, height, distance and time in the air. Several planes can fly at once. The 3D view is drawn with WebGL using a small built-in renderer, so it needs no extra downloads and works offline.

If the browser has no WebGL, the original 2D sky loads automatically. You can also force 2D by adding `renderer=2d` to the desktop URL, for example `http://localhost:4317/?renderer=2d`. With *reduce motion* turned on in the OS, planes glide calmly in a straight line and the camera, clouds, trails and confetti stay still.

## Play edition features

- **Stickers and doodles:** on the phone, pick a Star, Lightning or Heart sticker. Open *Doodle your wing* to paint a 12×8 grid by dragging, or with the arrow keys and Space. The phone preview shows it, and both wings of the folded 3D plane show it, top and underside. The phone remembers your choice.
- **Cloud rings and wind:** big glowing rings sit on the usual glide paths. A small windsock on each side of the roof shows the slowly drifting breeze. An updraft right of centre gently lifts planes. Sound stays off until someone clicks *Sound: off* on the desktop. Then each ring hit plays a soft chime. Click again to mute.
- **Light the city together:** every ring hit by anyone lights more city windows. The desktop bar and every phone show the shared count. At 12 lights a lantern parade plays for about 10 s, then the city resets. There are no scores or losers.
- **Follow my plane:** after launching, a phone can ask the big screen to follow *its own* latest plane for about 4 s. Then the camera returns to the wide view, which is the default. While one phone's follow is active, other phones get "try again in a moment".
- Some near misses pop a cloud puff, and some puffs turn into a little sheep.
- With *reduce motion* on, rings still count, the camera cuts instead of sweeping, and the lanterns don't drift. The 2D fallback still flies planes but shows none of these extras.

See `PLAY-PLAN.md` for the protocol and safety rules. All input is validated by the server, rate-limited and scoped to a room.

## Development and tests

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

`npm test` covers the relay server and checks that the plane mesh is properly folded and that the flight model responds to direction and power (`test/flight.test.js`). `npm run test:browser` launches headless Chromium with SwiftShader so WebGL works without a GPU. It drives a desktop tab, a mobile-emulated phone (tap and touch flick) and scripted phones. It checks that each plane goes the right way and the right distance, and that it is drawn on screen in its own color. It also covers reduced motion and the 2D fallback. Screenshots, including `rooftop-flyers-3d-midflight.png`, are saved to `$TMPDIR` (or the working directory if unset).

HTTP and Socket.IO live in `server.js`. In `public/`: `sky.js` handles pairing, the UI and picking a renderer. `sky3d.js`, `gl.js`, `city.js`, `plane-mesh.js` and `flight.js` make up the 3D sky. `sky2d.js` is the fallback and loads p5 locally from `node_modules/`. `phone.js` handles the launchpad, `marks.js` shares the wing-mark format with the server, and `play.js` holds the ring, wind and celebration logic. See `3D-PLAN.md` for the renderer design.
