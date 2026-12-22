// The geometry of Summer Fantasy, traced from a straight-on photograph of the
// piece (1737 x 1158 px) and checked against the video of it running.
//
// Units are pixels of that photograph (about 24.7 px to the inch). Rails are
// given as the path of the BALL CENTRE. Where a track was traced as the
// midline of its two wires, trk() lifts it by MID: a ball sits 8.1 px above
// the midline of a twin-wire track.
//
// The route, as the video shows it:
//   lift -> top track -> centre pendulum (a coin toss)
//     left  -> left pendulum
//        left  -> top-left bell lever -> back and forth -> C guide -> left pad
//                 -> bounce into the left whisk -> spring -> hairpins -> return
//        right -> chime lever -> white coil -> teal tipper
//                 fast: into the left whisk;  slow: tips, tall teal spiral -> lower lane
//     right -> right pendulum
//        left  -> wood block -> J -> C -> long track -> plate -> right pad
//                 -> bounce into the right whisk -> spring -> C -> return
//        right -> teal chute -> loop -> ski jump past the harp -> tray -> J
//                 -> lower bell lever -> lower lane -> return

import { arc } from './engine.js';

const MID = 8.1;
const D = Math.PI / 180;
const trk = pts => pts.map(([x, y]) => [x, y - MID]);

// Tunable numbers, kept together so the stress test can search them.
export const TUNE = {
  topEnd: 847,        // x of the end post of the top track, over the centre pendulum
  tclEnd: 459,        // end post of the track to the left pendulum
  tcrEnd: 1273,       // end post of the track to the right pendulum
  dropE: 0.3,         // bounce off those end posts
  curlE: 0.8,         // the curl at the end of the wood block track sends the ball back out
  hookCrr: 0.12,      // the J and C hooks rattle and lose speed
  jCrr: 0.3,          // the J under the wood block takes most of it
  pendDamp: 0.22,
  pendMass: 4,
  clEnd: 140,         // exit angle of the far-left C guide (deg)
  crEnd: 18,          // exit angle of the right C guide (deg)
  padE: 0.86,
  padTiltL: 0,        // deg, + = top face turned toward +x
  padTiltR: 0,
  chuteCrr: 0.03, 
  trayStopE: 0.55,
  gateBal: 0.725,     // balance mass on the cradle gate: holds against two waiting balls, not three
  coilJitter: 0.22,
  liftSpeed: 28,
  liftPitch: 64,
};

export function makeLayout(tune = {}) {
  const T = { ...TUNE, ...tune };
  const rails = [];
  const R = d => { rails.push(d); return d; };

  // ---------------------------------------------------------- top
  R({ id: 'TOP', color: 'white', path: [[1526, 131], [1508, 132], [1470, 136], [1210, 142], [955, 147], [T.topEnd, 149]],
      start: { type: 'stop', e: 0.2 }, end: { type: 'drop', e: T.dropE }, capture: 700,
      posts: [[1505, 127], [1212, 140], [945, 150]] });

  R({ id: 'TCL', color: 'white', path: trk([[850, 208], [700, 212], [T.tclEnd, 220]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'drop', e: T.dropE }, capture: 500, posts: [[775, 210], [540, 217]] });
  R({ id: 'TCR', color: 'white', path: trk([[885, 206], [1060, 210], [T.tcrEnd, 214]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'drop', e: T.dropE }, capture: 500, posts: [[960, 210], [1190, 212]] });

  // ---------------------------------------------------------- upper left
  R({ id: 'TLL', color: 'white', path: trk([[462, 278], [360, 279], [246, 281]]),
      start: { type: 'stop', e: 0.3 }, capture: 500, posts: [[300, 278], [390, 276]] });
  R({ id: 'TLR', color: 'white', path: trk([[500, 268], [580, 271], [684, 275]]),
      start: { type: 'stop', e: 0.3 }, capture: 500, posts: [[575, 268], [645, 274]] });
  // short run right under the bell lever, then a drop onto the long run back left
  R({ id: 'TLS', color: 'white', path: trk([[252, 320], [378, 323]]),
      start: { type: 'stop', e: 0.3 }, capture: 600, posts: [[322, 318]] });
  R({ id: 'TLB', color: 'white', path: [[398, 322.5], [380, 324.9], [250, 328.9], [130, 332.9], [118, 333.2]],
      start: { type: 'stop', e: 0.3 }, end: { type: 'link', to: 'CL' }, capture: 700, posts: [[180, 336], [320, 334]] });
  R({ id: 'CL', color: 'white', look: 'hook', path: arc(118, 358, 25, -90 * D, -90 * D - (270 - T.clEnd) * D, 0.04),
      smooth: false, side: 'L', inner: true, capture: 5000, crr: T.hookCrr });

  // ---------------------------------------------------------- bottom left
  R({ id: 'HL1', color: 'white', path: trk([[356, 790], [420, 792], [470, 795]]),
      end: { type: 'link', to: 'U1' }, posts: [[440, 790]] });
  R({ id: 'U1', color: 'white', look: 'hook', path: arc(470, 816, 29, -90 * D, 90 * D, 0.04),
      smooth: false, side: 'R', inner: true, lock: true, end: { type: 'link', to: 'HL2' } });
  R({ id: 'HL2', color: 'white', path: trk([[470, 853], [380, 854], [300, 855]]),
      end: { type: 'link', to: 'U2' }, posts: [[330, 852]] });
  R({ id: 'U2', color: 'white', look: 'hook', path: arc(300, 866, 19, -90 * D, -270 * D, 0.04),
      smooth: false, side: 'L', inner: true, lock: true, end: { type: 'link', to: 'BC' } });

  // ---------------------------------------------------------- the return run
  R({ id: 'BC', color: 'white', path: [[300, 885], [700, 892], [1150, 900], [1505, 907], [1522, 907.3]],
      queue: true, end: { type: 'stop', e: 0.12 }, capture: 600,
      posts: [[565, 888], [800, 893], [1025, 897], [1275, 902]] });

  // ---------------------------------------------------------- the chime branch
  R({ id: 'ZS', color: 'white', path: trk([[690, 330], [660, 333], [632, 338]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'helix', to: 'SZ' }, capture: 600, posts: [[670, 326]] });
  R({ id: 'TZL', color: 'white', path: trk([[590, 428], [520, 432], [437, 436]]),
      start: { type: 'stop', e: 0.3 }, posts: [[468, 425], [575, 423]] });
  // the teal cradle: two balls wait here; the third leans the gate open and the
  // front ball drops into the whisk. A full cradle spills off the right end.
  R({ id: 'CRADLE', color: 'teal', look: 'cradle', path: [[432, 427], [366, 431], [300, 435]],
      start: { type: 'open' }, queue: true, capture: 600,
      end: { type: 'gate', rotor: 'TIP', arm: 36, openAt: -0.1, kick: 0.15, e: 0.15 } });
  R({ id: 'TSP', color: 'white', path: trk([[440, 468], [510, 478], [582, 492]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'helix', to: 'SP' }, capture: 600, posts: [[460, 470], [530, 482]] });
  R({ id: 'UL', color: 'white', path: trk([[592, 858], [880, 870], [1150, 882]]),
      start: { type: 'stop', e: 0.3 }, capture: 600, posts: [[640, 858], [930, 872], [1120, 880]] });

  // ---------------------------------------------------------- the right side, wood block branch
  // runs left into a tight curl that turns the ball round and throws it back
  // out to the right, onto the wood block and on into the J
  R({ id: 'TRL', color: 'white', look: 'curlEnd', path: trk([[1240, 262], [1150, 270], [1060, 279], [1036, 281]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'drop', e: T.curlE }, capture: 500, posts: [[1160, 264], [1030, 275]] });
  R({ id: 'JW', color: 'white', look: 'hook', path: [[1176, 318], [1176, 377], ...arc(1146, 377, 30, 0, 90 * D, 0.04)],
      smooth: false, side: 'R', inner: true, capture: 5000, crr: T.jCrr, end: { type: 'link', to: 'TJL' } });
  R({ id: 'TJL', color: 'white', path: trk([[1145, 415], [1060, 420], [972, 426]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'link', to: 'CJ' }, posts: [[1130, 410], [990, 425]] });
  R({ id: 'CJ', color: 'white', look: 'hook', path: arc(972, 440, 22, -90 * D, -270 * D, 0.04),
      smooth: false, side: 'L', inner: true, capture: 5000, crr: T.hookCrr, end: { type: 'link', to: 'RLT' } });
  R({ id: 'RLT', color: 'white', path: trk([[972, 470], [1200, 478], [1458, 486]]),
      end: { type: 'link', to: 'CR' }, posts: [[1210, 470], [1420, 478]] });
  R({ id: 'CR', color: 'white', look: 'plate', path: arc(1458, 500, 22, -90 * D, T.crEnd * D, 0.04),
      smooth: false, side: 'R', inner: true, capture: 5000, crr: T.hookCrr });
  R({ id: 'RTX', color: 'white', path: trk([[1283, 822], [1200, 826], [1132, 830]]),
      end: { type: 'link', to: 'RCH' }, posts: [[1215, 820]] });
  R({ id: 'RCH', color: 'white', look: 'hook', path: arc(1132, 861, 39, -90 * D, -270 * D, 0.04),
      smooth: false, side: 'L', inner: true, capture: 5000, crr: T.hookCrr, end: { type: 'link', to: 'BC', at: [1132, 900] } });

  // ---------------------------------------------------------- the right side, loop branch
  R({ id: 'TRR', color: 'white', path: trk([[1275, 266], [1340, 277], [1405, 284]]),
      start: { type: 'stop', e: 0.3 }, end: { type: 'link', to: 'CHUTE' }, capture: 500, posts: [[1340, 270]] });
  {
    const hook = arc(1405, 296, 20, -90 * D, 33.6 * D, 0.04);
    const loop = arc(1083, 718, 55, 33.6 * D, 520 * D, 0.03);
    R({ id: 'CHUTE', color: 'teal', look: 'chute', path: [...hook, ...loop], smooth: false, side: 'R', inner: true,
        capture: 5000, crr: T.chuteCrr, posts: [[1390, 335], [1245, 575]] });
  }
  // the harp tray: lands moving left, runs to the stop, comes back out the right end
  R({ id: 'TRAY', color: 'teal', look: 'tray', path: [[985, 749], [945, 755], [900, 757], [800, 755], [712, 752]],
      start: { type: 'open' }, end: { type: 'stop', e: T.trayStopE }, capture: 5000, mu: 0.05, material: 'tray',
      harp: { rods: [702, 724, 747, 769, 790, 813, 835, 857, 879, 900], top: 585, bottom: 748 } });
  R({ id: 'HJ', color: 'white', look: 'hook', path: arc(975, 790, 29, -60 * D, 90 * D, 0.04),
      smooth: false, side: 'R', inner: true, capture: 5000, crr: T.hookCrr, end: { type: 'link', to: 'HT' } });
  R({ id: 'HT', color: 'white', path: [[975, 819], [930, 820], [878, 822]],
      start: { type: 'stop', e: 0.3 }, posts: [[935, 815]] });

  // ---------------------------------------------------------- pivoting parts
  const rotors = [];

  // the three randomizing pendulums: a twin-bar tent on top, a heavy disc below
  function pendulum(id, pivot, disc, discR, left, apex, right) {
    const lift = 8.4; // physics bars sit below the drawn midline so the ball rides between the twin bars
    const L = [left[0], left[1] + lift], A = [apex[0], apex[1] + lift], Rr = [right[0], right[1] + lift];
    rotors.push({
      id, kind: 'pendulum', pivot,
      masses: [
        { x: disc[0], y: disc[1], m: T.pendMass, I: 0.5 * T.pendMass * discR * discR },
        { x: apex[0], y: apex[1] + 12, m: 0.35 },
        { x: pivot[0], y: (pivot[1] + disc[1] - discR) / 2, m: 0.1 },
      ],
      damp: T.pendDamp, min: -0.7, max: 0.7, eMin: 0.5, eMax: 0.5,
      shapes: [
        { type: 'seg', a: L, b: A, r: 3, e: 0.2, mu: 0.15, mat: 'paddle' },
        { type: 'seg', a: A, b: Rr, r: 3, e: 0.2, mu: 0.15, mat: 'paddle' },
      ],
      reach: 140,
      vis: { disc, discR, left, apex, right, lower: 24 },
    });
  }
  pendulum('PC', [866, 228], [867, 301], 45, [800, 183], [865, 176.5], [930, 180.5]);
  pendulum('PL', [478, 292], [478, 358], 38, [410, 247], [478, 238], [545, 250]);
  pendulum('PR', [1255, 288], [1253, 352], 38, [1190, 245], [1258, 232], [1323, 242]);

  // top-left bell: the ball rolls down the arm into the Z hook, tips it, rolls
  // off the end; the counterweight swings the striker back onto the bell.
  rotors.push({
    id: 'LBT', kind: 'bellLever', pivot: [181, 307],
    masses: [
      { x: 135, y: 319, m: 0.9, g: 'cwb' },     // counterweight block
      { x: 222, y: 294, m: 0.25, g: 'arm' },    // arm
      { x: 224, y: 272, m: 0.05, g: 'hook' },   // Z hook
      { x: 192, y: 245, m: 0.08, g: 'rod' },    // rod
      { x: 204, y: 178, m: 0.15, g: 'striker' }, // striker
    ],
    damp: 0.8, min: 0, max: 0.42, eMin: 0.22, eMax: 0.08,
    shapes: [
      { type: 'seg', a: [140, 323], b: [256, 286], r: 3, e: 0.15, mu: 0.3, mat: 'lever', ga: 'cw', gb: 'arm' },
      { type: 'seg', a: [222, 296], b: [223, 276], r: 2.5, e: 0.1, mu: 0.3, mat: 'lever', g: 'hook' },
    ],
    reach: 150,
    vis: { arm: [[132, 322], [256, 284]], hook: [[222, 294], [223, 277], [237, 263], [208, 246]],
      rod: [[176, 306], [200, 186]], striker: [204, 178, 9], block: [127, 306, 16, 12], block2: [128, 320, 14, 6] },
    groups: { arm: ['cw', 'arm'], hook: 'hook', rod: 'rod', striker: 'striker', block: 'cwb', block2: 'cwb' },
    bell: { c: [165, 183], r: 33, side: 'min' },
    sound: { kind: 'bell', note: 86, side: 'min' },   // D6
  });

  // chime: the ball lands on the left arm, runs into the sickle, tips the arm
  // down and rolls off; the hammer swings back and strikes the tube.
  rotors.push({
    id: 'CHM', kind: 'chimeLever', pivot: [763, 305],
    masses: [
      { x: 717, y: 298, m: 0.3, g: 'arm' },     // arm
      { x: 705, y: 275, m: 0.05, g: 'hook' },   // sickle
      { x: 790, y: 303, m: 0.35, g: 'cwb' },    // counterweight ball
      { x: 777, y: 408, m: 0.1, g: 'rod' },     // hammer rod
      { x: 787, y: 505, m: 0.25, g: 'striker' }, // hammer
    ],
    damp: 0.35, min: -0.35, max: 0.112, eMin: 0.12, eMax: 0.35,
    shapes: [
      { type: 'seg', a: [672, 291], b: [763, 312], r: 3, e: 0.15, mu: 0.3, mat: 'lever', g: 'arm' },
      { type: 'seg', a: [703, 295], b: [704, 268], r: 2.5, e: 0.1, mu: 0.3, mat: 'lever', g: 'hook' },
    ],
    reach: 120,
    vis: { arm: [[674, 282], [790, 304]], sickle: [[703, 290], [703, 268], [688, 262], [705, 240], [730, 227]],
      cw: [790, 303, 9], rod: [[766, 310], [786, 498]], hammer: [787, 505, 9.5] },
    groups: { arm: ['arm', 'cw'], sickle: 'hook', cw: 'cwb', rod: 'rod', hammer: 'striker' },
    chime: { x0: 735, x1: 755, y0: 340, y1: 555, side: 'max' },
    sound: { kind: 'chime', note: 76, side: 'max' },  // E5
  });

  // lower bell: the ball rolls down the arm into the hook, tips it, rolls off
  // onto the lower lane; the striker drops back onto the bell.
  rotors.push({
    id: 'LBB', kind: 'bellLever', pivot: [762, 846],
    masses: [
      { x: 818, y: 840, m: 0.2, g: 'arm' },     // arm
      { x: 840, y: 822, m: 0.04, g: 'hook' },   // hook
      { x: 698, y: 799, m: 0.1, g: 'rod' },     // rod
      { x: 636, y: 752, m: 0.3, g: 'striker' }, // striker
    ],
    damp: 0.8, min: 0, max: 0.25, eMin: 0.2, eMax: 0.08,
    shapes: [
      { type: 'seg', a: [766, 852], b: [868, 838], r: 3, e: 0.15, mu: 0.3, mat: 'lever', g: 'arm' },
      { type: 'seg', a: [838, 840], b: [839, 814], r: 2.5, e: 0.15, mu: 0.3, mat: 'lever', g: 'hook' },
    ],
    reach: 130,
    vis: { arm: [[762, 846], [866, 831]], hook: [[838, 834], [838, 811], [857, 808], [830, 775]],
      rod: [[757, 842], [643, 758]], striker: [636, 752, 12] },
    groups: { arm: 'arm', hook: 'hook', rod: 'rod', striker: 'striker' },
    bell: { c: [630, 793], r: 30, side: 'min' },
    sound: { kind: 'bell', note: 81, side: 'min' },   // A5
  });

  // the gate at the left end of the cradle: diamond stop on a hanging arm
  rotors.push({
    id: 'TIP', kind: 'gate', pivot: [342, 466],
    masses: [
      { x: 272, y: 430, m: 0.3 },        // diamond
      { x: 310, y: 495, m: 0.2 },        // semicircle arm
      { x: 385, y: 470, m: T.gateBal },  // balance arm
    ],
    damp: 8, min: -0.25, max: 0, eMin: 0.1, eMax: 0.05,
    shapes: [],
    reach: 0,
    vis: { diamond: [272, 430, 17], arcC: [306, 466], arcR: 36, hoop: [408, 431, 8, 21],
      flick: [[380, 382], [400, 392], [418, 415]], bar: [[342, 466], [440, 470]] },
    sound: { kind: 'clunk' },
  });

  // ---------------------------------------------------------- coils
  const helices = [
    { id: 'SZ', color: 'white', cx: 600, top: 334, bottom: 412, R: 4, coilR: 17, turns: 4.5, dur: 0.6, lean: -10,
      exit: { rail: 'TZL', speed: 150, jitter: T.coilJitter } },
    { id: 'SP', color: 'teal', cx: 567, top: 498, bottom: 840, R: 7, coilR: 22, turns: 17, dur: 2.6, lean: 20,
      exit: { rail: 'UL', speed: 120, jitter: 0.1 } },
    { id: 'SL', color: 'whisk', cx: 343, top: 642, bottom: 780, R: 5, coilR: 21, turns: 8.5, dur: 1.0, lean: 13,
      exit: { rail: 'HL1', speed: 110, jitter: 0.1 } },
    { id: 'SR', color: 'whisk', cx: 1300, top: 698, bottom: 806, R: 4, coilR: 18, turns: 6, dur: 0.8, lean: -14,
      exit: { rail: 'RTX', speed: 110, jitter: 0.1 } },
  ];

  // ---------------------------------------------------------- whisk baskets
  const funnels = [
    { id: 'WL', base: [338, 634], left: [268, 570], right: [404, 520], prongs: 14, helix: 'SL',
      damp: 5, pull: 40, throat: 32, wallMat: { e: 0.15, mu: 0.3, mat: 'whisk' } },
    { id: 'WR', base: [1300, 690], left: [1238, 580], right: [1366, 622], prongs: 13, helix: 'SR',
      damp: 5, pull: 40, throat: 32, wallMat: { e: 0.15, mu: 0.3, mat: 'whisk' } },
  ];
  // the prongs fan out in depth as well as across, so a ball comes in between
  // them from any side: no solid walls, just the catch
  for (const f of funnels) f.walls = [];

  // ---------------------------------------------------------- fixed parts
  const pad = (cx, top, w, tilt) => {
    const c = Math.cos(tilt * D), s = Math.sin(tilt * D);
    return { type: 'seg', a: [cx - (w / 2) * c, top - (w / 2) * s], b: [cx + (w / 2) * c, top + (w / 2) * s], r: 2, e: T.padE, mu: 0.02, mat: 'pad' };
  };
  const solids = [
    pad(212, 881, 56, T.padTiltL),
    pad(1420, 851, 50, T.padTiltR),
    // wood block, top face first
    { type: 'seg', a: [1031, 305], b: [1111, 328], r: 1, e: 0.3, mu: 0.5, mat: 'wood' },
    { type: 'seg', a: [1111, 328], b: [1101, 368], r: 1, e: 0.3, mu: 0.5, mat: 'wood' },
    { type: 'seg', a: [1020, 346], b: [1031, 305], r: 1, e: 0.3, mu: 0.5, mat: 'wood' },
    // the plate behind the right C guide
    { type: 'seg', a: [1495, 490], b: [1495, 530], r: 2, e: 0.2, mu: 0.3, mat: 'plate' },
  ];

  const lift = {
    top: [1572, 113], bottom: [1569, 926], R: 25.5,
    pitch: T.liftPitch, speed: T.liftSpeed, pinLen: 31, slant: -15 * D,
    guide: { x: 1504, y0: 168, y1: 935 },
    stripper: [[1498, 104, 1542, 138]],
    pinMat: { e: 0, mu: 0.6, mat: 'pin' }, guideMat: { e: 0.1, mu: 0.1, mat: 'guide' },
    pickup: 'BC',
  };

  // ---------------------------------------------------------- the things that only get drawn
  const deco = {
    panel: { x0: 113, y0: 88, x1: 1612, y1: 968, r: 6 },
    stands: [{ x: 372, top: 930, foot: 1088 }, { x: 1382, top: 930, foot: 1088 }],
    plaque: { x0: 145, y0: 925, x1: 270, y1: 968, text: 'Rhoads' },
    motor: { x0: 1515, y0: 838, x1: 1590, y1: 960 },
    sw: { x: 1545, y: 700, w: 14, h: 40 },
    cord: [[1592, 905], [1640, 930], [1690, 975], [1737, 990]],
    bells: [{ c: [165, 183], r: 33 }, { c: [630, 793], r: 30 }],
    chime: { x0: 735, x1: 755, y0: 340, y1: 555, hang: [745, 315] },
    wood: [[1031, 305], [1111, 328], [1101, 368], [1020, 346]],
    pads: [{ cx: 212, top: 881, w: 58, h: 26 }, { cx: 1420, top: 851, w: 52, h: 24 }],
    plates: [{ x0: 1466, y0: 497, x1: 1500, y1: 527 }],
    brackets: [{ x0: 106, y0: 342, x1: 140, y1: 392 }],
    harp: { rods: [702, 724, 747, 769, 790, 813, 835, 857, 879, 900], topL: 585, topR: 617, bottom: 748, x0: 698, x1: 990 },
    liftGuide: [[1502, 168], [1502, 935]],
  };

  return {
    rails, rotors, helices, funnels, solids, lift, deco,
    bounds: [60, 40, 1700, 1060],
    respawnRail: 'BC',
    size: [1737, 1158],
  };
}
