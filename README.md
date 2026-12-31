# Ball Flight

Stand your phone behind the ball and hit. The app traces the flight, estimates where it lands on a satellite map, and corrects itself with GPS when you reach the ball.

## Run it

    npm start        # http://localhost:8080
    npm test

There is no build step or server: any static host works. On a phone it must be served over **HTTPS**, or the browser blocks the camera, GPS and offline use.

## Tracking a shot

1. Choose a club, tap "Track live" and stand (or have a friend stand) about 3 m directly behind the ball. Hold the phone or prop it up at any height. The gauge at the top shows how far away the ball is and which way to move, from how big the ball looks; the phone's height is worked out the same way.
2. Put the cross on the target, then tap the ball or let it sit in the box. It beeps when it has the ball.
3. Hit. Keep pointing at the target and don't follow the ball. Practice swings are ignored as long as the ball stays put.
4. "Save, next shot" goes straight to the next ball.

## Playing a round

Tap "Find my course" at the course. The app uses GPS to find it, draws the holes, fairways, greens, bunkers and water, and opens the hole you are on. It moves to the next hole when you have stood at its tee for a few seconds. Courses are kept on the phone, so they still show without signal. If you aren't on a course, it lists the nearest courses and driving ranges to choose from; a range shows yardage rings and every ball starts from the same spot. Not every course is fully mapped.

### Planning a hole

"Hole plan" lists front, middle and back of the green, the reach and carry of each mapped bunker and water hazard, and where to lay up to leave a chosen distance. The arrows look ahead to other holes from their tees. The numbers on the map are carries. The logic is in `src/plan.js`.

### Green slopes

"See slopes" shows how a green falls and what a line from ball to hole meets. `slopes/` holds the mapped greens of the United States, filed by location so that only those nearby are fetched. They were made ahead of time from the free USGS aerial LiDAR by the scripts in `tools/`, which explain how to add another area.

### Competition mode

A switch in Settings that turns off green slopes, camera tracking, saved videos, flight numbers and club averages, none of which a player may use during a round under Rule 4.3. Distances and the scorecard stay. Events can have stricter rules of their own.

### Keeping score

Once a tracked shot finishes on the green, the app asks for your putts and works out the score: tracked shots plus putts. Add penalties, or shots you didn't track, with **Change score** or the **Scorecard** button. **Finish round** files the card under Past rounds. The logic is in `src/card.js`.

## Saved videos

Tap "Videos" to load one or more clips after a round. Each is placed on the map from its own location when the file has one, then the app finds your swing by sound and movement, and you mark the ball and target. Pinch to zoom. Film from behind the ball with at least a second of flight; hand-held is fine, following the ball is not. Videos are read on the phone and never uploaded.

## How it works

1. `reader.js` reads frames straight from the camera in a worker where the browser allows it. `live.js` watches the camera and microphone. A sharp sound after which the ball is gone counts as a strike.
2. `detect.js` finds the resting ball, measures camera movement against the horizon, follows the ball and lists small moving blobs.
3. `camera.js` works out the view, and places the guide box.
4. `clip.js` reads the same frames from a saved video.
5. `fit.js` searches for the real flight (`physics.js`) that passes through the blobs, and estimates its error.
6. `course.js` finds the course you are on in OpenStreetMap and tells which hole you are playing; `app.js` draws it all.

## Limits

- One camera shows direction and launch well, and distance poorly. Distance leans on your usual carry until you confirm the finish.
- Spin is assumed from the club, not measured.
- Wind, slope and elevation change are not modelled.
- Shots are stored in this browser only. Camera and sound are processed on the phone, never recorded or sent. Map tiles, and the approximate map position (to about 100 m) when you tap "Find my course", go to Esri and Overpass.
- Check Esri's and Overpass's usage terms before releasing this publicly.
