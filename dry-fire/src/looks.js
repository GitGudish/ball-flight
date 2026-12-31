// What makes each outdoor range different. The ground, trees and sky are all painted from these colours.
//   ground  sand is the floor, clay and scrub colour the berm.   light: sun, sky and bounce, with strengths
//   trees   kind is pine, fir or gum.   fall: rain or snow, with how many drops at full scenery
export const LOOKS = {
  outdoor: {
    ground: { sand: '#cfb48c', clay: '#b0774a', scrub: '#5e6440' }, grass: { ink: ['#8a8560', '#a89a70', '#6d7050', '#b9a982'], size: 1, floor: 1 },
    sky: ['#0b3f66', '#17648a', '#4596ae', '#a3c9cc'], cloud: 0.32, trees: { kind: 'pine', ink: [14, 21, 16] }, fog: ['#9fc4c4', 35, 190],
    light: { sun: ['#fff3e0', 2.9], sky: '#c4dfea', bounce: '#a8957a', fill: 1.05 },
  },
  grass: {
    ground: { sand: '#b5a45c', clay: '#a9684a', scrub: '#6b5c36' }, grass: { ink: ['#a08a52', '#8c7a48', '#74743c', '#b79c62'], size: 1.35, floor: 0.6 }, path: true,
    sky: ['#0f4fae', '#1d66c6', '#4a90da', '#9cc4ea'], cloud: 0.34, trees: { kind: 'gum', ink: [36, 43, 26] }, fog: ['#b7cfe0', 45, 230],
    light: { sun: ['#fff6e6', 3.1], sky: '#cfe2f5', bounce: '#a59865', fill: 1.05 },
  },
  rain: {
    ground: { sand: '#8d7559', clay: '#7d5c40', scrub: '#56682f' }, grass: { ink: ['#5d7038', '#4d6130', '#75824a', '#616f3e'], size: 1.1, floor: 0.35 },
    sky: ['#7c8893', '#8f9aa4', '#aab4bb', '#cdd5d9'], overcast: true, trees: { kind: 'gum', ink: [27, 34, 28] }, fog: ['#b4bec4', 14, 110],
    light: { sun: ['#e4ebf2', 0.7], sky: '#d5dfe8', bounce: '#8a7a68', fill: 2 }, fall: { type: 'rain', count: 2600 },
  },
  snow: {
    ground: { sand: '#c3d0df', clay: '#a9bbd0', scrub: '#8fa2b8' }, grass: { ink: ['#8f8f82', '#a5a79d', '#77807c', '#b6bcb8'], size: 0.8, floor: 0.2 },
    sky: ['#55687c', '#62768a', '#74889b', '#8a9dae'], overcast: true, trees: { kind: 'fir', ink: [30, 44, 50] }, fog: ['#7f92a4', 9, 78],
    light: { sun: ['#dce9fa', 0.9], sky: '#c5d6ea', bounce: '#9fb0c4', fill: 1.7 }, fall: { type: 'snow', count: 2200 },
  },
};
