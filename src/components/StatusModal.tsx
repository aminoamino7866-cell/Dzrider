import { useRef, useState } from 'react';
import { FlipHorizontal2, Home, Play, RotateCcw, Trophy, Upload } from 'lucide-react';
import type { HudSnapshot } from '../game/engine';
import { formatClock, formatDistanceKm } from '../game/rules';
import type { SavedProfile } from '../game/storage';

interface StatusModalProps {
  phase: 'paused' | 'victory' | 'gameover';
  snapshot: HudSnapshot;
  profile: SavedProfile;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onUploadBike?: (file: File) => Promise<void>;
  onFlipCustomBike?: () => Promise<void>;
}

export function StatusModal({
  phase,
  snapshot,
  profile,
  onResume,
  onRestart,
  onReturnTitle,
  onUploadBike,
  onFlipCustomBike,
}: StatusModalProps) {
  const isPaused = phase === 'paused';
  const isVictory = phase === 'victory';
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadBike) return;
    setUploadError(null);
    try {
      await onUploadBike(file);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'تعذر تحميل المجسم.');
    }
  };

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(8, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label={isPaused ? 'اللعبة متوقفة مؤقتاً' : isVictory ? 'فوز بالسباق' : 'انتهت الرحلة'}
    >
      <div
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-5 text-center"
        style={{
          backgroundColor: 'rgba(15, 21, 27, 0.96)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
        }}
      >
        <div className="flex flex-col items-center gap-1">
          {isVictory && <Trophy className="w-10 h-10 text-[#e2b34c] mb-1" />}
          <h2 className="text-2xl font-extrabold text-[#f6f4ef]">
            {isPaused ? 'متوقف مؤقتاً' : isVictory ? 'وصلت إلى خط النهاية!' : 'انتهت الرحلة'}
          </h2>
          {!isPaused && (
            <p className="text-xs text-[#f6f4ef]/70">
              {isVictory
                ? `أتممت جميع نقاط العبور في ${formatClock(snapshot.elapsedSec)}`
                : 'تجاوز السيارات بدقة وحافظ على توازن العجلة'}
            </p>
          )}
        </div>

        {/* Snapshot Stats */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-xl bg-white/6">
            <div className="text-[11px] text-[#f6f4ef]/65">النتيجة</div>
            <div className="font-hud text-xl font-bold text-white mt-0.5">
              {snapshot.score.toLocaleString('en-US')}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white/6">
            <div className="text-[11px] text-[#f6f4ef]/65">أفضل نتيجة</div>
            <div className="font-hud text-xl font-bold text-[#e2b34c] mt-0.5">
              {Math.max(profile.bestScore, snapshot.score).toLocaleString('en-US')}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white/6">
            <div className="text-[11px] text-[#f6f4ef]/65">المسافة</div>
            <div className="font-hud text-xl font-bold text-[#4ade80] mt-0.5">
              {formatDistanceKm(snapshot.distanceM)} <span className="text-xs font-normal">كم</span>
            </div>
          </div>
        </div>

        {!isPaused && (
          <div className="flex items-center justify-center gap-4 text-xs text-[#f6f4ef]/75">
            <span>أقصى سرعة: <strong className="font-hud text-white">{snapshot.topSpeedKmh} km/h</strong></span>
            <span aria-hidden="true">·</span>
            <span>تجاوزات خطيرة: <strong className="font-hud text-white">{snapshot.nearMissCount}</strong></span>
          </div>
        )}

        {/* Primary Actions */}
        <div className="flex flex-col gap-2">
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="w-full py-2.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>متابعة القيادة</span>
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="w-full py-2.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isVictory ? 'سباق جديد' : 'حاول مجدداً'}</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            {isPaused && (
              <button
                type="button"
                onClick={onRestart}
                className="py-2 rounded-lg bg-white/10 hover:bg-white/18 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>إعادة</span>
              </button>
            )}
            <button
              type="button"
              onClick={onReturnTitle}
              className={`py-2 rounded-lg bg-white/10 hover:bg-white/18 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                isPaused ? '' : 'col-span-2'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>القائمة الرئيسية</span>
            </button>
          </div>

          {isPaused && onUploadBike && (
            <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
              <input ref={fileRef} type="file" accept=".glb,.gltf" className="hidden" onChange={handleFile} />
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-[#0b6ef6]/20 hover:bg-[#0b6ef6]/35 border border-[#0b6ef6]/40 text-[#dbeafe] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{snapshot.customBikeMeta ? 'تغيير مجسم GLB' : 'استيراد GLB / GLTF'}</span>
                </button>
                {snapshot.customBikeMeta && onFlipCustomBike && (
                  <button
                    type="button"
                    onClick={() => void onFlipCustomBike()}
                    className="py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/18 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>180°</span>
                  </button>
                )}
              </div>
              {uploadError && (
                <p className="text-[11px] font-bold text-red-300" role="alert">{uploadError}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
