/** Every gameplay tuning value lives here. Units: metres, seconds, radians. */
export * from './style';

export type GravityLevel = 'low' | 'normal' | 'high';

export interface GravityConfig {
  lowStrength: number;
  defaultStrength: number;
  highStrength: number;
  /** Pull used while travelling to a newly selected surface. */
  shiftStrength: number;
  /** How fast the gravity vector turns, rad/s. */
  directionTransitionRate: number;
  energyCapacity: number;
  energyRegenerationRate: number;
  shiftEnergyCost: number;
  shiftCooldownMs: number;
  /** Maximum distance to a selectable surface. */
  targetRange: number;
}

export const GRAVITY: GravityConfig = {
  lowStrength: 13,
  defaultStrength: 32,
  highStrength: 58,
  shiftStrength: 46,
  directionTransitionRate: 7.5,
  energyCapacity: 100,
  energyRegenerationRate: 15,
  shiftEnergyCost: 28,
  shiftCooldownMs: 420,
  targetRange: 48,
};

export interface VehicleConfig {
  id: string;
  name: string;
  tagline: string;
  acceleration: number;
  braking: number;
  maxSpeed: number;
  /** Yaw rate at low speed, rad/s. */
  steeringResponse: number;
  /** Rate at which sideways velocity is removed, 1/s. */
  grip: number;
  airControl: number;
  /** Hover spring stiffness. */
  surfaceAdhesion: number;
  boostForce: number;
  /** Seconds that one full boost burns. */
  boostCapacity: number;
  gravityTransition: number;
  energyRegen: number;
  color: number;
}

export const VEHICLES: VehicleConfig[] = [
  {
    id: 'kestrel',
    name: 'Kestrel',
    tagline: 'Balanced. Forgives a late shift.',
    acceleration: 30,
    braking: 48,
    maxSpeed: 72,
    steeringResponse: 1.75,
    grip: 6.5,
    airControl: 0.55,
    surfaceAdhesion: 120,
    boostForce: 34,
    boostCapacity: 2.4,
    gravityTransition: 1,
    energyRegen: 1,
    color: 0x2fc4e8,
  },
  {
    id: 'anvil',
    name: 'Anvil',
    tagline: 'Highest top speed. Turns like it means it.',
    acceleration: 25,
    braking: 42,
    maxSpeed: 77,
    steeringResponse: 1.5,
    grip: 5.6,
    airControl: 0.4,
    surfaceAdhesion: 135,
    boostForce: 38,
    boostCapacity: 2.8,
    gravityTransition: 0.85,
    energyRegen: 0.85,
    color: 0xe8a13a,
  },
  {
    id: 'wisp',
    name: 'Wisp',
    tagline: 'Flips fastest, recharges fastest.',
    acceleration: 34,
    braking: 54,
    maxSpeed: 69,
    steeringResponse: 2,
    grip: 7.4,
    airControl: 0.8,
    surfaceAdhesion: 110,
    boostForce: 30,
    boostCapacity: 2,
    gravityTransition: 1.3,
    energyRegen: 1.35,
    color: 0xd7e3ea,
  },
  {
    id: 'mantis',
    name: 'Mantis',
    tagline: 'Sharpest in corners. Slow to wind up.',
    acceleration: 28,
    braking: 56,
    maxSpeed: 70,
    steeringResponse: 2.1,
    grip: 7.9,
    airControl: 0.7,
    surfaceAdhesion: 125,
    boostForce: 30,
    boostCapacity: 2.1,
    gravityTransition: 1.1,
    energyRegen: 1.05,
    color: 0x7ed957,
  },
  {
    id: 'comet',
    name: 'Comet',
    tagline: 'All boost. Spend the tank wisely.',
    acceleration: 29,
    braking: 44,
    maxSpeed: 71,
    steeringResponse: 1.65,
    grip: 6,
    airControl: 0.5,
    surfaceAdhesion: 115,
    boostForce: 46,
    boostCapacity: 3.3,
    gravityTransition: 1,
    energyRegen: 0.9,
    color: 0xff6b5e,
  },
  {
    id: 'bulwark',
    name: 'Bulwark',
    tagline: 'Launches hard and sticks to anything.',
    acceleration: 37,
    braking: 50,
    maxSpeed: 68,
    steeringResponse: 1.7,
    grip: 7,
    airControl: 0.45,
    surfaceAdhesion: 145,
    boostForce: 32,
    boostCapacity: 2.2,
    gravityTransition: 0.95,
    energyRegen: 1.1,
    color: 0xb08cff,
  },
];

export const HANDLING = {
  tickRate: 60,
  hoverHeight: 1.1,
  /** Above this height the surface no longer holds the vehicle. */
  captureHeight: 3.6,
  hoverDamping: 15,
  /** Largest pull the surface itself exerts, separate from gravity. */
  adhesionLimit: 60,
  /** Share of steering left at top speed. */
  highSpeedSteer: 0.56,
  driftGrip: 0.3,
  driftSteer: 1.45,
  railRestitution: 0.3,
  railDrag: 0.9,
  coastDrag: 0.16,
  /** Engine response to throttle, 1/s. */
  spoolUp: 5,
  spoolDown: 9,
  /** Share of speed lost to sideways grip that is handed back along the nose. */
  cornerCarry: 0.66,
  /** Pull of the planet along a slope, m/s²: climbs cost speed and descents give it back. */
  slopePull: 6,
  /** Extra grip from downforce at top speed, as a share. */
  aeroGrip: 0.2,
  /** Extra top speed deep in a slipstream, m/s. */
  draftSpeed: 5,
  draftRange: 30,
  reverseSpeed: 16,
  boostSpeedBonus: 20,
  /** Share of the boost that loads each second. It fires only when full, so this is the wait between boosts. */
  boostRecharge: 0.13,
  /** Extra loading while drifting, as a reward for taking corners well. */
  boostDrift: 0.16,
  padImpulse: 62,
  padDuration: 0.9,
  /** Multipliers for holding low or high gravity. */
  level: {
    low: { grip: 0.6, speed: 1.05 },
    normal: { grip: 1, speed: 1 },
    high: { grip: 1.5, speed: 0.91 },
  } satisfies Record<GravityLevel, { grip: number; speed: number }>,
};

/** How far the fall protection goes. It only ever acts when a fall is otherwise certain. */
export const ASSIST = {
  /** Shift by itself once the surface has this many seconds left. */
  lastChance: 0.8,
  /** Airborne with nothing underneath for this long before reaching for a surface. */
  rescueAfter: 0.12,
  /** Shift after pressing against the next wall for this long, s. */
  lean: 0.25,
  /** Under power but not moving for this long before sliding round a barrier, s. */
  blocked: 1,
  /** Slowest crossing of a gap, m/s. */
  gapSpeed: 34,
};

export const RACE = {
  laps: 3,
  /** A full race lasts at least this long, s, for a driver who averages `fastest`, m/s. */
  fullTime: 300,
  fastest: 86,
  countdown: 3.2,
  respawnHold: 1.5,
  /** Airborne time over nothing before the recovery system steps in. */
  lostAfter: 1.5,
  lostDistance: 75,
  gateRadius: 30,
  gridSize: 6,
  /** Checkpoint mode: reference speed used to price each section, m/s. */
  rushPace: 47,
  rushStart: 9,
};
