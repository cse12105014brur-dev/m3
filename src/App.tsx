import { useCallback, useEffect, useRef, useState } from 'react';
import { CAR_LIVERIES, CarLivery, LEVELS, LevelConfig } from './game/levels';
import { ControlInputState, HudTelemetry, RacingEngine } from './game/RacingEngine';
import { LevelProgressRecord, LevelSelectOverlay } from './components/LevelSelectOverlay';
import { RaceHud } from './components/RaceHud';

const STORAGE_KEY = 'apex40_rally_progress_v1';

function loadSavedProgress(): Record<number, LevelProgressRecord> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveProgress(map: Record<number, LevelProgressRecord>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

const INITIAL_TELEMETRY: HudTelemetry = {
  phase: 'showcase',
  levelId: 1,
  speedKmh: 0,
  gear: 1,
  rpmRatio: 0.14,
  nitro: 100,
  nitroActive: false,
  position: 1,
  totalCars: 6,
  progress: 0,
  elapsedSec: 0,
  countdownValue: 3,
  offRoad: false,
  boostFlash: false,
  cameraMode: 'chase',
  finishStars: 0,
  finishPosition: 1,
  finishTimeSec: 0,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);

  const [selectedLevel, setSelectedLevel] = useState<LevelConfig>(LEVELS[0]);
  const [selectedLivery, setSelectedLivery] = useState<CarLivery>(CAR_LIVERIES[0]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [progressMap, setProgressMap] = useState<Record<number, LevelProgressRecord>>(() =>
    loadSavedProgress()
  );
  const [muted, setMuted] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Mount Three.js RacingEngine once inside dedicated ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let engine: RacingEngine | null = null;
    try {
      engine = new RacingEngine(mountEl, LEVELS[0], CAR_LIVERIES[0], {
        onTelemetry: (t) => {
          setTelemetry(t);
        },
        onFinish: ({ levelId, position, timeSec, stars }) => {
          setProgressMap((prev) => {
            const existing = prev[levelId];
            const updated: Record<number, LevelProgressRecord> = {
              ...prev,
              [levelId]: {
                stars: Math.max(existing?.stars ?? 0, stars),
                bestTimeSec: existing ? Math.min(existing.bestTimeSec, timeSec) : timeSec,
                bestPosition: existing ? Math.min(existing.bestPosition, position) : position,
              },
            };
            saveProgress(updated);
            return updated;
          });
        },
        onWebglError: (msg) => setWebglError(msg),
      });
      engineRef.current = engine;
    } catch {
      setWebglError('WebGL 3D acceleration is unavailable in this browser.');
    }

    return () => {
      if (engine) {
        engine.dispose();
      }
      engineRef.current = null;
    };
  }, []);

  // Global keyboard bindings for driving, camera, pause & mute
  useEffect(() => {
    const setKey = (code: string, down: boolean) => {
      const eng = engineRef.current;
      if (!eng) return;

      switch (code) {
        case 'ArrowUp':
        case 'KeyW':
          eng.input.accelerate = down;
          break;
        case 'ArrowDown':
        case 'KeyS':
          eng.input.brake = down;
          break;
        case 'ArrowLeft':
        case 'KeyA':
          eng.input.left = down;
          break;
        case 'ArrowRight':
        case 'KeyD':
          eng.input.right = down;
          break;
        case 'Space':
        case 'ShiftLeft':
        case 'ShiftRight':
          eng.input.nitro = down;
          break;
        case 'KeyC':
          if (down) eng.cycleCamera();
          break;
        case 'KeyP':
        case 'Escape':
          if (down) eng.togglePause();
          break;
        case 'KeyM':
          if (down) {
            const nextMuted = !eng.audio.isMuted();
            eng.audio.setMuted(nextMuted);
            setMuted(nextMuted);
          }
          break;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      ) {
        e.preventDefault();
      }
      setKey(e.code, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      setKey(e.code, false);
    };

    const onBlur = () => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.input.accelerate = false;
      eng.input.brake = false;
      eng.input.left = false;
      eng.input.right = false;
      eng.input.nitro = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const handleSelectLevel = useCallback((lvl: LevelConfig) => {
    setSelectedLevel(lvl);
    engineRef.current?.loadLevel(lvl, 'showcase');
  }, []);

  const handleSelectLivery = useCallback((livery: CarLivery) => {
    setSelectedLivery(livery);
    engineRef.current?.setLivery(livery);
  }, []);

  const handleStartRace = useCallback(() => {
    engineRef.current?.startRace(selectedLevel);
  }, [selectedLevel]);

  const handleRestart = useCallback(() => {
    engineRef.current?.startRace(selectedLevel);
  }, [selectedLevel]);

  const handleNextLevel = useCallback(() => {
    const nextIdx = Math.min(LEVELS.length - 1, selectedLevel.id);
    const nextLvl = LEVELS[nextIdx];
    setSelectedLevel(nextLvl);
    engineRef.current?.startRace(nextLvl);
  }, [selectedLevel.id]);

  const handleBackToLevels = useCallback(() => {
    engineRef.current?.returnToShowcase();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleToggleMute = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.unlock();
    const next = !eng.audio.isMuted();
    eng.audio.setMuted(next);
    setMuted(next);
  }, []);

  const handleTouchInputChange = useCallback(
    (key: keyof ControlInputState, pressed: boolean) => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.input[key] = pressed;
    },
    []
  );

  return (
    <main className="relative w-full h-full overflow-hidden bg-zinc-950">
      {/* Dedicated isolated WebGL Canvas Mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="3D Car Racing Viewport"
      />

      {/* Graceful fallback if WebGL is unavailable */}
      {webglError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-zinc-950/95 p-6">
          <div className="max-w-md rounded-xl border border-white/12 bg-zinc-900 p-6 text-center">
            <h2 className="font-display text-xl font-bold text-white">3D Viewport Unavailable</h2>
            <p className="mt-2 text-sm text-zinc-400">{webglError}</p>
          </div>
        </div>
      )}

      {/* Semantic DOM Overlays layered cleanly over the 3D scene */}
      {telemetry.phase === 'showcase' ? (
        <LevelSelectOverlay
          selectedLevel={selectedLevel}
          selectedLivery={selectedLivery}
          progressMap={progressMap}
          muted={muted}
          onSelectLevel={handleSelectLevel}
          onSelectLivery={handleSelectLivery}
          onStartRace={handleStartRace}
          onToggleMute={handleToggleMute}
        />
      ) : (
        <RaceHud
          level={selectedLevel}
          telemetry={telemetry}
          muted={muted}
          onCycleCamera={handleCycleCamera}
          onToggleMute={handleToggleMute}
          onTogglePause={handleTogglePause}
          onRestart={handleRestart}
          onNextLevel={handleNextLevel}
          onBackToLevels={handleBackToLevels}
          onTouchInputChange={handleTouchInputChange}
        />
      )}
    </main>
  );
}
