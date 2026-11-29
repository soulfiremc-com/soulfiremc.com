export type TeamId = 0 | 1;
export type SelectionPressure = "balanced" | "build" | "battle";
export type ResourceKind = "wood" | "stone";
export type Point = readonly [number, number];

export type Genome = {
  aggression: number;
  building: number;
  caution: number;
};

export type SimulationTile = {
  id: string;
  x: number;
  z: number;
  height: number;
  material: "grass" | "stone" | "sand" | "water";
  resource: ResourceKind | null;
  quantity: number;
  structure: { kind: "wall" | "bridge"; team: TeamId; health: number } | null;
  hazard?: "scorch" | "lava";
  torch?: boolean;
  fire?: number;
};

export type BotTask =
  | "gather"
  | "deliver"
  | "craft"
  | "build"
  | "attack"
  | "defend"
  | "retreat"
  | "flee"
  | "idle"
  | "dead";

export type SimulationBot = {
  id: string;
  team: TeamId;
  x: number;
  z: number;
  health: number;
  wood: number;
  stone: number;
  tool: "none" | "pickaxe" | "sword";
  task: BotTask;
  genome: Genome;
  fitness: number;
  parentId: string | null;
  facing: Point;
  action: number;
  hurt: number;
};

export type SimulationTeam = {
  id: TeamId;
  home: Point;
  wood: number;
  stone: number;
  wins: number;
};

export type SimulationEvent = {
  id: number;
  kind:
    | "mine"
    | "build"
    | "craft"
    | "hit"
    | "defeat"
    | "explode"
    | "lightning"
    | "spawn";
  x: number;
  z: number;
  team: TeamId;
  age: number;
  power?: number | undefined;
};

export type SimulationMob = {
  id: number;
  kind: "creeper" | "skeleton" | "zombie";
  x: number;
  z: number;
  health: number;
  facing: Point;
  fuse: number;
  cooldown: number;
  hurt: number;
};

export type PrimedCharge = {
  id: number;
  x: number;
  z: number;
  fuse: number;
  owner: string | null;
  chain: number;
  originX: number;
  originZ: number;
  flight: number;
  /** Blast radius in tiles. */
  power: number;
};

/** What makes one round differ from the next. Rolled when a round starts. */
export type AdventureMood = {
  /** Multiplier for every blast radius. */
  blast: number;
  /** Multipliers for the time between mob waves, sieges and lava spread. */
  waveGap: number;
  siegeGap: number;
  lavaGap: number;
  /** Seconds between lightning bolts in a storm. */
  boltGap: number;
  /** Seconds a storm lasts, and the calm seconds after it. */
  stormLength: number;
  stormGap: number;
  /** Round progress, from 0 to 1, at which dusk and dawn begin. */
  dusk: number;
  dawn: number;
};

export type SimulationArrow = {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  stuck: boolean;
};

export type AdventureState = {
  enabled: boolean;
  mood: AdventureMood;
  rng: number;
  nextId: number;
  night: number;
  storm: number;
  charges: PrimedCharge[];
  mobs: SimulationMob[];
  arrows: SimulationArrow[];
  nextWave: number;
  nextSiege: number;
  nextStorm: number;
  nextBolt: number;
  nextLava: number;
  breachReadyAt: number;
  stormReadyAt: number;
};

export type SimulationMetrics = {
  gathered: number;
  crafted: number;
  built: number;
  destroyed: number;
  hits: number;
};

export type SimulationState = {
  seed: number;
  generation: number;
  elapsed: number;
  roundDuration: number;
  pressure: SelectionPressure;
  tiles: SimulationTile[];
  bots: SimulationBot[];
  teams: [SimulationTeam, SimulationTeam];
  events: SimulationEvent[];
  metrics: SimulationMetrics;
  terrainVersion: number;
  adventure: AdventureState;
};

export type SimulationSummary = {
  generation: number;
  remaining: number;
  alive: [number, number];
  traits: [Genome, Genome];
  metrics: SimulationMetrics;
  pressure: SelectionPressure;
  night: number;
  storm: boolean;
  canBreach: boolean;
  /** Seconds until TNT recharges after a blast. 0 when it is not recharging. */
  breachIn: number;
  canStorm: boolean;
};
