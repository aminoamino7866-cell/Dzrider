export type MapId = 'oran' | 'corniche' | 'hoggar' | 'constantine';
export type BikeId = 'tmax' | 'sym_symphony' | 'vms_driver' | 'cuxi' | 'superbike' | 'rally';
export type GameMode = 'endless' | 'sprint' | 'pursuit';
export type CameraMode = 'chase' | 'cockpit' | 'cinematic';
export type GamePhase = 'intro' | 'title' | 'playing' | 'paused' | 'victory' | 'gameover';
export type VinylId = 'none' | 'racing_stripe' | 'algeria_shield' | 'gold_flames';

export const PAINT_SWATCHES: { hex: number; css: string; nameAr: string }[] = [
  { hex: 0x0e1116, css: '#0e1116', nameAr: 'أسود مطفي' },
  { hex: 0x6f7882, css: '#6f7882', nameAr: 'رمادي ناردو' },
  { hex: 0xc8232c, css: '#c8232c', nameAr: 'أحمر رياضي' },
  { hex: 0x0b6ef6, css: '#0b6ef6', nameAr: 'أزرق ملكي' },
  { hex: 0x16a34a, css: '#16a34a', nameAr: 'أخضر جزائري' },
  { hex: 0xeab308, css: '#eab308', nameAr: 'ذهبي لامع' },
];

export const VINYL_OPTIONS: { id: VinylId; labelAr: string }[] = [
  { id: 'none', labelAr: 'أصلي' },
  { id: 'racing_stripe', labelAr: 'سباق' },
  { id: 'algeria_shield', labelAr: 'الجزائر' },
  { id: 'gold_flames', labelAr: 'ذهبي' },
];

export interface MapConfig {
  id: MapId;
  nameAr: string;
  regionAr: string;
  routeCode: string;
  destinationAr: string;
  destinationEn: string;
  signDistanceStartKm: number;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogDensity: number;
  sunElevation: number;
  sunAzimuth: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  terrainTint: number;
  signBgHex: string;
  roadWidth: number;
  laneWidth: number;
  curveAmpA: number;
  curveFreqA: number;
  curveAmpB: number;
  curveFreqB: number;
  hillAmpA: number;
  hillFreqA: number;
  hillAmpB: number;
  hillFreqB: number;
  ambientTrafficDensity: number;
  accentHex: string;
}

export interface BikeConfig {
  id: BikeId;
  nameAr: string;
  classAr: string;
  topSpeedKmh: number;
  nitroTopSpeedKmh: number;
  accelRate: number; // m/s^2
  brakeRate: number; // m/s^2
  handling: number; // lateral responsiveness
  maxLeanRad: number;
  nitroCapacity: number;
  nitroDrainRate: number;
  nitroRegenRate: number;
  bodyHex: number;
  accentHex: number;
  trimHex: number;
  seatHeight: number;
  statSpeed: number; // 1-100
  statAccel: number; // 1-100
  statHandling: number; // 1-100
}

export const ROAD_WIDTH = 13.8; // 3 generous highway lanes + narrow shoulders
export const LANE_WIDTH = 3.85;
export const LANE_CENTERS = [-LANE_WIDTH, 0, LANE_WIDTH] as const;
export const PLAYABLE_HALF_WIDTH = ROAD_WIDTH * 0.5 - 0.9; // Safe asphalt limit
export const PLAYER_COLLISION_HALF_WIDTH = 0.58;
export const PLAYER_COLLISION_HALF_LENGTH = 1.25;
export const MAX_INTEGRITY = 3;
export const INVULNERABLE_DURATION = 1.85;
export const HITSTOP_CRASH_SEC = 0.065;
export const HITSTOP_NEARMISS_SEC = 0.018;
export const NEAR_MISS_MARGIN_X = 2.05;
export const NEAR_MISS_MARGIN_Z = 3.2;
export const NEAR_MISS_MIN_SPEED_KMH = 75;
export const COMBO_TIMEOUT_SEC = 4.2;

export const SPRINT_CHECKPOINT_SPACING_M = 850;
export const SPRINT_TOTAL_CHECKPOINTS = 5;
export const SPRINT_START_TIME_SEC = 34;
export const SPRINT_BONUS_TIME_SEC = 18;

// Projeto Grau wheelie balance & flip-over physics constants (degrees)
export const GRAU_SWEETSPOT_MIN_DEG = 26;
export const GRAU_SWEETSPOT_MAX_DEG = 49;
export const GRAU_DANGER_MIN_DEG = 50;
export const GRAU_FLIP_ANGLE_DEG = 66;
export const GRAU_MIN_SPEED_KMH = 22;

export const TEXTURE_PATHS = {
  asphalt: '/src/assets/images/tex_algerian_asphalt_1798072015136.jpg',
  sand: '/src/assets/images/tex_sahara_sand_1798072015133.jpg',
  rock: '/src/assets/images/tex_atlas_rock_1798072014903.jpg',
} as const;

export const MAPS: Record<MapId, MapConfig> = {
  oran: {
    id: 'oran',
    nameAr: 'كورنيش وهران',
    regionAr: 'واجهة البحر والمنحدرات — وهران',
    routeCode: 'W16',
    destinationAr: 'وهران · عين الترك',
    destinationEn: 'ORAN - FRONT DE MER',
    signDistanceStartKm: 42,
    skyTopColor: '#1357a6',
    skyHorizonColor: '#69a8e6',
    fogColor: '#4c94db',
    fogDensity: 0,
    sunElevation: 19.0,
    sunAzimuth: 138,
    keyLightColor: 0xffd29e,
    keyLightIntensity: 3.1,
    hemiSkyColor: 0x7cb9f2,
    hemiGroundColor: 0x6e5238,
    hemiIntensity: 1.05,
    terrainTint: 0xe2d6c4,
    signBgHex: '#0d6b38',
    roadWidth: ROAD_WIDTH,
    laneWidth: LANE_WIDTH,
    curveAmpA: 14,
    curveFreqA: 0.0025,
    curveAmpB: 5.5,
    curveFreqB: 0.0068,
    hillAmpA: 3.0,
    hillFreqA: 0.0030,
    hillAmpB: 1.2,
    hillFreqB: 0.0075,
    ambientTrafficDensity: 1.1,
    accentHex: '#3b82f6',
  },
  corniche: {
    id: 'corniche',
    nameAr: 'كورنيش بجاية',
    regionAr: 'طريق الساحل — بجاية وجيجل',
    routeCode: 'N43',
    destinationAr: 'جيجل · بجاية',
    destinationEn: 'BEJAIA - JIJEL',
    signDistanceStartKm: 64,
    skyTopColor: '#154e94',
    skyHorizonColor: '#6da9e2',
    fogColor: '#5293d4',
    fogDensity: 0,
    sunElevation: 16.5,
    sunAzimuth: 146,
    keyLightColor: 0xffc688,
    keyLightIntensity: 3.15,
    hemiSkyColor: 0x7ab4ee,
    hemiGroundColor: 0x734b34,
    hemiIntensity: 1.05,
    terrainTint: 0xd0bda2,
    signBgHex: '#0d6b38',
    roadWidth: ROAD_WIDTH,
    laneWidth: LANE_WIDTH,
    curveAmpA: 15,
    curveFreqA: 0.0028,
    curveAmpB: 6,
    curveFreqB: 0.0072,
    hillAmpA: 3.4,
    hillFreqA: 0.0034,
    hillAmpB: 1.4,
    hillFreqB: 0.0081,
    ambientTrafficDensity: 1.0,
    accentHex: '#0ea5e9',
  },
  hoggar: {
    id: 'hoggar',
    nameAr: 'صحراء الهقار',
    regionAr: 'طريق تمنراست — الصحراء الكبرى',
    routeCode: 'N1',
    destinationAr: 'تمنراست · أسكرم',
    destinationEn: 'TAMANRASSET',
    signDistanceStartKm: 185,
    skyTopColor: '#184b8a',
    skyHorizonColor: '#78aee0',
    fogColor: '#5d98d4',
    fogDensity: 0,
    sunElevation: 20.0,
    sunAzimuth: 128,
    keyLightColor: 0xffcf94,
    keyLightIntensity: 3.15,
    hemiSkyColor: 0x8bc0f4,
    hemiGroundColor: 0xa86432,
    hemiIntensity: 1.05,
    terrainTint: 0xffffff,
    signBgHex: '#0d6b38',
    roadWidth: ROAD_WIDTH,
    laneWidth: LANE_WIDTH,
    curveAmpA: 11,
    curveFreqA: 0.0021,
    curveAmpB: 4.5,
    curveFreqB: 0.0054,
    hillAmpA: 2.8,
    hillFreqA: 0.0025,
    hillAmpB: 1.2,
    hillFreqB: 0.0063,
    ambientTrafficDensity: 0.85,
    accentHex: '#d97706',
  },
  constantine: {
    id: 'constantine',
    nameAr: 'جسور قسنطينة',
    regionAr: 'مرتفعات الأطلس ومضيق الشفة',
    routeCode: 'A1',
    destinationAr: 'قسنطينة · وسط المدينة',
    destinationEn: 'CONSTANTINE',
    signDistanceStartKm: 28,
    skyTopColor: '#195491',
    skyHorizonColor: '#7db5e8',
    fogColor: '#66a3dc',
    fogDensity: 0,
    sunElevation: 28,
    sunAzimuth: 142,
    keyLightColor: 0xfff0d4,
    keyLightIntensity: 2.85,
    hemiSkyColor: 0x99cef8,
    hemiGroundColor: 0x757a62,
    hemiIntensity: 1.05,
    terrainTint: 0xd9d3c3,
    signBgHex: '#154d8a',
    roadWidth: ROAD_WIDTH,
    laneWidth: LANE_WIDTH,
    curveAmpA: 17,
    curveFreqA: 0.0031,
    curveAmpB: 7,
    curveFreqB: 0.0069,
    hillAmpA: 4.2,
    hillFreqA: 0.0036,
    hillAmpB: 1.8,
    hillFreqB: 0.0079,
    ambientTrafficDensity: 1.15,
    accentHex: '#16a34a',
  },
};

export const MAP_ORDER: MapId[] = ['oran', 'corniche', 'hoggar', 'constantine'];

export const BIKES: Record<BikeId, BikeConfig> = {
  tmax: {
    id: 'tmax',
    nameAr: 'تي ماكس 560',
    classAr: 'ماكسي سكوتر المدينة والطريق',
    topSpeedKmh: 234, // 6500 cm/s from AlgerianMotoPawn
    nitroTopSpeedKmh: 288,
    accelRate: 24.5,
    brakeRate: 28,
    handling: 13.2,
    maxLeanRad: 0.663, // 38 deg lean angle in turns
    nitroCapacity: 100,
    nitroDrainRate: 30,
    nitroRegenRate: 5.5,
    bodyHex: 0x0e1116, // Deep stealth matte-black sport bodywork (T-MAX reference)
    accentHex: 0x0a56d6, // Deep metallic dark racing-blue rims
    trimHex: 0x1e242d,
    seatHeight: 0.80,
    statSpeed: 82,
    statAccel: 88,
    statHandling: 94,
  },
  sym_symphony: {
    id: 'sym_symphony',
    nameAr: 'سيم سيمفوني',
    classAr: 'سكوتر المدينة — رمادي ناردو',
    topSpeedKmh: 168,
    nitroTopSpeedKmh: 212,
    accelRate: 21.5,
    brakeRate: 27,
    handling: 14.4,
    maxLeanRad: 0.62,
    nitroCapacity: 100,
    nitroDrainRate: 27,
    nitroRegenRate: 6.2,
    bodyHex: 0x6f7882, // Nardo grey glossy paint (Photo 1)
    accentHex: 0x8e2932, // Crimson red grips / seat cover feel
    trimHex: 0xd0d6dc, // Chrome V-grille nose trim
    seatHeight: 0.79,
    statSpeed: 68,
    statAccel: 76,
    statHandling: 96,
  },
  vms_driver: {
    id: 'vms_driver',
    nameAr: 'VMS درايفر',
    classAr: 'سكوتر الشارع الرياضي',
    topSpeedKmh: 192,
    nitroTopSpeedKmh: 238,
    accelRate: 23.8,
    brakeRate: 29,
    handling: 14.2,
    maxLeanRad: 0.66,
    nitroCapacity: 100,
    nitroDrainRate: 28,
    nitroRegenRate: 5.8,
    bodyHex: 0x101318, // Gloss jet-black sharp sport panels (Photo 3)
    accentHex: 0xbec5cc, // Brushed silver lower fairing accents
    trimHex: 0xdc2626, // Red rear reflector & accents
    seatHeight: 0.78,
    statSpeed: 76,
    statAccel: 84,
    statHandling: 95,
  },
  cuxi: {
    id: 'cuxi',
    nameAr: 'كوكسي 115',
    classAr: 'سكوتر كلاسيكي مدمج',
    topSpeedKmh: 145,
    nitroTopSpeedKmh: 186,
    accelRate: 20.5,
    brakeRate: 26,
    handling: 15.0,
    maxLeanRad: 0.60,
    nitroCapacity: 95,
    nitroDrainRate: 25,
    nitroRegenRate: 7.0,
    bodyHex: 0x7b848e, // Slate cement grey retro body (Photo 2)
    accentHex: 0xea7a15, // Amber vertical front turn signals
    trimHex: 0x181b20, // Matte-black skirt & floorboard
    seatHeight: 0.74,
    statSpeed: 58,
    statAccel: 74,
    statHandling: 99,
  },
  superbike: {
    id: 'superbike',
    nameAr: 'متين 1000RR',
    classAr: 'سوبر سبورت عالية السرعة',
    topSpeedKmh: 292,
    nitroTopSpeedKmh: 348,
    accelRate: 31.5, // ~3200 cm/s^2 feel
    brakeRate: 32,
    handling: 12.2,
    maxLeanRad: 0.72, // ~41 deg aggressive knee-down lean
    nitroCapacity: 100,
    nitroDrainRate: 34,
    nitroRegenRate: 4.8,
    bodyHex: 0xc8232c,
    accentHex: 0xf4f5f7,
    trimHex: 0x1d232a,
    seatHeight: 0.82,
    statSpeed: 98,
    statAccel: 96,
    statHandling: 86,
  },
  rally: {
    id: 'rally',
    nameAr: 'تينيري الصحراء',
    classAr: 'مغامرة ورالي الهقار',
    topSpeedKmh: 242,
    nitroTopSpeedKmh: 298,
    accelRate: 26.0,
    brakeRate: 29,
    handling: 13.8,
    maxLeanRad: 0.61, // ~35 deg rally lean
    nitroCapacity: 115,
    nitroDrainRate: 26,
    nitroRegenRate: 6.8,
    bodyHex: 0x185c37,
    accentHex: 0xe6e0d4,
    trimHex: 0x3b424c,
    seatHeight: 0.88,
    statSpeed: 88,
    statAccel: 86,
    statHandling: 96,
  },
};

export const BIKE_ORDER: BikeId[] = ['tmax', 'sym_symphony', 'vms_driver', 'cuxi', 'superbike', 'rally'];

export type TrafficVehicleId =
  | 'doblo'
  | 'peugeot207'
  | 'symbol'
  | 'leon'
  | 'logan'
  | 'van'
  | 'taxi'
  | 'sedan'
  | 'truck'
  | 'bike';

export interface TrafficArchetype {
  id: TrafficVehicleId;
  halfWidth: number;
  halfLength: number;
  height: number;
  baseSpeedKmh: number;
  speedVarianceKmh: number;
  colors: number[];
}

export const TRAFFIC_ARCHETYPES: Record<TrafficArchetype['id'], TrafficArchetype> = {
  doblo: {
    id: 'doblo',
    halfWidth: 0.93,
    halfLength: 2.22,
    height: 1.84,
    baseSpeedKmh: 94,
    speedVarianceKmh: 16,
    colors: [0xf1f4f7, 0xc8d0d8, 0x2a4b6e, 0xa82a2a],
  },
  peugeot207: {
    id: 'peugeot207',
    halfWidth: 0.87,
    halfLength: 2.02,
    height: 1.46,
    baseSpeedKmh: 108,
    speedVarianceKmh: 20,
    colors: [0xd5dce3, 0x1e242d, 0xa61f24, 0x22548c, 0xf2f4f6],
  },
  symbol: {
    id: 'symbol',
    halfWidth: 0.87,
    halfLength: 2.15,
    height: 1.50,
    baseSpeedKmh: 104,
    speedVarianceKmh: 18,
    colors: [0xedf1f5, 0xa7b2bd, 0x27303b, 0x6f2328, 0x2c4c70],
  },
  leon: {
    id: 'leon',
    halfWidth: 0.90,
    halfLength: 2.14,
    height: 1.44,
    baseSpeedKmh: 122,
    speedVarianceKmh: 24,
    colors: [0xdce2e8, 0xc81e24, 0x161b24, 0x1d5cb0, 0xf4f5f7],
  },
  logan: {
    id: 'logan',
    halfWidth: 0.88,
    halfLength: 2.16,
    height: 1.52,
    baseSpeedKmh: 100,
    speedVarianceKmh: 18,
    colors: [0xf0f2f4, 0x9aa4ae, 0x29333f, 0x3b4d3e, 0x763228],
  },
  van: {
    id: 'van',
    halfWidth: 0.93,
    halfLength: 2.22,
    height: 1.84,
    baseSpeedKmh: 94,
    speedVarianceKmh: 16,
    colors: [0xf1f4f7, 0xc8d0d8, 0x2a4b6e],
  },
  taxi: {
    id: 'taxi',
    halfWidth: 0.87,
    halfLength: 2.15,
    height: 1.50,
    baseSpeedKmh: 104,
    speedVarianceKmh: 18,
    colors: [0xeab308],
  },
  sedan: {
    id: 'sedan',
    halfWidth: 0.88,
    halfLength: 2.16,
    height: 1.50,
    baseSpeedKmh: 106,
    speedVarianceKmh: 20,
    colors: [0xb9c2c9, 0x24303e, 0x7a2626, 0xeae6dc, 0x284e3d],
  },
  truck: {
    id: 'truck',
    halfWidth: 1.24,
    halfLength: 5.2,
    height: 3.45,
    baseSpeedKmh: 76,
    speedVarianceKmh: 10,
    colors: [0xd9e0e5, 0xc9422b, 0x1e4e79],
  },
  bike: {
    id: 'bike',
    halfWidth: 0.45,
    halfLength: 1.15,
    height: 1.35,
    baseSpeedKmh: 118,
    speedVarianceKmh: 20,
    colors: [0x222933, 0x2563eb, 0x15803d],
  },
};
