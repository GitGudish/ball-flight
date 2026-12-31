# Dry Fire Range

Free pistol practice for the Meta Quest 2 and 3, played in the headset's web browser. No account, subscription or server. Scores stay on the headset.

**Use a VR controller only, never a real gun.** You can't see the room or the people in it while wearing a headset.

## Play

Run `npm start` in the repository root and open `http://localhost:8080/dry-fire/`. A Quest needs an `https://` address, so put the files on any static host, then open the page in the headset's browser and press **Enter VR**.

- **Trigger:** shoot, or press the menu button you are aiming at. Pull the other controller's trigger to swap hands.
- **Grip button:** reload.
- **Align grip:** do this first. It matches the gun to how you naturally hold the controller.
- **Timed drills:** press Start, lower the gun to your hip and wait for the beep. Lower it again for another go.

- **Two hands:** hold the other controller against the gun and the support hand joins the grip. Take it away and you shoot one-handed.
- **Movement stages (any outdoor range):** walk, or push either thumbstick. Start from the painted box. Every wall stops bullets, even the ones you can see through. White targets and stepping over the red lines cost points, and the stage ends when every target has its hits.

On a normal screen, aim with the mouse and click to shoot. Press R to reload, W A S D to move in a stage and C to crouch.

## Graphics quality

The game picks a quality level for your headset. If frames run late in VR, it lowers sharpness at the edges, then scenery, then the frame rate. The **Graphics** button in the menu overrides the choice. Some of it, such as resolution and texture size, applies after you reload the page. The levels are in `quality` in `src/config.js`.

## Code

`game.js` holds the rules of play and emits events. Graphics, sound and vibration only listen to those events, and `main.js` connects them.

- `src/config.js`: every tuning number, the drills and the colours. Add a drill by adding an entry to `drills`.
- `src/stages.js`: the movement stages, described as plain data. Copy one to make your own. The tests check that every target can be hit from inside the fault lines.
- `src/game.js`, `src/rules.js`, `src/events.js`: game flow, scoring and the event bus. No graphics code, so they run in tests.
- `src/input.js`: controller or mouse, turned into one gun pose, with smoothing and missed-tap recovery.
- `src/player.js`, `src/quality.js`: movement, and graphics levels.
- `src/looks.js`: the outdoor ranges (sand, grass, rain, snow) as plain data. Copy one to make your own, and add it to `venues` in `src/config.js`.
- `src/venues.js`, `src/indoor.js`, `src/outdoor.js`, `src/weather.js`, `src/props.js`: these build the ranges, the rain and snow, and the stage walls.
- `src/gun.js`, `src/hands.js`, `src/targets.js`, `src/effects.js`, `src/panels.js`: everything else you see. `src/draw.js` has their shared helpers.
- `src/sound.js`: generated sounds.
- `vendor/three.min.js`: the parts of three.js 0.188 the game uses (MIT licence).

Run `npm test` for the rules and a 500-session random-input simulation.

To change which parts of three.js are included, edit `vendor/three.entry.js`, then run this in a folder where `three@0.188.0` and `esbuild` are installed, with a copy of that file:

    npx esbuild three.entry.js --bundle --minify --format=esm --outfile=three.min.js

## Contributing

Everything here is original. Please don't add code, art, stage designs, names or logos taken from another product.

## Limits

- Shots are timed to the nearest display frame, about 0.01 s, and the beep has a small sound delay that is not corrected.
- The recoil you see is only visual and never moves your aim. Bullets fly in a straight line.
