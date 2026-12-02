import React from 'react';
import {
  Camera,
  ChevronRight,
  Flame,
  LayoutGrid,
  Pause,
  Play,
  RotateCcw,
  Star,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LevelConfig } from '../game/levels';
import { ControlInputState, HudTelemetry } from '../game/RacingEngine';

interface RaceHudProps {
  level: LevelConfig;
  telemetry: HudTelemetry;
  muted: boolean;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onBackToLevels: () => void;
  onTouchInputChange: (key: keyof ControlInputState, pressed: boolean) => void;
}

function ordinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

export const RaceHud: React.FC<RaceHudProps> = ({
  level,
  telemetry,
  muted,
  onCycleCamera,
  onToggleMute,
  onTogglePause,
  onRestart,
  onNextLevel,
  onBackToLevels,
  onTouchInputChange,
}) => {
  const cameraLabel =
    telemetry.cameraMode === 'chase'
      ? 'Chase'
      : telemetry.cameraMode === 'hood'
        ? 'Hood'
        : 'High';

  const hasNextLevel = level.id < 40;
  const rpmBars = 14;
  const activeRpmBars = Math.round(telemetry.rpmRatio * rpmBars);

  const bindTouch = (key: keyof ControlInputState) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      onTouchInputChange(key, true);
    },
    onPointerUp: () => onTouchInputChange(key, false),
    onPointerLeave: () => onTouchInputChange(key, false),
    onPointerCancel: () => onTouchInputChange(key, false),
  });

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3.5 sm:p-5">
      {/* Top HUD Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Position + Stage Info + Distance Bar */}
        <div className="pointer-events-auto bg-zinc-950/82 border border-white/12 rounded-xl px-4 py-3 min-w-[230px] max-w-[340px]">
          <div className="flex items-baseline justify-between gap-4">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-3xl font-extrabold text-white tabular-nums leading-none">
                {ordinal(telemetry.position)}
              </span>
              <span className="text-xs font-medium text-zinc-400 tabular-nums">
                / {telemetry.totalCars}
              </span>
            </div>
            <span
              className="font-display text-xs font-bold tabular-nums"
              style={{ color: level.accentHex }}
            >
              LVL {String(level.id).padStart(2, '0')} / 40
            </span>
          </div>

          <div className="mt-1.5 text-sm font-semibold text-zinc-100 truncate">
            {level.name}
          </div>
          <div className="text-xs text-zinc-400 truncate">
            {level.biomeLabel} · {level.weatherLabel}
          </div>

          {/* Stage Progress Bar */}
          <div className="mt-2.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 tabular-nums mb-1">
              <span>Stage Progress</span>
              <span>{Math.round(telemetry.progress * 100)}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-75"
                style={{
                  width: `${Math.min(100, telemetry.progress * 100)}%`,
                  backgroundColor: level.accentHex,
                }}
              />
            </div>
          </div>
        </div>

        {/* Top-Right: Timer & Utility Buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="bg-zinc-950/82 border border-white/12 rounded-xl px-3.5 py-2 text-right">
            <div className="text-[11px] text-zinc-400 leading-none">Time</div>
            <div className="font-mono-tabular text-base sm:text-lg font-bold text-white leading-tight mt-0.5">
              {formatTime(telemetry.elapsedSec)}
            </div>
          </div>

          <button
            type="button"
            onClick={onCycleCamera}
            title="Switch Camera (C)"
            className="inline-flex items-center gap-1.5 h-11 px-3 rounded-xl bg-zinc-950/82 hover:bg-zinc-900 border border-white/12 text-xs font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">{cameraLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-zinc-950/82 hover:bg-zinc-900 border border-white/12 text-zinc-200 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            title="Pause (P / Esc)"
            aria-label="Pause race"
            className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-zinc-950/82 hover:bg-zinc-900 border border-white/12 text-zinc-200 transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center Transient Callouts: Countdown / Boost / Off-Road */}
      <div className="flex flex-col items-center justify-center pointer-events-none">
        {telemetry.phase === 'countdown' && (
          <div className="text-center">
            <div className="text-xs font-semibold text-zinc-200 mb-1">
              Level {String(level.id).padStart(2, '0')} · {level.name}
            </div>
            <div className="font-display text-7xl sm:text-8xl font-extrabold text-amber-400 drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)] tabular-nums">
              {telemetry.countdownValue > 0 ? telemetry.countdownValue : 'GO!'}
            </div>
          </div>
        )}

        {telemetry.phase === 'racing' && telemetry.boostFlash && (
          <div className="font-display text-xl font-extrabold text-cyan-300 tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
            TURBO BOOST
          </div>
        )}

        {telemetry.phase === 'racing' && telemetry.offRoad && !telemetry.boostFlash && (
          <div className="px-3.5 py-1 rounded-md bg-zinc-950/85 border border-amber-500/40 text-xs font-semibold text-amber-300">
            Off-Road · Return to Asphalt
          </div>
        )}
      </div>

      {/* Bottom HUD Row: Controls + Speedometer / Nitro */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left: Desktop Controls Legend + Mobile Touch Steering */}
        <div className="flex flex-col gap-2">
          {/* Touch Steering Buttons (visible on touch/small screens) */}
          <div className="pointer-events-auto flex md:hidden items-center gap-2.5">
            <button
              type="button"
              {...bindTouch('left')}
              className="w-16 h-14 rounded-xl bg-zinc-950/85 active:bg-zinc-800 border border-white/15 font-display text-lg font-bold text-white"
            >
              LEFT
            </button>
            <button
              type="button"
              {...bindTouch('right')}
              className="w-16 h-14 rounded-xl bg-zinc-950/85 active:bg-zinc-800 border border-white/15 font-display text-lg font-bold text-white"
            >
              RIGHT
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-950/78 border border-white/10 text-xs text-zinc-300">
            <span>W / ↑ Drive</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>S / ↓ Brake</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>A / D Steer</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Space Nitro</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>C Camera</span>
          </div>
        </div>

        {/* Bottom-Right: Speedometer, Gear, RPM & Nitro Gauge + Mobile Pedals */}
        <div className="flex items-end gap-3">
          {/* Touch Pedals (mobile/small screens) */}
          <div className="pointer-events-auto flex md:hidden items-center gap-2">
            <button
              type="button"
              {...bindTouch('nitro')}
              className="h-14 px-3.5 rounded-xl bg-cyan-500/90 active:bg-cyan-400 text-zinc-950 font-display text-xs font-extrabold"
            >
              NITRO
            </button>
            <button
              type="button"
              {...bindTouch('brake')}
              className="h-14 px-3.5 rounded-xl bg-zinc-950/85 active:bg-zinc-800 border border-white/15 text-zinc-200 font-display text-xs font-bold"
            >
              BRAKE
            </button>
            <button
              type="button"
              {...bindTouch('accelerate')}
              className="h-14 px-4 rounded-xl bg-amber-500 active:bg-amber-400 text-zinc-950 font-display text-sm font-extrabold"
            >
              GAS
            </button>
          </div>

          {/* Angular Telemetry Cluster */}
          <div className="bg-zinc-950/85 border border-white/12 rounded-xl px-4 py-3 min-w-[215px]">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-4xl font-extrabold text-white tabular-nums leading-none">
                  {telemetry.speedKmh}
                </span>
                <span className="text-[11px] font-medium text-zinc-400">KM/H</span>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-zinc-400 mr-1">GEAR</span>
                <span className="font-display text-xl font-bold text-amber-400 tabular-nums">
                  {telemetry.gear}
                </span>
              </div>
            </div>

            {/* Segmented RPM Strip */}
            <div className="mt-2.5 flex items-center gap-1" aria-hidden="true">
              {Array.from({ length: rpmBars }).map((_, i) => {
                const lit = i < activeRpmBars;
                const barColor =
                  i >= rpmBars - 3
                    ? 'bg-red-500'
                    : i >= rpmBars - 6
                      ? 'bg-amber-400'
                      : 'bg-zinc-200';
                return (
                  <div
                    key={i}
                    className={`h-2 flex-1 rounded-xs ${lit ? barColor : 'bg-zinc-800'}`}
                  />
                );
              })}
            </div>

            {/* Nitro Bar */}
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="inline-flex items-center gap-1 text-cyan-300 font-medium">
                  <Flame className="w-3 h-3" />
                  Nitro
                </span>
                <span className="font-mono-tabular text-zinc-300">{telemetry.nitro}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-75 ${
                    telemetry.nitroActive ? 'bg-cyan-300' : 'bg-cyan-500'
                  }`}
                  style={{ width: `${telemetry.nitro}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Pause Modal */}
      {telemetry.phase === 'paused' && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-zinc-950/72 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-950 border border-white/14 p-6 shadow-2xl">
            <div className="text-xs font-medium text-zinc-400">
              Level {String(level.id).padStart(2, '0')} · {level.biomeLabel}
            </div>
            <h2 className="font-display text-2xl font-bold text-white mt-1">
              Race Paused
            </h2>
            <p className="text-sm text-zinc-400 mt-1">{level.name}</p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold text-sm transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-zinc-950" />
                Resume Race
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 font-medium text-sm transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Restart Stage
              </button>
              <button
                type="button"
                onClick={onBackToLevels}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 font-medium text-sm transition-colors cursor-pointer"
              >
                <LayoutGrid className="w-4 h-4" />
                All 40 Levels
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Race Finished Results Modal */}
      {telemetry.phase === 'finished' && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-zinc-950/76 p-4">
          <div className="w-full max-w-md rounded-2xl bg-zinc-950 border border-white/14 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span
                className="font-display text-xs font-bold"
                style={{ color: level.accentHex }}
              >
                LEVEL {String(level.id).padStart(2, '0')} COMPLETE
              </span>
              <span className="text-xs text-zinc-400">{level.biomeLabel}</span>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <Trophy
                className={`w-9 h-9 shrink-0 ${
                  telemetry.finishPosition === 1
                    ? 'text-amber-400'
                    : telemetry.finishPosition <= 3
                      ? 'text-zinc-200'
                      : 'text-zinc-500'
                }`}
              />
              <div>
                <h2 className="font-display text-3xl font-extrabold text-white leading-none">
                  {ordinal(telemetry.finishPosition)} Place
                </h2>
                <p className="text-sm text-zinc-400 mt-1">{level.name}</p>
              </div>
            </div>

            {/* Stars Earned */}
            <div className="mt-5 flex items-center justify-between py-3.5 border-y border-white/10">
              <div>
                <div className="text-xs text-zinc-400">Finish Time</div>
                <div className="font-mono-tabular text-xl font-bold text-white mt-0.5">
                  {formatTime(telemetry.finishTimeSec)}
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs text-zinc-400 mb-1">Stage Rating</div>
                <div className="flex items-center gap-1 justify-end">
                  {[1, 2, 3].map((n) => (
                    <Star
                      key={n}
                      className={`w-6 h-6 ${
                        n <= telemetry.finishStars
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-zinc-700'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              {hasNextLevel && (
                <button
                  type="button"
                  onClick={onNextLevel}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold text-sm transition-colors cursor-pointer"
                >
                  Next Level ({String(level.id + 1).padStart(2, '0')} / 40)
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onRestart}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 font-medium text-sm transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={onBackToLevels}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 font-medium text-sm transition-colors cursor-pointer"
                >
                  <LayoutGrid className="w-4 h-4" />
                  All 40 Levels
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
