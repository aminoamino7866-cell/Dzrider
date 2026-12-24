import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNitroPickup,
  applyTrafficInteractions,
  checkVehicleCollision,
  classifyGrauZone,
  computeGearAndRpm,
  createInitialRunState,
  formatClock,
  formatDistanceKm,
  isNearMissCandidate,
  stepSimulation,
  triggerStuntRampLaunch,
  type PlayerInput,
  type TrafficBox,
} from './rules';
import { roadCenterX, roadHeadingYaw, roadHeightAt, terrainHeightAt } from './roadMath';
import {
  GRAU_FLIP_ANGLE_DEG,
  PLAYABLE_HALF_WIDTH,
  SPRINT_CHECKPOINT_SPACING_M,
  SPRINT_TOTAL_CHECKPOINTS,
} from './config';

const NO_INPUT: PlayerInput = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  nitro: false,
  wheelie: false,
};

test('road math is continuous and finite across all Algerian maps', () => {
  for (const mapId of ['oran', 'corniche', 'hoggar', 'constantine'] as const) {
    const x0 = roadCenterX(0, mapId);
    const x1 = roadCenterX(-1, mapId);
    const y0 = roadHeightAt(0, mapId);
    assert.ok(Number.isFinite(x0) && Number.isFinite(y0));
    assert.ok(Math.abs(x1 - x0) < 0.5, `sudden jump on ${mapId}`);

    const centerTerrain = terrainHeightAt(x0, 0, mapId);
    assert.ok(centerTerrain < y0);

    // Verify bike forward vector (-sin(yaw), -cos(yaw)) matches actual curve tangent ahead (-Z)
    for (const zSample of [0, -120, -280, -450]) {
      const yaw = roadHeadingYaw(zSample, mapId);
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const dx = roadCenterX(zSample - 0.1, mapId) - roadCenterX(zSample, mapId);
      const dz = -0.1;
      const len = Math.hypot(dx, dz);
      const dot = (fwdX * dx + fwdZ * dz) / len;
      assert.ok(dot > 0.999, `${mapId} z=${zSample}: heading yaw misaligned (dot=${dot})`);
    }
  }
});

test('acceleration and nitro boost raise speed and advance player along -Z', () => {
  const s = createInitialRunState('endless', 'superbike');
  const startZ = s.z;
  const startSpeed = s.speedMs;

  for (let i = 0; i < 40; i++) {
    stepSimulation(s, { ...NO_INPUT, throttle: true }, 0.04);
  }
  assert.ok(s.speedMs > startSpeed + 12, 'throttle should accelerate bike');
  assert.ok(s.z < startZ - 30, 'bike should move toward negative Z');
  assert.ok(s.score > 0, 'score should accrue with distance');

  const beforeNitro = s.nitro;
  stepSimulation(s, { ...NO_INPUT, throttle: true, nitro: true }, 0.05);
  assert.ok(s.nitroActive);
  assert.ok(s.nitro < beforeNitro, 'nitro should drain while active');
});

test('steering clamps lateral offset inside road guardrails and applies lean', () => {
  const s = createInitialRunState('endless', 'tmax');
  for (let i = 0; i < 200; i++) {
    stepSimulation(s, { ...NO_INPUT, throttle: true, right: true }, 0.04);
  }
  assert.equal(s.laneOffset, PLAYABLE_HALF_WIDTH);
  assert.ok(s.leanRad < -0.2, 'turning right should lean right (negative Z roll)');
});

test('Projeto Grau wheelie lifts smoothly, enters sweetspot, and rear brake saves balance', () => {
  const s = createInitialRunState('endless', 'tmax');
  s.speedMs = 26; // ~94 km/h
  for (let i = 0; i < 40; i++) {
    stepSimulation(s, { ...NO_INPUT, throttle: true, wheelie: true }, 0.04);
  }
  assert.ok(s.wheelieAngleDeg > 20, `expected wheelie angle > 20, got ${s.wheelieAngleDeg}`);
  assert.ok(s.grauDistanceM > 0, 'should accrue Grau wheelie distance');

  // Verify rear brake saves the balance and drops the nose rapidly
  const peakAngle = s.wheelieAngleDeg;
  for (let i = 0; i < 12; i++) {
    stepSimulation(s, { ...NO_INPUT, brake: true }, 0.04);
  }
  assert.ok(s.wheelieAngleDeg < peakAngle, 'rear brake must lower wheelie angle');
  assert.equal(classifyGrauZone(35), 'sweetspot');
  assert.equal(classifyGrauZone(55), 'danger');
});

test('excessive wheelie angle triggers flip-over crash', () => {
  const s = createInitialRunState('endless', 'superbike');
  s.speedMs = 30;
  s.wheelieAngleDeg = GRAU_FLIP_ANGLE_DEG - 1;
  s.wheelieAngularVel = 40;
  const res = stepSimulation(s, { ...NO_INPUT, throttle: true, wheelie: true }, 0.05);
  assert.equal(res.events.flippedOver, true);
  assert.equal(res.events.crashed, true);
  assert.equal(s.integrity, 2);
});

test('drifting applies rear slip angle when braking into a hard turn', () => {
  const s = createInitialRunState('endless', 'tmax');
  s.speedMs = 42;
  for (let i = 0; i < 12; i++) {
    stepSimulation(s, { ...NO_INPUT, right: true, brake: true }, 0.04);
  }
  assert.equal(s.drifting, true);
  assert.ok(Math.abs(s.driftSlipRad) > 0.1, 'drift slip angle should kick out');
});

test('near-miss awards combo bonus and refills nitro without losing integrity', () => {
  const s = createInitialRunState('endless', 'rally');
  s.speedMs = 45;
  s.nitro = 40;
  const startScore = s.score;

  const traffic: TrafficBox[] = [
    {
      id: 1,
      archetype: 'sedan',
      laneOffset: 2.1,
      z: s.z - 0.5,
      speedMs: 25,
      nearMissed: false,
      collided: false,
    },
  ];

  assert.equal(checkVehicleCollision(s.laneOffset, s.z, traffic[0]), false);
  assert.equal(isNearMissCandidate(s.laneOffset, s.z, s.speedMs * 3.6, traffic[0]), true);

  const res = applyTrafficInteractions(s, traffic);
  assert.equal(res.crashed, false);
  assert.equal(res.nearMisses, 1);
  assert.equal(s.combo, 1);
  assert.equal(s.integrity, 3);
  assert.ok(s.score > startScore);
  assert.ok(s.nitro > 40);
});

test('three traffic collisions reduce integrity to zero and trigger gameover', () => {
  const s = createInitialRunState('endless', 'tmax');
  for (let hit = 1; hit <= 3; hit++) {
    s.invulnTimer = 0;
    const t: TrafficBox = {
      id: hit,
      archetype: 'van',
      laneOffset: s.laneOffset,
      z: s.z,
      speedMs: 20,
      nearMissed: false,
      collided: false,
    };
    const res = applyTrafficInteractions(s, [t]);
    assert.equal(res.crashed, true);
    assert.equal(s.integrity, 3 - hit);
    if (hit < 3) {
      assert.equal(res.ended, 'none');
    } else {
      assert.equal(res.ended, 'gameover');
      assert.equal(s.ended, 'gameover');
    }
  }
});

test('sprint mode triggers victory after reaching all checkpoints and defeat when timer runs out', () => {
  const winRun = createInitialRunState('sprint', 'superbike');
  winRun.distanceM = SPRINT_CHECKPOINT_SPACING_M * SPRINT_TOTAL_CHECKPOINTS - 0.4;
  winRun.nextCheckpointM = SPRINT_CHECKPOINT_SPACING_M * SPRINT_TOTAL_CHECKPOINTS;
  winRun.checkpointsPassed = SPRINT_TOTAL_CHECKPOINTS - 1;
  const winRes = stepSimulation(winRun, { ...NO_INPUT, throttle: true }, 0.05);
  assert.equal(winRes.events.checkpointReached, true);
  assert.equal(winRes.events.ended, 'victory');

  const loseRun = createInitialRunState('sprint', 'tmax');
  loseRun.timeRemainingSec = 0.02;
  const loseRes = stepSimulation(loseRun, NO_INPUT, 0.05);
  assert.equal(loseRes.events.ended, 'gameover');
});

test('helpers format HUD metrics cleanly', () => {
  assert.equal(formatDistanceKm(1450), '1.45');
  assert.equal(formatClock(75), '1:15');
  const gr = computeGearAndRpm(180, 220);
  assert.ok(gr.gear >= 4 && gr.gear <= 6);
  const s = createInitialRunState('endless', 'tmax');
  s.nitro = 10;
  applyNitroPickup(s);
  assert.equal(s.nitro, 42);
});

test('pursuit mode supports stunt ramp jumps, airborne traffic clearance, and police pressure', () => {
  const s = createInitialRunState('pursuit', 'tmax');
  s.speedMs = 35;
  triggerStuntRampLaunch(s);
  assert.equal(s.jumpsCompleted, 1);
  assert.ok(s.airborneY > 0 && s.airborneVelY > 5);

  stepSimulation(s, { ...NO_INPUT, throttle: true }, 0.05);
  assert.ok(s.airborneY > 0.7);
  // While airborne > 1.55m, traffic beneath does not crash player
  s.airborneY = 2.0;
  const carUnder: TrafficBox = {
    id: 99,
    archetype: 'sedan',
    laneOffset: s.laneOffset,
    z: s.z,
    speedMs: 20,
    nearMissed: false,
    collided: false,
  };
  const airRes = applyTrafficInteractions(s, [carUnder]);
  assert.equal(airRes.crashed, false);

  // Slow speed close to police car raises bustedProgress
  s.airborneY = 0;
  s.policeGapM = 2.0;
  s.speedMs = 12;
  stepSimulation(s, NO_INPUT, 0.05);
  assert.ok(s.bustedProgress > 0);
});

test('all Algerian traffic car models (doblo, peugeot207, symbol, leon, logan) support collision and near-miss detection', () => {
  const s = createInitialRunState('endless', 'tmax');
  s.speedMs = 42;
  const models = ['doblo', 'peugeot207', 'symbol', 'leon', 'logan'] as const;
  for (let i = 0; i < models.length; i++) {
    const nearCar: TrafficBox = {
      id: 200 + i,
      archetype: models[i],
      laneOffset: 2.1,
      z: s.z - 0.3,
      speedMs: 26,
      nearMissed: false,
      collided: false,
    };
    assert.equal(checkVehicleCollision(0, s.z, nearCar), false, `${models[i]} should pass as near-miss at 2.1m offset`);
    assert.equal(isNearMissCandidate(0, s.z, s.speedMs * 3.6, nearCar), true, `${models[i]} should trigger near-miss`);

    const hitCar: TrafficBox = { ...nearCar, laneOffset: 0.1 };
    assert.equal(checkVehicleCollision(0, s.z, hitCar), true, `${models[i]} should collide head-on`);
  }
});
