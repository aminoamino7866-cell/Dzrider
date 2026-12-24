/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { IntroSplash } from './components/IntroSplash';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { SPRINT_TOTAL_CHECKPOINTS, type BikeId, type GameMode, type MapId, type VinylId } from './game/config';
import { DzRiderEngine, type HudSnapshot } from './game/engine';
import { loadProfile, saveProfile, type GhostSample, type SavedProfile } from './game/storage';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  mapId: 'oran',
  bikeId: 'tmax',
  mode: 'endless',
  cameraMode: 'chase',
  speedKmh: 0,
  rpmRatio: 0,
  gear: 1,
  nitroRatio: 0.75,
  nitroActive: false,
  integrity: 3,
  score: 0,
  combo: 0,
  nearMissCount: 0,
  distanceM: 0,
  topSpeedKmh: 0,
  elapsedSec: 0,
  timeRemainingSec: 34,
  checkpointsPassed: 0,
  totalCheckpoints: SPRINT_TOTAL_CHECKPOINTS,
  wheelieAngleDeg: 0,
  grauZone: 'grounded',
  grauDistanceM: 0,
  drifting: false,
  wantedLevel: 0,
  policeGapM: 22,
  bustedProgress: 0,
  jumpsCompleted: 0,
  airborne: false,
  hasGhost: false,
  customBikeMeta: null,
  eventTag: 'none',
  eventSeq: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DzRiderEngine | null>(null);

  const [profile, setProfile] = useState<SavedProfile>(() => loadProfile());
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') !== '1';
  });

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const p = loadProfile();
    return {
      ...INITIAL_HUD,
      mapId: p.lastMapId,
      bikeId: p.lastBikeId,
      mode: p.lastMode,
    };
  });
  const [muted, setMuted] = useState<boolean>(() => loadProfile().muted);
  const [isMobileOrTouch, setIsMobileOrTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    return coarse || window.innerWidth <= 1024 || window.innerHeight <= 520;
  });
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const profileRef = useRef(profile);
  profileRef.current = profile;

  useEffect(() => {
    const syncViewport = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      setIsMobileOrTouch(coarse || window.innerWidth <= 1024 || window.innerHeight <= 520);
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  const persistProfile = useCallback((patch: Partial<SavedProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveProfile(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initial = profileRef.current;
    const engine = new DzRiderEngine(
      container,
      initial.lastMapId,
      initial.lastBikeId,
      initial.lastMode,
      initial.muted,
      initial.customBodyHex,
      initial.customVinylId,
      initial.ghostRuns[initial.lastMapId]?.samples ?? [],
      (snap) => {
        setHud(snap);
      },
      (outcome, finalSnap, recordedGhost: GhostSample[]) => {
        const cur = profileRef.current;
        const nextBestScore = Math.max(cur.bestScore, finalSnap.score);
        const nextBestDist = Math.max(cur.bestDistanceM, finalSnap.distanceM);
        const nextBestSprint =
          outcome === 'victory'
            ? cur.bestSprintTimeSec === null
              ? finalSnap.elapsedSec
              : Math.min(cur.bestSprintTimeSec, finalSnap.elapsedSec)
            : cur.bestSprintTimeSec;
        const prevMapGhost = cur.ghostRuns[finalSnap.mapId];
        const shouldSaveGhost = recordedGhost.length >= 2 && finalSnap.score > (prevMapGhost?.score ?? 0);
        const nextGhostRuns = shouldSaveGhost
          ? { ...cur.ghostRuns, [finalSnap.mapId]: { score: finalSnap.score, samples: recordedGhost } }
          : cur.ghostRuns;
        if (shouldSaveGhost) {
          engine.setGhostSamples(recordedGhost);
        }
        const updated: SavedProfile = {
          ...cur,
          bestScore: nextBestScore,
          bestDistanceM: nextBestDist,
          bestSprintTimeSec: nextBestSprint,
          ghostRuns: nextGhostRuns,
        };
        setProfile(updated);
        saveProfile(updated);
      }
    );
    engineRef.current = engine;

    // Support ?autostart=1 for instant gameplay launch
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startRun();
    } else {
      document.body.dataset.state = 'title';
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectMap = useCallback(
    (id: MapId) => {
      engineRef.current?.selectMap(id);
      engineRef.current?.setGhostSamples(profileRef.current.ghostRuns[id]?.samples ?? []);
      persistProfile({ lastMapId: id });
    },
    [persistProfile]
  );

  const handleSelectBike = useCallback(
    (id: BikeId) => {
      engineRef.current?.selectBike(id);
      persistProfile({ lastBikeId: id });
    },
    [persistProfile]
  );

  const handleSelectMode = useCallback(
    (mode: GameMode) => {
      engineRef.current?.selectMode(mode);
      persistProfile({ lastMode: mode });
    },
    [persistProfile]
  );

  const handleSelectStyle = useCallback(
    (bodyHex: number | null, vinylId: VinylId) => {
      engineRef.current?.setBikeStyle(bodyHex, vinylId);
      persistProfile({ customBodyHex: bodyHex, customVinylId: vinylId });
    },
    [persistProfile]
  );

  const handleStart = useCallback(() => {
    engineRef.current?.startRun();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setPaused(true);
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPaused(false);
  }, []);

  const handleReturnTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = engineRef.current?.toggleMute() ?? !muted;
    setMuted(next);
    persistProfile({ muted: next });
  }, [muted, persistProfile]);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCameraMode();
  }, []);

  const handleTouchControl = useCallback(
    (control: 'left' | 'right' | 'throttle' | 'brake' | 'nitro' | 'wheelie', active: boolean) => {
      engineRef.current?.setTouchControl(control, active);
    },
    []
  );

  const handleUploadBike = useCallback(async (file: File) => {
    if (!engineRef.current) return;
    await engineRef.current.loadCustomBikeFile(file);
  }, []);

  const handleFlipCustomBike = useCallback(async () => {
    if (!engineRef.current) return;
    await engineRef.current.flipCustomBike();
  }, []);

  const handleClearCustomBike = useCallback(() => {
    engineRef.current?.clearCustomBike();
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#13191f]">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full z-0" />

      {showIntro && <IntroSplash onEnter={() => setShowIntro(false)} />}

      {!showIntro && hud.phase === 'title' && (
        <TitleOverlay
          mapId={hud.mapId}
          bikeId={hud.bikeId}
          mode={hud.mode}
          profile={profile}
          customBikeMeta={hud.customBikeMeta}
          onSelectMap={handleSelectMap}
          onSelectBike={handleSelectBike}
          onSelectMode={handleSelectMode}
          onSelectStyle={handleSelectStyle}
          onUploadBike={handleUploadBike}
          onFlipCustomBike={handleFlipCustomBike}
          onClearCustomBike={handleClearCustomBike}
          onStart={handleStart}
        />
      )}

      {!showIntro && (hud.phase === 'playing' || hud.phase === 'paused') && (
        <HudOverlay
          hud={hud}
          muted={muted}
          showTouchControls={isMobileOrTouch}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
          onRestart={handleStart}
          onCycleCamera={handleCycleCamera}
          onTouchControl={handleTouchControl}
        />
      )}

      {!showIntro && (hud.phase === 'paused' || hud.phase === 'victory' || hud.phase === 'gameover') && (
        <StatusModal
          phase={hud.phase}
          snapshot={hud}
          profile={profile}
          onResume={handleResume}
          onRestart={handleStart}
          onReturnTitle={handleReturnTitle}
          onUploadBike={handleUploadBike}
          onFlipCustomBike={handleFlipCustomBike}
        />
      )}
    </div>
  );
}
