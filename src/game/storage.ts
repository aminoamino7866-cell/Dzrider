import { BIKES, type BikeId, type GameMode, type MapId, type VinylId } from './config';

export interface GhostSample {
  d: number; // distanceM
  x: number; // laneOffset
  l: number; // leanRad
  w: number; // wheeliePitchRad
}

export interface SavedProfile {
  bestScore: number;
  bestDistanceM: number;
  bestSprintTimeSec: number | null;
  lastMapId: MapId;
  lastBikeId: BikeId;
  lastMode: GameMode;
  muted: boolean;
  customBodyHex: number | null;
  customVinylId: VinylId;
  ghostRuns: Partial<Record<MapId, { score: number; samples: GhostSample[] }>>;
}

const STORAGE_KEY = 'dz_rider_profile_v1';

const DEFAULT_PROFILE: SavedProfile = {
  bestScore: 0,
  bestDistanceM: 0,
  bestSprintTimeSec: null,
  lastMapId: 'oran',
  lastBikeId: 'tmax',
  lastMode: 'endless',
  muted: false,
  customBodyHex: null,
  customVinylId: 'none',
  ghostRuns: {},
};

const VALID_VINYLS = new Set<VinylId>(['none', 'racing_stripe', 'algeria_shield', 'gold_flames']);

export function loadProfile(): SavedProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, ghostRuns: {} };
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    const validBike = parsed.lastBikeId && parsed.lastBikeId in BIKES ? parsed.lastBikeId : 'tmax';
    const validVinyl = parsed.customVinylId && VALID_VINYLS.has(parsed.customVinylId) ? parsed.customVinylId : 'none';
    return {
      bestScore: typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
      bestDistanceM: typeof parsed.bestDistanceM === 'number' && Number.isFinite(parsed.bestDistanceM) ? Math.max(0, parsed.bestDistanceM) : 0,
      bestSprintTimeSec: typeof parsed.bestSprintTimeSec === 'number' && Number.isFinite(parsed.bestSprintTimeSec) ? parsed.bestSprintTimeSec : null,
      lastMapId:
        parsed.lastMapId === 'oran' ||
        parsed.lastMapId === 'corniche' ||
        parsed.lastMapId === 'hoggar' ||
        parsed.lastMapId === 'constantine'
          ? parsed.lastMapId
          : 'oran',
      lastBikeId: validBike,
      lastMode:
        parsed.lastMode === 'endless' || parsed.lastMode === 'sprint' || parsed.lastMode === 'pursuit'
          ? parsed.lastMode
          : 'endless',
      muted: Boolean(parsed.muted),
      customBodyHex: typeof parsed.customBodyHex === 'number' && Number.isFinite(parsed.customBodyHex) ? parsed.customBodyHex : null,
      customVinylId: validVinyl,
      ghostRuns: parsed.ghostRuns && typeof parsed.ghostRuns === 'object' ? parsed.ghostRuns : {},
    };
  } catch {
    return { ...DEFAULT_PROFILE, ghostRuns: {} };
  }
}

export function saveProfile(profile: SavedProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
