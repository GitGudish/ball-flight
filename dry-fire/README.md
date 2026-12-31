# Dry Fire Range

Free pistol practice for the Meta Quest 3, played in the headset's web browser. No account, subscription or server. Scores stay on the headset.

**Use a VR controller only, never a real gun.** You can't see the room or the people in it while wearing a headset.

## Play

Run `npm start` in the repository root and open `http://localhost:8080/dry-fire/`. A Quest needs an `https://` address, so put the files on any static host, then open the page in the headset's browser and press **Enter VR**.

- **Trigger:** shoot, or press the menu button you are aiming at. Pull the other controller's trigger to swap hands.
- **Grip button:** reload.
- **Align grip:** do this first. It matches the gun to how you naturally hold the controller.
- **Timed drills:** press Start, lower the gun to your hip and wait for the beep. Lower it again for another go.

On a normal screen, aim with the mouse, click to shoot and press R to reload.

## Code

- `src/rules.js`: targets, scoring, drills, timer and aim trace. Tested by `test/dry-fire.test.js`. Add a drill by adding an entry to `DRILLS`.
- `src/gun.js`: the pistol, its sights and where its shots go.
- `src/world.js`: the range, target models and menu panels.
- `src/sound.js`: generated sounds.
- `src/main.js`: headset input and game flow.
- `vendor/`: three.js, MIT licence.

## Contributing

Everything here is original. Please don't add code, art, stage designs, names or logos taken from another product.

## Limits

- Shots are timed to the nearest display frame, about 0.01 s, and the beep has a small sound delay that is not corrected.
- There is no recoil, and bullets fly in a straight line.
