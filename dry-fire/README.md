# Dry Fire Range

Free pistol practice for the Meta Quest 2 and 3, played in the headset's web browser. No account, subscription or server. Scores stay on the headset.

**Use a VR controller only, never a real gun.** You can't see the room or the people in it while wearing a headset.

## Play

Run `npm start` in the repository root and open `http://localhost:8080/dry-fire/`. A Quest needs an `https://` address, so put the files on any static host, then open the page in the headset's browser and press **Enter VR**.

- **Trigger:** shoot, or press the menu button you are aiming at. Pull the other controller's trigger to swap hands.
- **Grip button:** reload.
- **Set up gun:** runs the first time you enter VR. Pull the trigger three times, aim at the blue dot and pull once more, then move the gun if it doesn't sit where your hand is. To set up again, hold the grip button (the magazine release on a handset) for 2 seconds, or choose **Set up my gun in VR** on the web page.
- **Timed drills:** press Start, lower the gun to your hip and wait for the beep. Lower it again for another go.

- **Movement stages (any outdoor range):** walk, or push either thumbstick. Start from the painted box. Every wall stops bullets, even the ones you can see through. White targets and stepping over the red lines cost points, and the stage ends when every target has its hits.

On a normal screen, aim with the mouse and click to shoot. Press R to reload, W A S D to move in a stage and C to crouch.

## Pistol handsets

A handset holds the controller at an unusual angle, sometimes backwards, and may press its trigger only part of the way. Gun setup measures both, so it doesn't need to know which handset you have, and nothing has to be aimed at until the gun is lined up. It has been tested with a simulated backwards controller, not yet with a real handset. If the handset covers the thumbstick, walk or use the other controller's thumbstick to move.

## Graphics quality

The game picks a quality level for your headset: Quest 2, Quest 3S or Quest 3. If frames run late in VR, it lowers sharpness at the edges, then scenery, then the frame rate, and uses a lower resolution the next time you enter VR. The **Graphics** button in the menu overrides the choice. Resolution changes the next time you enter VR, and texture size after you reload the page. The levels are in `quality` in `src/config.js`.

The menu shows your real frame rate in VR, and the lowest it has been. Aim for 72 on a Quest 2 and 90 on a Quest 3 or 3S. It updates whenever the menu redraws, for example after you pick a drill.

Some rules keep it smooth, so please keep to them: nothing is created or redrawn while the clock runs, each range is one set of merged meshes, and big scenery goes in a drawing `layer` (`src/draw.js`) so hidden pixels are never painted.

## Code

`game.js` holds the rules of play and emits events. Graphics, sound and vibration only listen to those events, and `main.js` connects them.

- `src/config.js`: every tuning number, the drills and the colours. Add a drill by adding an entry to `drills`.
- `src/stages.js`: the movement stages, described as plain data. Copy one to make your own. The tests check that every target can be hit from inside the fault lines.
- `src/game.js`, `src/rules.js`, `src/events.js`: game flow, scoring and the event bus. No graphics code, so they run in tests.
- `src/trigger.js`: learns how far your trigger moves.
- `src/input.js`: controller or mouse, turned into one gun pose, with smoothing and missed-tap recovery.
- `src/player.js`, `src/quality.js`: movement, and graphics levels.
- `src/looks.js`: the outdoor ranges (sand, grass, rain, snow) as plain data. Copy one to make your own, and add it to `venues` in `src/config.js`.
- `src/venues.js`, `src/indoor.js`, `src/outdoor.js`, `src/weather.js`, `src/props.js`: these build the ranges, the rain and snow, and the stage walls.
- `src/gun.js`, `src/targets.js`, `src/effects.js`, `src/panels.js`: everything else you see. `src/draw.js` has their shared helpers.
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
