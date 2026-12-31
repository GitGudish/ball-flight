// Movement stages, for the outdoor bay. Distances are metres; you start at (0, 0) facing -Z.
//   area    where you may stand, marked by the red fault lines
//   walls   block sight and bullets. A port is an opening: x and y are its centre
//   motion  swing: tips side to side on an arm. slide: runs along a track. period is in milliseconds
// Every drill field works here too. Keep each target visible from somewhere inside the area.
const paper = (x, z, extra) => ({ kind: 'paper', x, y: 1.35, z, ...extra });
const steel = (x, z, y = 0.95, r = 0.15) => ({ kind: 'plate', x, y, z, r });
const noshoot = (x, z, y = 1.35) => ({ kind: 'noshoot', x, y, z });
const stage = (s) => ({ stage: true, venue: 'outdoor', free: true, each: 2, ...s });

export const STAGES = [
  stage({
    id: 'corners', name: 'Both sides', tag: 'Move left and right', brief: 'Clear the targets around each side of the wall.',
    area: { x: [-2.4, 2.4], z: [-1.5, 0.6] },
    walls: [{ x: 0, z: -2.1, w: 2.8, h: 2.1, ports: [] }],
    targets: [paper(-3.1, -8), paper(-2.1, -10), steel(-2.6, -6.5), paper(3.1, -8), paper(2.1, -10), steel(2.6, -6.5)],
    barrels: [[-3.6, -2.3], [3.6, -2.3]],
  }),
  stage({
    id: 'ports', name: 'Three ports', tag: 'Crouch and move', brief: 'Shoot through each opening. The left one is low.',
    area: { x: [-2.6, 2.6], z: [-1.5, 0.6] },
    walls: [{ x: 0, z: -2, w: 7, h: 2.2, ports: [{ x: -2, y: 0.95, w: 0.7, h: 0.5, wood: true }, { x: 0, y: 1.5, w: 0.6, h: 0.6, wood: true }, { x: 2.1, y: 1.4, w: 0.6, h: 0.9 }] }],
    targets: [paper(-2.5, -7, { y: 0.95 }), paper(-1.5, -7, { y: 0.95 }), paper(-0.35, -9), paper(0.35, -9), noshoot(1.7, -7.8), paper(2.2, -8), steel(2.8, -7, 1.2)],
    barrels: [[-3.9, -2.2], [3.9, -2.2], [-0.95, -2.6]],
  }),
  stage({
    id: 'movers', name: 'Moving targets', tag: 'Swingers and runners', brief: 'Time your shots. White targets cost you points.',
    area: { x: [-2, 2], z: [-3, 0.6] },
    walls: [{ x: -2.9, z: -4.4, w: 1.6, h: 1.9, ports: [] }, { x: 2.9, z: -4.4, w: 1.6, h: 1.9, ports: [] }],
    targets: [
      paper(-1.6, -8, { motion: { type: 'swing', arm: 0.95, angle: 0.75, period: 2400 } }), noshoot(-1.6, -7.7),
      paper(0.9, -10, { motion: { type: 'slide', reach: 1.5, period: 5200 } }),
      paper(3, -8), paper(-3.2, -9), steel(0, -6.5), steel(0.6, -6.5),
    ],
    barrels: [[-0.9, -6.8], [1.5, -6.8]],
  }),
];
