import { useRef, useState } from 'react';
import { FlipHorizontal2, Instagram, Play, RotateCcw, Upload } from 'lucide-react';
import {
  BIKE_ORDER,
  BIKES,
  MAP_ORDER,
  MAPS,
  PAINT_SWATCHES,
  VINYL_OPTIONS,
  type BikeId,
  type GameMode,
  type MapId,
  type VinylId,
} from '../game/config';
import type { LoadedBikeMeta } from '../game/gltfBikeLoader';
import { formatDistanceKm } from '../game/rules';
import type { SavedProfile } from '../game/storage';

interface TitleOverlayProps {
  mapId: MapId;
  bikeId: BikeId;
  mode: GameMode;
  profile: SavedProfile;
  customBikeMeta: LoadedBikeMeta | null;
  onSelectMap: (id: MapId) => void;
  onSelectBike: (id: BikeId) => void;
  onSelectMode: (mode: GameMode) => void;
  onSelectStyle: (bodyHex: number | null, vinylId: VinylId) => void;
  onUploadBike: (file: File) => Promise<void>;
  onFlipCustomBike: () => Promise<void>;
  onClearCustomBike: () => void;
  onStart: () => void;
}

export function TitleOverlay({
  mapId,
  bikeId,
  mode,
  profile,
  customBikeMeta,
  onSelectMap,
  onSelectBike,
  onSelectMode,
  onSelectStyle,
  onUploadBike,
  onFlipCustomBike,
  onClearCustomBike,
  onStart,
}: TitleOverlayProps) {
  const selectedBike = BIKES[bikeId];
  const selectedMap = MAPS[mapId];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploadBusy(true);
    try {
      await onUploadBike(file);
    } catch (err) {
      setUploadError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر تحميل ملف GLB/GLTF. تأكد من صلاحية المجسم.'
      );
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-between p-3 sm:p-5 md:p-8 pointer-events-none">
      {/* Hidden native GLB/GLTF file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        aria-label="تحميل مجسم دراجة GLB أو GLTF"
        onChange={handleFileChange}
      />

      {/* Upper zone: Crisp Arabic Wordmark + Algerian Highway Shield Emblem */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-3.5">
          {/* Algerian road shield emblem (pure geometric SVG, zero clipping) */}
          <svg
            viewBox="0 0 72 60"
            className="w-16 h-14 sm:w-[74px] sm:h-[62px] shrink-0"
            role="img"
            aria-label={selectedMap.routeCode}
            style={{ filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.65))' }}
          >
            <rect x="2" y="2" width="68" height="56" rx="8" fill={selectedMap.signBgHex} stroke="#f6f4ef" strokeWidth="3.5" />
            <rect x="9" y="8" width="54" height="19" rx="3" fill="#dc2626" />
            <text
              x="36"
              y="22"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="Chakra Petch, monospace"
              fontSize="14"
              fontWeight="700"
            >
              {selectedMap.routeCode}
            </text>
            <text
              x="36"
              y="47"
              textAnchor="middle"
              fill="#f6f4ef"
              fontFamily="Chakra Petch, monospace"
              fontSize="20"
              fontWeight="700"
            >
              DZ
            </text>
          </svg>

          <div className="flex flex-col leading-tight">
            <h1
              className="text-4xl sm:text-5xl font-extrabold text-[#f6f4ef] hud-stroke whitespace-nowrap"
              style={{ lineHeight: 1.05 }}
            >
              ديزاد رايدر
            </h1>
            <span
              className="font-hud text-sm sm:text-base font-bold text-[#e2b34c] hud-text-shadow tracking-widest mt-0.5 whitespace-nowrap"
              dir="ltr"
            >
              {selectedMap.destinationEn}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <a
            href="https://instagram.com"
            target="_blank"
            rel="noopener noreferrer"
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#833ab4] via-[#fd1d1d] to-[#fcb045] text-white text-xs font-bold shadow-md hover:scale-105 transition-transform"
            aria-label="قناتي على انستغرام"
          >
            <Instagram className="w-4 h-4" />
            <span className="hidden sm:inline">انستغرام</span>
          </a>

          {profile.bestScore > 0 && (
            <div className="text-left hud-text-shadow text-sm sm:text-base font-medium text-[#f6f4ef]/90">
              <div className="text-xs text-[#f6f4ef]/70">أفضل نتيجة</div>
              <div className="font-hud text-xl font-bold text-[#e2b34c]">
                {profile.bestScore.toLocaleString('en-US')}
                <span className="text-xs font-normal text-[#f6f4ef]/75 mr-2">
                  · {formatDistanceKm(profile.bestDistanceM)} كم
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom zone: Compact garage & map selection strip + GLB/GLTF loader + Start CTA */}
      <div className="flex flex-col gap-2 pointer-events-auto max-w-5xl mx-auto w-full">
        <div
          className="flex flex-col gap-2 p-2.5 sm:p-4 rounded-xl max-h-[68dvh] overflow-y-auto"
          style={{
            backgroundColor: 'rgba(12, 17, 22, 0.88)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-3">
            {/* 1. Map Selector */}
            <div className="sm:col-span-4 flex flex-col gap-1.5">
              <span className="text-xs font-bold text-[#f6f4ef]/75">اختر الطريق الجزائري</span>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="اختر الطريق">
                {MAP_ORDER.map((id) => {
                  const m = MAPS[id];
                  const active = mapId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectMap(id)}
                      className={`px-2 py-2 rounded-lg text-center transition-colors cursor-pointer whitespace-nowrap truncate ${
                        active
                          ? 'bg-[#16a34a] text-white font-bold'
                          : 'bg-white/8 text-[#f6f4ef]/80 hover:bg-white/16'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{m.nameAr}</div>
                      <div className="font-hud text-[11px] opacity-80">{m.routeCode}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Bike Selector (6 bikes: 2x3 compact grid) */}
            <div className="sm:col-span-4 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#f6f4ef]/75">اختر الدراجة</span>
                <span className="text-[11px] text-[#38bdf8] font-hud truncate">
                  {customBikeMeta
                    ? `${customBikeMeta.fileName} · GLB`
                    : `${selectedBike.topSpeedKmh} KM/H · ${selectedBike.classAr}`}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="اختر الدراجة">
                {BIKE_ORDER.map((id) => {
                  const b = BIKES[id];
                  const active = !customBikeMeta && bikeId === id;
                  const activeBg =
                    id === 'tmax'
                      ? 'bg-[#0b6ef6] text-white'
                      : id === 'sym_symphony'
                        ? 'bg-[#8e2932] text-white'
                        : id === 'vms_driver'
                          ? 'bg-[#e2e8f0] text-[#0f172a]'
                          : id === 'cuxi'
                            ? 'bg-[#ea7a15] text-[#11161b]'
                            : id === 'superbike'
                              ? 'bg-[#c8232c] text-white'
                              : 'bg-[#16a34a] text-white';
                  const barColor =
                    id === 'tmax'
                      ? 'bg-[#38bdf8]'
                      : id === 'sym_symphony'
                        ? 'bg-[#f87171]'
                        : id === 'vms_driver'
                          ? 'bg-[#e2e8f0]'
                          : id === 'cuxi'
                            ? 'bg-[#fb923c]'
                            : id === 'superbike'
                              ? 'bg-[#ef4444]'
                              : 'bg-[#4ade80]';
                  return (
                    <button
                      key={id}
                      type="button"
                      data-bike-id={id}
                      aria-pressed={active}
                      onClick={() => onSelectBike(id)}
                      className={`px-1.5 py-1.5 rounded-lg text-center transition-colors cursor-pointer whitespace-nowrap truncate ${
                        active
                          ? `${activeBg} font-bold shadow-sm`
                          : 'bg-white/8 text-[#f6f4ef]/85 hover:bg-white/16'
                      }`}
                    >
                      <div className="text-[11px] font-bold truncate leading-tight">{b.nameAr}</div>
                      <div className="mt-1 h-[3px] w-full bg-black/30 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${active ? (id === 'vms_driver' || id === 'cuxi' ? 'bg-[#0f172a]' : 'bg-white') : barColor}`}
                          style={{ width: `${b.statSpeed}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Mode, Paint Color Picker & Primary Start CTA */}
            <div className="sm:col-span-4 flex flex-col justify-between gap-2 min-w-0">
              <div className="grid grid-cols-3 gap-1 bg-black/35 p-1 rounded-lg" role="group" aria-label="نمط اللعب">
                <button
                  type="button"
                  onClick={() => onSelectMode('endless')}
                  className={`py-1 px-1 text-[10px] lg:text-[11px] font-bold rounded transition-colors cursor-pointer truncate ${
                    mode === 'endless' ? 'bg-white/18 text-white' : 'text-[#f6f4ef]/65 hover:text-white'
                  }`}
                >
                  سباق مفتوح
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('sprint')}
                  className={`py-1 px-1 text-[10px] lg:text-[11px] font-bold rounded transition-colors cursor-pointer truncate ${
                    mode === 'sprint' ? 'bg-white/18 text-white' : 'text-[#f6f4ef]/65 hover:text-white'
                  }`}
                >
                  تحدي النقاط
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('pursuit')}
                  className={`py-1 px-1 text-[10px] lg:text-[11px] font-bold rounded transition-colors cursor-pointer truncate ${
                    mode === 'pursuit' ? 'bg-red-600 text-white' : 'text-red-300 hover:text-white'
                  }`}
                >
                  مطاردة
                </button>
              </div>

              {/* Live Paint Color Swatches & Vinyl Decal Selector */}
              <div className="flex flex-col gap-1.5 px-0.5 min-w-0">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="text-[10px] font-bold text-[#f6f4ef]/75 shrink-0">الطلاء:</span>
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onSelectStyle(null, profile.customVinylId)}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer ${
                        profile.customBodyHex === null ? 'bg-white/25 text-white' : 'bg-white/8 text-white/65 hover:text-white'
                      }`}
                      title="الطلاء الأصلي"
                    >
                      أصلي
                    </button>
                    {PAINT_SWATCHES.map((sw) => {
                      const active = profile.customBodyHex === sw.hex;
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => onSelectStyle(sw.hex, profile.customVinylId)}
                          className={`w-3.5 h-3.5 lg:w-4 lg:h-4 rounded-full transition-transform cursor-pointer shrink-0 ${
                            active ? 'ring-2 ring-white scale-110' : 'border border-white/35 hover:scale-110'
                          }`}
                          style={{ backgroundColor: sw.css }}
                          title={sw.nameAr}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {VINYL_OPTIONS.map((v) => {
                    const active = profile.customVinylId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onSelectStyle(profile.customBodyHex, v.id)}
                        className={`py-0.5 px-1 rounded text-[9px] font-bold truncate cursor-pointer ${
                          active ? 'bg-[#0b6ef6] text-white' : 'bg-white/8 text-[#f6f4ef]/70 hover:text-white'
                        }`}
                      >
                        {v.labelAr}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onStart();
                }}
                className="w-full py-2 px-5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] active:scale-[0.98] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>ابدأ القيادة</span>
              </button>
            </div>
          </div>

          {/* 4. Compact External GLB/GLTF Model Import Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadBusy}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-[#0b6ef6]/20 hover:bg-[#0b6ef6]/35 border border-[#0b6ef6]/45 text-[#dbeafe] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadBusy ? 'جاري التحميل...' : 'استيراد مجسم GLB / GLTF'}</span>
              </button>

              {customBikeMeta ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#e2e8f0]">
                  <span className={customBikeMeta.frontWheelName ? 'text-[#4ade80]' : 'text-[#facc15]'}>
                    الأمامية {customBikeMeta.frontWheelName ? '✓' : '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={customBikeMeta.rearWheelName ? 'text-[#4ade80]' : 'text-[#facc15]'}>
                    الخلفية {customBikeMeta.rearWheelName ? '✓' : '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={customBikeMeta.handlebarName ? 'text-[#4ade80]' : 'text-[#94a3b8]'}>
                    المقود {customBikeMeta.handlebarName ? '✓' : '—'}
                  </span>
                  <span className="text-[#94a3b8] font-hud">
                    ({customBikeMeta.normalizedLengthM.toFixed(2)}m)
                  </span>
                </div>
              ) : (
                <span className="text-[11px] text-[#f6f4ef]/60">
                  يفصل العجلة الأمامية والخلفية والمقود تلقائياً للتوجيه والرفع على المحور الخلفي
                </span>
              )}
            </div>

            {customBikeMeta && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void onFlipCustomBike()}
                  className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/18 text-[#f6f4ef] font-bold flex items-center gap-1 cursor-pointer"
                  title="عكس اتجاه المجسم إذا كان مواجهاً للخلف"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  <span>عكس 180°</span>
                </button>
                <button
                  type="button"
                  onClick={onClearCustomBike}
                  className="px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/35 text-red-200 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>العودة للدراجة</span>
                </button>
              </div>
            )}

            {uploadError && (
              <span className="w-full text-[11px] font-bold text-red-300" role="alert">
                {uploadError}
              </span>
            )}
          </div>
        </div>

        {/* Single flat borderless control hint line (desktop keyboard) */}
        <p className="hidden lg:block text-center text-xs text-[#f6f4ef]/85 hud-text-shadow">
          W / ↑ تسارع · Space رفع العجلة (Grau) · S فرامل خلفية للتوازن · A D انعطاف · Shift نيترو/انجراف · C الكاميرا · R إعادة فورية
        </p>
      </div>
    </div>
  );
}
