import {
  BIKES,
  COMBO_TIMEOUT_SEC,
  GRAU_DANGER_MIN_DEG,
  GRAU_FLIP_ANGLE_DEG,
  GRAU_MIN_SPEED_KMH,
  GRAU_SWEETSPOT_MAX_DEG,
  GRAU_SWEETSPOT_MIN_DEG,
  INVULNERABLE_DURATION,
  MAX_INTEGRITY,
  NEAR_MISS_MARGIN_X,
  NEAR_MISS_MARGIN_Z,
  NEAR_MISS_MIN_SPEED_KMH,
  PLAYABLE_HALF_WIDTH,
  PLAYER_COLLISION_HALF_LENGTH,
  PLAYER_COLLISION_HALF_WIDTH,
  SPRINT_BONUS_TIME_SEC,
  SPRINT_CHECKPOINT_SPACING_M,
  SPRINT_START_TIME_SEC,
  SPRINT_TOTAL_CHECKPOINTS,
  TRAFFIC_ARCHETYPES,
  type BikeId,
  type GameMode,
  type TrafficArchetype,
} from './config';

export interface PlayerInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
  wheelie: boolean;
}

export interface TrafficBox {
  id: number;
  archetype: TrafficArchetype['id'];
  laneOffset: number;
  z: number;
  speedMs: number;
  nearMissed: boolean;
  collided: boolean;
}

export type GrauZone = 'grounded' | 'wheelie' | 'sweetspot' | 'danger';

export interface RunState {
  mode: GameMode;
  bikeId: BikeId;
  z: number;
  distanceM: number;
  laneOffset: number;
  lateralVel: number;
  speedMs: number;
  leanRad: number;
  driftSlipRad: number;
  wheeliePitchRad: number;
  wheelieAngleDeg: number;
  wheelieAngularVel: number;
  grauZone: GrauZone;
  grauDistanceM: number;
  drifting: boolean;
  nitro: number;
  nitroActive: boolean;
  integrity: number;
  invulnTimer: number;
  score: number;
  combo: number;
  comboTimer: number;
  nearMissCount: number;
  topSpeedKmh: number;
  gear: number;
  rpmRatio: number;
  elapsedSec: number;
  timeRemainingSec: number;
  checkpointsPassed: number;
  nextCheckpointM: number;
  hitstopTimer: number;
  // Police Pursuit & Stunt Park mode state
  airborneY: number;
  airborneVelY: number;
  jumpsCompleted: number;
  wantedLevel: number;
  policeGapM: number;
  bustedProgress: number;
  ended: 'none' | 'victory' | 'gameover';
}

export interface PhysicsEvents {
  crashed: boolean;
  flippedOver: boolean;
  nearMisses: number;
  checkpointReached: boolean;
  pickupCollected: boolean;
  stuntLanded: boolean;
  ended: 'none' | 'victory' | 'gameover';
}

export function createInitialRunState(mode: GameMode, bikeId: BikeId): RunState {
  const bike = BIKES[bikeId];
  return {
    mode,
    bikeId,
    z: 0,
    distanceM: 0,
    laneOffset: 0,
    lateralVel: 0,
    speedMs: 14, // rolling start (~50 km/h)
    leanRad: 0,
    driftSlipRad: 0,
    wheeliePitchRad: 0,
    wheelieAngleDeg: 0,
    wheelieAngularVel: 0,
    grauZone: 'grounded',
    grauDistanceM: 0,
    drifting: false,
    nitro: bike.nitroCapacity * 0.75,
    nitroActive: false,
    integrity: MAX_INTEGRITY,
    invulnTimer: 0,
    score: 0,
    combo: 0,
    comboTimer: 0,
    nearMissCount: 0,
    topSpeedKmh: 50,
    gear: 2,
    rpmRatio: 0.45,
    elapsedSec: 0,
    timeRemainingSec: SPRINT_START_TIME_SEC,
    checkpointsPassed: 0,
    nextCheckpointM: SPRINT_CHECKPOINT_SPACING_M,
    hitstopTimer: 0,
    airborneY: 0,
    airborneVelY: 0,
    jumpsCompleted: 0,
    wantedLevel: mode === 'pursuit' ? 1 : 0,
    policeGapM: 22,
    bustedProgress: 0,
    ended: 'none',
  };
}

export function msToKmh(speedMs: number): number {
  return speedMs * 3.6;
}

export function computeGearAndRpm(speedKmh: number, topSpeedKmh: number): { gear: number; rpmRatio: number } {
  const ratio = Math.max(0, Math.min(1.25, speedKmh / Math.max(100, topSpeedKmh)));
  const thresholds = [0.16, 0.34, 0.52, 0.70, 0.87, 1.3];
  let gear = 1;
  let prev = 0;
  for (let i = 0; i < thresholds.length; i++) {
    if (ratio <= thresholds[i]) {
      gear = i + 1;
      const span = Math.max(0.08, thresholds[i] - prev);
      const local = Math.max(0, Math.min(1, (ratio - prev) / span));
      return { gear, rpmRatio: 0.32 + local * 0.65 };
    }
    prev = thresholds[i];
  }
  return { gear: 6, rpmRatio: 0.94 };
}

export function checkVehicleCollision(
  playerLaneX: number,
  playerZ: number,
  traffic: TrafficBox
): boolean {
  const spec = TRAFFIC_ARCHETYPES[traffic.archetype];
  const dx = Math.abs(playerLaneX - traffic.laneOffset);
  const dz = Math.abs(playerZ - traffic.z);
  return (
    dx < PLAYER_COLLISION_HALF_WIDTH + spec.halfWidth * 0.86 &&
    dz < PLAYER_COLLISION_HALF_LENGTH + spec.halfLength * 0.86
  );
}

export function isNearMissCandidate(
  playerLaneX: number,
  playerZ: number,
  playerSpeedKmh: number,
  traffic: TrafficBox
): boolean {
  if (traffic.nearMissed || traffic.collided) return false;
  if (playerSpeedKmh < NEAR_MISS_MIN_SPEED_KMH) return false;
  const spec = TRAFFIC_ARCHETYPES[traffic.archetype];
  const dx = Math.abs(playerLaneX - traffic.laneOffset);
  const dz = Math.abs(playerZ - traffic.z);
  const minClearX = PLAYER_COLLISION_HALF_WIDTH + spec.halfWidth * 0.86;
  const maxNearX = spec.halfWidth + NEAR_MISS_MARGIN_X;
  return dx >= minClearX && dx <= maxNearX && dz < spec.halfLength + NEAR_MISS_MARGIN_Z;
}

export function classifyGrauZone(angleDeg: number): GrauZone {
  if (angleDeg < 8) return 'grounded';
  if (angleDeg < GRAU_SWEETSPOT_MIN_DEG) return 'wheelie';
  if (angleDeg <= GRAU_SWEETSPOT_MAX_DEG) return 'sweetspot';
  return 'danger';
}

export function triggerStuntRampLaunch(state: RunState): void {
  if (state.airborneY > 0.45) return;
  const bike = BIKES[state.bikeId];
  state.airborneY = 0.55;
  state.airborneVelY = Math.min(12.5, 6.8 + state.speedMs * 0.11);
  state.jumpsCompleted += 1;
  state.score += 350 * Math.max(1, state.combo);
  state.nitro = Math.min(bike.nitroCapacity, state.nitro + 20);
}

export function stepSimulation(
  state: RunState,
  input: PlayerInput,
  dtRaw: number
): { state: RunState; events: PhysicsEvents } {
  const events: PhysicsEvents = {
    crashed: false,
    flippedOver: false,
    nearMisses: 0,
    checkpointReached: false,
    pickupCollected: false,
    stuntLanded: false,
    ended: 'none',
  };

  if (state.ended !== 'none') {
    return { state, events };
  }

  const dt = Math.min(Math.max(dtRaw, 0), 0.05);
  const bike = BIKES[state.bikeId];
  const next = state;
  next.elapsedSec += dt;

  if (next.invulnTimer > 0) {
    next.invulnTimer = Math.max(0, next.invulnTimer - dt);
  }

  if (next.comboTimer > 0) {
    next.comboTimer = Math.max(0, next.comboTimer - dt);
    if (next.comboTimer === 0) {
      next.combo = 0;
    }
  }

  // Nitro consumption & trickle regen (only active when not trying to brake-save a wheelie)
  const canUseNitro = input.nitro && next.nitro > 4 && !input.brake && next.speedMs > 12;
  next.nitroActive = canUseNitro;
  if (canUseNitro) {
    next.nitro = Math.max(0, next.nitro - bike.nitroDrainRate * dt);
  } else {
    next.nitro = Math.min(bike.nitroCapacity, next.nitro + bike.nitroRegenRate * dt);
  }

  // Forward speed dynamics
  const maxSpeedMs = (canUseNitro ? bike.nitroTopSpeedKmh : bike.topSpeedKmh) / 3.6;
  const cruiseMinMs = 15.5;

  if (canUseNitro) {
    next.speedMs += bike.accelRate * 1.6 * dt;
  } else if (input.throttle) {
    const torqueCurve = 1.0 - 0.35 * Math.pow(next.speedMs / maxSpeedMs, 1.8);
    next.speedMs += bike.accelRate * Math.max(0.28, torqueCurve) * dt;
  } else if (input.brake) {
    // Lighter speed drop if using rear brake purely to save a wheelie
    next.speedMs -= (next.wheelieAngleDeg > 14 ? bike.brakeRate * 0.42 : bike.brakeRate) * dt;
  } else {
    if (next.speedMs > cruiseMinMs) {
      next.speedMs -= 6.0 * dt;
    } else {
      next.speedMs += 4.5 * dt;
    }
  }
  next.speedMs = Math.max(8.5, Math.min(maxSpeedMs, next.speedMs));

  const speedKmh = msToKmh(next.speedMs);

  // Steering + smooth rear-wheel drift physics when braking or boosting during a turn
  const steerDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  next.drifting = steerDir !== 0 && speedKmh > 52 && (input.brake || input.nitro);
  const driftBoost = next.drifting ? 1.24 : 1.0;
  const speedSteerFactor = 0.72 + Math.min(0.45, next.speedMs / 75);
  const targetLatVel = steerDir * bike.handling * speedSteerFactor * driftBoost;
  const latResp = next.drifting ? 7.5 : steerDir !== 0 ? 10.8 : 13.5;
  next.lateralVel += (targetLatVel - next.lateralVel) * (1 - Math.exp(-latResp * dt));
  next.laneOffset += next.lateralVel * dt;

  // Guardrail soft deflection
  if (next.laneOffset < -PLAYABLE_HALF_WIDTH) {
    next.laneOffset = -PLAYABLE_HALF_WIDTH;
    if (next.lateralVel < 0) next.lateralVel *= -0.25;
  } else if (next.laneOffset > PLAYABLE_HALF_WIDTH) {
    next.laneOffset = PLAYABLE_HALF_WIDTH;
    if (next.lateralVel > 0) next.lateralVel *= -0.25;
  }

  // Realistic motorcycle lean angle (roll around local Z)
  const speedRatio = Math.min(1, next.speedMs / 46);
  const targetLean = -steerDir * bike.maxLeanRad * (0.48 + 0.52 * speedRatio) * (next.drifting ? 1.08 : 1.0);
  const leanResp = steerDir !== 0 ? 8.8 : 9.4;
  next.leanRad += (targetLean - next.leanRad) * (1 - Math.exp(-leanResp * dt));

  // Rear tire drift yaw slip angle for smooth drifting feel
  const targetSlip = next.drifting ? -steerDir * 0.28 : 0;
  next.driftSlipRad += (targetSlip - next.driftSlipRad) * (1 - Math.exp(-9.0 * dt));

  // Projeto Grau controllable wheelie balance physics!
  // Holding wheelie (Space/E/Q) applies lift torque; rear brake (S/Down) instantly saves balance;
  // gravity tries to drop the front wheel below ~34 deg and pulls backward past ~42 deg (risk of flip!)
  const canPullWheelie = speedKmh >= GRAU_MIN_SPEED_KMH;
  let angAccel = 0;

  if (input.brake && next.wheelieAngleDeg > 2) {
    // Rear brake balance-save drops nose firmly & reliably
    angAccel = -148;
  } else if (input.wheelie && canPullWheelie) {
    // Controllable lift torque — stronger at low angle, balances sensitively near sweetspot
    const liftTorque = 68 + (input.throttle ? 24 : 0) + (canUseNitro ? 18 : 0);
    angAccel += liftTorque;
  } else {
    // Natural gravity return torque below balance point, tipping backward above ~44 deg!
    if (next.wheelieAngleDeg > 44) {
      angAccel += (next.wheelieAngleDeg - 44) * 3.1;
    } else if (next.wheelieAngleDeg > 0) {
      angAccel -= 58;
    }
  }

  // Slight angular damping keeps balance tunable by tapping Space/E and Brake!
  next.wheelieAngularVel += angAccel * dt;
  next.wheelieAngularVel *= Math.exp(-3.4 * dt);
  next.wheelieAngleDeg += next.wheelieAngularVel * dt;

  // Check real flip-over crash if balance exceeds danger limit!
  if (next.wheelieAngleDeg >= GRAU_FLIP_ANGLE_DEG) {
    next.wheelieAngleDeg = 0;
    next.wheelieAngularVel = 0;
    next.grauZone = 'grounded';
    events.flippedOver = true;
    events.crashed = true;
    if (next.invulnTimer <= 0) {
      next.integrity = Math.max(0, next.integrity - 1);
      next.invulnTimer = INVULNERABLE_DURATION;
      next.combo = 0;
      next.comboTimer = 0;
      next.speedMs = Math.max(10, next.speedMs * 0.42);
      if (next.integrity <= 0) {
        next.ended = 'gameover';
        events.ended = 'gameover';
      }
    }
  }

  // Clamp front wheel cleanly to ground (tiny brake dive allowed when grounded)
  if (next.wheelieAngleDeg < 0) {
    next.wheelieAngleDeg = 0;
    if (next.wheelieAngularVel < 0) next.wheelieAngularVel = 0;
  }

  next.grauZone = classifyGrauZone(next.wheelieAngleDeg);

  // Convert wheelie degrees to pitch radians (+ small torque squat / nose dive when grounded)
  const brakeDive = next.wheelieAngleDeg < 1 && input.brake ? -0.065 : 0;
  const accelSquat = next.wheelieAngleDeg < 1 && input.throttle && next.speedMs < 34 ? 0.045 : 0;
  next.wheeliePitchRad = (next.wheelieAngleDeg * Math.PI) / 180 + brakeDive + accelSquat;

  // Advance forward along -Z
  const dz = next.speedMs * dt;
  next.z -= dz;
  next.distanceM += dz;

  if (speedKmh > next.topSpeedKmh) {
    next.topSpeedKmh = speedKmh;
  }

  const gr = computeGearAndRpm(speedKmh, bike.topSpeedKmh);
  next.gear = gr.gear;
  next.rpmRatio = gr.rpmRatio;

  // Distance + Projeto Grau wheelie + drift scoring!
  let mult = 1.0;
  if (next.grauZone === 'wheelie') {
    mult = 1.55;
    next.grauDistanceM += dz;
  } else if (next.grauZone === 'sweetspot') {
    mult = 2.6;
    next.grauDistanceM += dz;
    next.nitro = Math.min(bike.nitroCapacity, next.nitro + 6.5 * dt);
  } else if (next.grauZone === 'danger') {
    mult = 3.2;
    next.grauDistanceM += dz;
  }
  if (next.drifting) mult += 0.65;
  if (next.nitroActive) mult *= 1.25;

  next.score += dz * 0.85 * (1 + speedKmh / 190) * mult;

  // Checkpoints & Sprint Mode timer
  if (next.distanceM >= next.nextCheckpointM) {
    next.checkpointsPassed += 1;
    next.nextCheckpointM += SPRINT_CHECKPOINT_SPACING_M;
    next.score += 500;
    next.nitro = Math.min(bike.nitroCapacity, next.nitro + 25);
    events.checkpointReached = true;

    if (next.mode === 'sprint') {
      next.timeRemainingSec += SPRINT_BONUS_TIME_SEC;
      if (next.checkpointsPassed >= SPRINT_TOTAL_CHECKPOINTS) {
        next.ended = 'victory';
        events.ended = 'victory';
      }
    }
  }

  if (next.mode === 'sprint' && next.ended === 'none') {
    next.timeRemainingSec = Math.max(0, next.timeRemainingSec - dt);
    if (next.timeRemainingSec <= 0) {
      next.ended = 'gameover';
      events.ended = 'gameover';
    }
  }

  // Airborne stunt jump arc physics (used by Stunt Ramps in Pursuit mode)
  if (next.airborneY > 0 || next.airborneVelY > 0) {
    next.airborneVelY -= 21.5 * dt;
    next.airborneY += next.airborneVelY * dt;
    if (next.airborneY <= 0) {
      next.airborneY = 0;
      next.airborneVelY = 0;
      events.stuntLanded = true;
    }
  }

  // Police Pursuit rubber-banding & wanted heat system
  if (next.mode === 'pursuit' && next.ended === 'none') {
    next.wantedLevel = Math.min(5, 1 + Math.floor((next.distanceM + next.jumpsCompleted * 450) / 850));
    const policeTargetSpeedMs = (118 + next.wantedLevel * 18) / 3.6;
    const speedDelta = next.speedMs - policeTargetSpeedMs;
    next.policeGapM = Math.max(1.8, Math.min(72, next.policeGapM + speedDelta * dt * 0.85));

    if (next.policeGapM <= 5.5 && speedKmh < 96) {
      next.bustedProgress = Math.min(1, next.bustedProgress + dt * 0.42);
      if (next.bustedProgress >= 1) {
        next.ended = 'gameover';
        events.ended = 'gameover';
      }
    } else {
      next.bustedProgress = Math.max(0, next.bustedProgress - dt * 0.35);
    }
  }

  return { state: next, events };
}

export function applyTrafficInteractions(
  state: RunState,
  trafficList: TrafficBox[]
): { crashed: boolean; nearMisses: number; ended: 'none' | 'victory' | 'gameover' } {
  let crashed = false;
  let nearMisses = 0;
  const speedKmh = msToKmh(state.speedMs);
  const bike = BIKES[state.bikeId];

  for (let i = 0; i < trafficList.length; i++) {
    const t = trafficList[i];
    // Airborne ramp jumps cleanly soar above traffic cars!
    if (state.airborneY > 1.55) continue;
    if (checkVehicleCollision(state.laneOffset, state.z, t)) {
      if (state.invulnTimer <= 0 && !t.collided) {
        t.collided = true;
        crashed = true;
        state.integrity = Math.max(0, state.integrity - 1);
        state.invulnTimer = INVULNERABLE_DURATION;
        state.combo = 0;
        state.comboTimer = 0;
        state.wheelieAngleDeg = 0;
        state.wheelieAngularVel = 0;
        state.speedMs = Math.max(12, state.speedMs * 0.45);
        const pushDir = state.laneOffset >= t.laneOffset ? 1 : -1;
        state.lateralVel = pushDir * 8.5;
        state.laneOffset = Math.max(
          -PLAYABLE_HALF_WIDTH,
          Math.min(PLAYABLE_HALF_WIDTH, state.laneOffset + pushDir * 0.9)
        );
        if (state.integrity <= 0) {
          state.ended = 'gameover';
        }
      }
      continue;
    }

    if (isNearMissCandidate(state.laneOffset, state.z, speedKmh, t)) {
      t.nearMissed = true;
      nearMisses += 1;
      state.nearMissCount += 1;
      state.combo = Math.min(12, state.combo + 1);
      state.comboTimer = COMBO_TIMEOUT_SEC;
      state.score += 180 * state.combo;
      state.nitro = Math.min(bike.nitroCapacity, state.nitro + 18);
    }
  }

  return { crashed, nearMisses, ended: state.ended };
}

export function applyNitroPickup(state: RunState): void {
  const bike = BIKES[state.bikeId];
  state.nitro = Math.min(bike.nitroCapacity, state.nitro + 32);
  state.score += 120;
}

export function formatDistanceKm(meters: number): string {
  return (meters / 1000).toFixed(2);
}

export function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
