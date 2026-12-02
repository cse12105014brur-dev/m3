import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BIOME_FILTERS,
  BiomeId,
  CAR_LIVERIES,
  CarLivery,
  LEVELS,
  LevelConfig,
} from '../game/levels';

export interface LevelProgressRecord {
  stars: number;
  bestTimeSec: number;
  bestPosition: number;
}

interface LevelSelectOverlayProps {
  selectedLevel: LevelConfig;
  selectedLivery: CarLivery;
  progressMap: Record<number, LevelProgressRecord>;
  muted: boolean;
  onSelectLevel: (level: LevelConfig) => void;
  onSelectLivery: (livery: CarLivery) => void;
  onStartRace: () => void;
  onToggleMute: () => void;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

export const LevelSelectOverlay: React.FC<LevelSelectOverlayProps> = ({
  selectedLevel,
  selectedLivery,
  progressMap,
  muted,
  onSelectLevel,
  onSelectLivery,
  onStartRace,
  onToggleMute,
}) => {
  const [biomeFilter, setBiomeFilter] = useState<BiomeId | 'all'>('all');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const filteredLevels = useMemo(() => {
    if (biomeFilter === 'all') return LEVELS;
    return LEVELS.filter((lvl) => lvl.biome === biomeFilter);
  }, [biomeFilter]);

  const completedCount = Object.keys(progressMap).length;
  const totalStars = Object.values(progressMap).reduce((sum, r) => sum + r.stars, 0);
  const selectedRecord = progressMap[selectedLevel.id];

  const gripLabel =
    selectedLevel.grip >= 0.94
      ? 'High Grip'
      : selectedLevel.grip >= 0.85
        ? 'Medium Grip'
        : 'Low Grip (Slippery)';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* Top Bar: Clean obsidian strip leaving center 3D scene completely unobstructed */}
      <header className="pointer-events-auto flex items-center justify-between gap-6 px-5 py-3.5 bg-zinc-950/88 border-b border-white/10">
        <div className="flex items-center gap-4 min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
            APEX 40
          </h1>
          <span className="hidden sm:inline text-xs text-zinc-400 whitespace-nowrap">
            World Rally · 40 Environments
          </span>
        </div>

        <div className="flex items-center gap-5 shrink-0">
          <div className="hidden md:flex items-center gap-2.5 text-xs text-zinc-300 tabular-nums">
            <span>{completedCount} / 40 Stages Cleared</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              {totalStars} / 120
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onStartRace}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold text-sm tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-zinc-950" />
            Start Race
          </button>
        </div>
      </header>

      {/* Bottom Unified Dock (Collapsible so player can admire the full 3D environment) */}
      <div className="pointer-events-none flex flex-col items-center px-3 sm:px-5 pb-3 sm:pb-4">
        <button
          type="button"
          onClick={() => setDockCollapsed((prev) => !prev)}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-zinc-950/90 hover:bg-zinc-900 border border-white/12 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show 40 Levels
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Menu
            </>
          )}
        </button>

        {!dockCollapsed && (
          <section className="pointer-events-auto w-full max-w-[1260px] rounded-xl bg-zinc-950/92 border border-white/12 shadow-2xl overflow-hidden">
            {/* Selected Stage Overview + Car Paint Picker + Primary Launch CTA */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span
                    className="font-display text-sm font-bold tabular-nums"
                    style={{ color: selectedLevel.accentHex }}
                  >
                    LEVEL {String(selectedLevel.id).padStart(2, '0')} / 40
                  </span>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                    {selectedLevel.name}
                  </h2>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-400">
                  <span className="text-zinc-200 font-medium">{selectedLevel.biomeLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLevel.environmentTag}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLevel.weatherLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{(selectedLevel.trackLength / 1000).toFixed(2)} km</span>
                  <span aria-hidden="true">·</span>
                  <span>{gripLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{selectedLevel.rivalCount} Rivals</span>
                  {selectedRecord && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular text-amber-400">
                        Best {formatTime(selectedRecord.bestTimeSec)} (#{selectedRecord.bestPosition})
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                {/* Car Paint Livery Swatches */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400 hidden sm:inline">Car Paint</span>
                  <div className="flex items-center gap-1.5">
                    {CAR_LIVERIES.map((livery) => {
                      const active = livery.id === selectedLivery.id;
                      return (
                        <button
                          key={livery.id}
                          type="button"
                          onClick={() => onSelectLivery(livery)}
                          title={livery.name}
                          aria-label={`Select ${livery.name} paint`}
                          className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                            active
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950 scale-110'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: livery.bodyHex }}
                        />
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onStartRace}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold text-sm tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-zinc-950" />
                  Race Level {String(selectedLevel.id).padStart(2, '0')}
                </button>
              </div>
            </div>

            {/* Interactive Biome Filter Bar */}
            <div className="flex items-center gap-1.5 px-4 py-2.5 overflow-x-auto apex-scroll border-b border-white/8 bg-zinc-900/60">
              {BIOME_FILTERS.map((f) => {
                const isActive = biomeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setBiomeFilter(f.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* 40-Level Scrollable Selector Grid */}
            <div className="p-3.5 max-h-[210px] sm:max-h-[235px] overflow-y-auto apex-scroll">
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-8 gap-2">
                {filteredLevels.map((lvl) => {
                  const isSelected = lvl.id === selectedLevel.id;
                  const rec = progressMap[lvl.id];
                  const stars = rec?.stars ?? 0;

                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => onSelectLevel(lvl)}
                      className={`group text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between min-h-[70px] ${
                        isSelected
                          ? 'bg-zinc-800/95 border-amber-400/90 text-white'
                          : 'bg-zinc-900/75 border-white/8 hover:border-white/25 hover:bg-zinc-800/70 text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="font-display text-xs font-bold tabular-nums"
                          style={{ color: lvl.accentHex }}
                        >
                          {String(lvl.id).padStart(2, '0')}
                        </span>
                        <div className="flex items-center gap-0.5" aria-label={`${stars} of 3 stars`}>
                          {[1, 2, 3].map((n) => (
                            <Star
                              key={n}
                              className={`w-2.5 h-2.5 ${
                                n <= stars
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-zinc-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="mt-1">
                        <div className="text-xs font-semibold leading-tight truncate text-zinc-100">
                          {lvl.name}
                        </div>
                        <div className="text-[11px] leading-tight truncate text-zinc-400 mt-0.5">
                          {lvl.biomeLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
