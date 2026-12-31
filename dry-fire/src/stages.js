// Movement stages, for any outdoor range. Distances are metres; you start at (0, 0) facing -Z.
//   area    where you may stand, marked by the red fault lines
//   walls   stop bullets. x and z are the middle, turn is degrees. skin: mesh (you can see through it), slats or cloth
//   ports   openings in a wall: x is measured from the wall's middle, y is the height of the opening's centre
//   motion  swing: tips side to side on an arm. slide: runs along a track. period is in milliseconds
// Keep each target within reach from somewhere inside the area. The tests check this.
const paper = (x, z, extra) => ({ kind: 'paper', x, y: 1.35, z, ...extra });
const octagon = (x, z, extra) => paper(x, z, { shape: 'octagon', ...extra });
const steel = (x, z, y = 0.95, r = 0.15) => ({ kind: 'plate', x, y, z, r });
const popper = (x, z) => ({ kind: 'plate', popper: true, x, y: 0.72, z });
const noshoot = (x, z, y = 1.35) => ({ kind: 'noshoot', x, y, z });
const stage = (s) => ({ stage: true, outdoors: true, free: true, each: 2, walls: [], barrels: [], ...s });

export const STAGES = [
  stage({
    id: 'corners', name: 'Both sides', tag: 'Move left and right', brief: 'Clear the targets around each side of the wall.',
    area: { x: [-2.4, 2.4], z: [-1.5, 0.6] },
    walls: [{ x: 0, z: -2.1, w: 2.8, h: 2.1, skin: 'cloth' }, { x: 0, z: -7.4, w: 2.2, h: 1.7, skin: 'slats' }],
    targets: [octagon(-3.1, -8), octagon(-2.1, -10), steel(-2.6, -6.5), octagon(3.1, -8), octagon(2.1, -10), steel(2.6, -6.5)],
    barrels: [[-3.6, -2.3], [3.6, -2.3]],
  }),
  stage({
    id: 'ports', name: 'Three ports', tag: 'Crouch and move', brief: 'Shoot through each opening. The left one is low.',
    area: { x: [-2.6, 2.6], z: [-1.5, 0.6] },
    walls: [{ x: 0, z: -2, w: 7, h: 2.2, skin: 'cloth', ports: [{ x: -2, y: 0.95, w: 0.7, h: 0.5, wood: true }, { x: 0, y: 1.5, w: 0.6, h: 0.6, wood: true }, { x: 2.1, y: 1.4, w: 0.6, h: 0.9 }] }],
    targets: [paper(-2.5, -7, { y: 0.95 }), paper(-1.5, -7, { y: 0.95 }), paper(-0.35, -9), paper(0.35, -9), noshoot(1.7, -7.8), paper(2.2, -8), steel(2.8, -7, 1.2)],
    barrels: [[-3.9, -2.2], [3.9, -2.2], [-0.95, -2.6]],
  }),
  stage({
    id: 'corridor', name: 'Down the path', tag: 'Move forward', brief: 'Push forward. Mesh walls stop bullets, so find a clear line.',
    area: { x: [-1.9, 1.9], z: [-6.6, 0.6] },
    walls: [
      { x: 0, z: -3.9, w: 3.4, h: 2, turn: 90, skin: 'mesh' }, { x: 0, z: -2.2, w: 1.2, h: 1.1, skin: 'mesh' },
      { x: -2.75, z: -7.5, w: 2.9, h: 2, skin: 'mesh' }, { x: 2.75, z: -7.5, w: 2.9, h: 2, skin: 'slats' },
      { x: -3, z: -2.6, w: 1.6, h: 2, turn: 35, skin: 'mesh' }, { x: 3, z: -2.6, w: 1.6, h: 2, turn: -35, skin: 'mesh' },
    ],
    targets: [octagon(-3.1, -6.3), octagon(3.1, -6.3), octagon(-2.5, -9.6), octagon(2.5, -9.6), popper(-0.3, -11), popper(0.3, -11)],
  }),
  stage({
    id: 'movers', name: 'Moving targets', tag: 'Swingers and runners', brief: 'Time your shots. White targets cost you points.',
    area: { x: [-2, 2], z: [-3, 0.6] },
    walls: [{ x: -2.9, z: -4.4, w: 1.6, h: 1.9, skin: 'slats' }, { x: 2.9, z: -4.4, w: 1.6, h: 1.9, skin: 'slats' }],
    targets: [
      paper(-1.6, -8, { motion: { type: 'swing', arm: 0.95, angle: 0.75, period: 2400 } }), noshoot(-1.6, -7.7),
      paper(0.9, -10, { motion: { type: 'slide', reach: 1.5, period: 5200 } }),
      paper(3, -8), paper(-3.2, -9), popper(0, -6.5), popper(0.6, -6.5),
    ],
    barrels: [[-0.9, -6.8], [1.5, -6.8]],
  }),
  stage({
    id: 'steel', name: 'Falling steel', tag: '12 poppers', brief: 'Knock every popper down, near and far.',
    area: { x: [-1.2, 1.2], z: [-1, 0.6] },
    targets: [[-3.4, -7.5], [0.2, -10.5], [3.8, -8.5], [-1.8, -15]].flatMap(([x, z]) => [-0.4, 0, 0.4].map((d) => popper(x + d, z))),
  }),
];
