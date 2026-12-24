import { useEffect, useState, type ReactNode } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GRAU_DANGER_MIN_DEG,
  GRAU_FLIP_ANGLE_DEG,
  GRAU_SWEETSPOT_MAX_DEG,
  GRAU_SWEETSPOT_MIN_DEG,
  MAX_INTEGRITY,
  MAPS,
} from '../game/config';
import type { HudSnapshot } from '../game/engine';
import { formatClock, formatDistanceKm } from '../game/rules';

type TouchControlId = 'left' | 'right' | 'throttle' | 'brake' | 'nitro' | 'wheelie';

interface HudOverlayProps {
  hud: HudSnapshot;
  muted: boolean;
  showTouchControls?: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onCycleCamera: () => void;
  onTouchControl: (control: TouchControlId, active: boolean) => void;
}

const CAMERA_LABELS = {
  chase: 'خلفية',
  cockpit: 'مقود',
  cinematic: 'سينمائية',
} as const;

interface TouchControlButtonProps {
  control: TouchControlId;
  label: string;
  className: string;
  activeClassName: string;
  testId?: string;
  onTouchControl: (control: TouchControlId, active: boolean) => void;
  children: ReactNode;
}

function TouchControlButton({
  control,
  label,
  className,
  activeClassName,
  testId,
  onTouchControl,
  children,
}: TouchControlButtonProps) {
  const [pressed, setPressed] = useState(false);

  const release = () => {
    setPressed(false);
    onTouchControl(control, false);
  };

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={testId}
      aria-label={label}
      aria-pressed={pressed}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointer events without active pointerId
        }
        setPressed(true);
        onTouchControl(control, true);
      }}
      onPointerUp={(e) => {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
        release();
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      style={{ touchAction: 'none' }}
      className={`${className} ${pressed ? activeClassName : ''} select-none transition-transform duration-75 cursor-pointer`}
    >
      {children}
    </button>
  );
}

export function HudOverlay({
  hud,
  muted,
  showTouchControls = false,
  onToggleMute,
  onPause,
  onRestart,
  onCycleCamera,
  onTouchControl,
}: HudOverlayProps) {
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [bannerKey, setBannerKey] = useState(0);

  useEffect(() => {
    if (hud.eventSeq === 0) return;
    if (hud.eventTag === 'nearmiss') {
      setBannerText(`تجاوز خطير ×${Math.max(1, hud.combo)}`);
      setBannerKey((k) => k + 1);
    } else if (hud.eventTag === 'checkpoint') {
      setBannerText('نقطة عبور · +500');
      setBannerKey((k) => k + 1);
    } else if (hud.eventTag === 'pickup') {
      setBannerText('نيترو إضافي');
      setBannerKey((k) => k + 1);
    } else if (hud.eventTag === 'stunt') {
      setBannerText('قفزة بهلوانية · +350');
      setBannerKey((k) => k + 1);
    } else if (hud.eventTag === 'flip') {
      setBannerText('انقلاب! استخدم الفرامل الخلفية');
      setBannerKey((k) => k + 1);
    } else if (hud.eventTag === 'crash') {
      setBannerText('اصطدام!');
      setBannerKey((k) => k + 1);
    }
  }, [hud.eventSeq, hud.eventTag, hud.combo]);

  // Tachometer arc math
  const rpmClamped = Math.max(0, Math.min(1, hud.rpmRatio));
  const arcTotal = 220;
  const arcOffset = arcTotal * (1 - rpmClamped);
  const mapInfo = MAPS[hud.mapId];

  const gaugeColor = hud.nitroActive
    ? '#38bdf8'
    : rpmClamped > 0.84
      ? '#ef4444'
      : '#22c55e';

  return (
    <div className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Top-Right Corner Cluster: Score, Combo, Distance, Shield Integrity */}
      <div
        className={`absolute flex flex-col items-end gap-1.5 ${
          showTouchControls ? 'top-2.5 right-3' : 'top-4 right-4 gap-2'
        }`}
      >
        <div
          className={`rounded-xl flex items-center ${
            showTouchControls ? 'px-3 py-1.5 gap-3' : 'px-4 py-2.5 gap-5'
          }`}
          style={{
            backgroundColor: 'rgba(11, 16, 21, 0.8)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          <div className="text-right">
            <div className="text-[10px] font-bold text-[#f6f4ef]/65 tracking-wider">النقاط</div>
            <div
              className={`font-hud font-bold leading-none text-[#f6f4ef] ${
                showTouchControls ? 'text-lg' : 'text-2xl'
              }`}
              data-testid="hud-score"
            >
              {hud.score.toLocaleString('en-US')}
            </div>
          </div>

          <div className="h-6 w-px bg-white/15" />

          <div className="text-right">
            <div className="text-[10px] font-bold text-[#f6f4ef]/65">المسافة</div>
            <div
              className={`font-hud font-bold leading-none text-[#e2b34c] ${
                showTouchControls ? 'text-sm' : 'text-lg'
              }`}
            >
              {formatDistanceKm(hud.distanceM)} <span className="text-[11px] font-normal">كم</span>
            </div>
          </div>

          {hud.combo > 1 && (
            <>
              <div className="h-6 w-px bg-white/15" />
              <div className={`font-hud font-bold text-[#4ade80] ${showTouchControls ? 'text-base' : 'text-xl'}`}>
                ×{hud.combo}
              </div>
            </>
          )}
        </div>

        {/* Route label + Sprint countdown + Integrity shield pips */}
        <div className="flex items-center gap-2.5 px-1">
          <div className="flex items-center gap-1" aria-label={`السلامة ${hud.integrity} من ${MAX_INTEGRITY}`}>
            {Array.from({ length: MAX_INTEGRITY }).map((_, idx) => {
              const full = idx < hud.integrity;
              return (
                <Shield
                  key={idx}
                  className={`${showTouchControls ? 'w-4 h-4' : 'w-5 h-5'} ${
                    full ? 'text-[#22c55e] fill-[#22c55e]/30' : 'text-white/25 fill-transparent'
                  }`}
                />
              );
            })}
          </div>

          <span className="text-[11px] sm:text-xs font-bold text-[#f6f4ef]/85 hud-text-shadow">
            {mapInfo.nameAr} · {mapInfo.routeCode}
          </span>

          {hud.mode === 'sprint' && (
            <span
              className={`font-hud text-xs sm:text-sm font-bold px-2 py-0.5 rounded ${
                hud.timeRemainingSec < 8
                  ? 'bg-[#dc2626] text-white'
                  : 'bg-[#0e141a]/85 text-[#e2b34c]'
              }`}
            >
              {formatClock(hud.timeRemainingSec)} · {hud.checkpointsPassed}/{hud.totalCheckpoints}
            </span>
          )}

          {hud.mode === 'pursuit' && (
            <span className="font-hud text-[11px] sm:text-xs font-bold px-2 py-0.5 rounded bg-[#0e141a]/85 text-[#facc15] flex items-center gap-1.5">
              <span className="text-[#ef4444]">
                {'★'.repeat(Math.max(1, hud.wantedLevel))}
                {'☆'.repeat(Math.max(0, 5 - hud.wantedLevel))}
              </span>
              <span className="text-white/80">الشرطة {hud.policeGapM}m</span>
              {hud.jumpsCompleted > 0 && <span className="text-[#38bdf8]">قفزات {hud.jumpsCompleted}</span>}
            </span>
          )}
        </div>

        {hud.mode === 'pursuit' && hud.bustedProgress > 0.05 && (
          <div className="px-3 py-1 rounded-lg bg-[#dc2626]/90 text-white text-xs font-bold flex items-center gap-2">
            <span>تحذير: الشرطة قريبة! زد السرعة!</span>
            <div className="w-20 h-1.5 bg-black/40 rounded-full overflow-hidden">
              <div className="h-full bg-white" style={{ width: `${Math.round(hud.bustedProgress * 100)}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* Top-Left Corner Cluster: Compact utility icon buttons */}
      <div
        className={`absolute flex items-center gap-2 pointer-events-auto ${
          showTouchControls ? 'top-2.5 left-3' : 'top-4 left-4'
        }`}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          aria-label="إيقاف مؤقت"
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#0d1319]/84 hover:bg-[#19232d] border border-white/15 flex items-center justify-center text-[#f6f4ef] cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onRestart();
          }}
          aria-label="إعادة البدء"
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#0d1319]/84 hover:bg-[#19232d] border border-white/15 flex items-center justify-center text-[#f6f4ef] cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#0d1319]/84 hover:bg-[#19232d] border border-white/15 flex items-center justify-center text-[#f6f4ef] cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4 text-[#ef4444]" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          aria-label="تغيير زاوية الكاميرا"
          className="h-9 sm:h-10 px-2.5 sm:px-3 rounded-lg bg-[#0d1319]/84 hover:bg-[#19232d] border border-white/15 flex items-center gap-1.5 text-xs font-bold text-[#f6f4ef] cursor-pointer whitespace-nowrap"
        >
          <Camera className="w-4 h-4 text-[#e2b34c]" />
          <span>{CAMERA_LABELS[hud.cameraMode]}</span>
        </button>
      </div>

      {/* Transient center-upper action feedback banner */}
      {bannerText && (
        <div
          key={bannerKey}
          className="absolute top-[19%] left-1/2 animate-nearmiss pointer-events-none font-extrabold text-xl md:text-2xl hud-stroke whitespace-nowrap"
          style={{
            color: bannerText.includes('اصطدام') ? '#ef4444' : bannerText.includes('نيترو') ? '#38bdf8' : '#facc15',
          }}
        >
          {bannerText}
        </div>
      )}

      {/* Desktop Bottom-Left Full Gauge Cluster (hidden when touch cockpit is active) */}
      {!showTouchControls && (
        <div className="absolute bottom-4 left-4 flex items-end gap-2.5">
          <div
            className="px-4 py-3 rounded-2xl flex items-center gap-4"
            style={{
              backgroundColor: 'rgba(11, 16, 21, 0.80)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            <div className="relative w-20 h-20 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-[215deg]">
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="7"
                  strokeDasharray={`${arcTotal} 300`}
                  strokeLinecap="round"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="7"
                  strokeDasharray={`${arcTotal} 300`}
                  strokeDashoffset={arcOffset}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
                <span className="font-hud text-2xl font-bold leading-none text-white" data-testid="hud-speed">
                  {hud.speedKmh}
                </span>
                <span className="font-hud text-[9px] text-white/65 tracking-wider">KM/H</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 min-w-[78px]">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-bold text-[#f6f4ef]/65">الترس</span>
                <span className="font-hud text-xl font-bold text-[#e2b34c] leading-none">{hud.gear}</span>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#38bdf8] flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5" />
                    نيترو
                  </span>
                  <span className="font-hud text-white/75">{Math.round(hud.nitroRatio * 100)}%</span>
                </div>
                <div className="h-2 w-24 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      hud.nitroActive ? 'bg-[#7dd3fc]' : 'bg-[#0ea5e9]'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, hud.nitroRatio * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Live Projeto Grau Balance & Angle Meter */}
          <div
            className="px-3 py-2.5 rounded-2xl flex flex-col items-center gap-1.5 min-w-[68px]"
            style={{
              backgroundColor: 'rgba(11, 16, 21, 0.80)',
              border: `1px solid ${
                hud.grauZone === 'danger'
                  ? 'rgba(239, 68, 68, 0.85)'
                  : hud.grauZone === 'sweetspot'
                    ? 'rgba(250, 204, 21, 0.72)'
                    : 'rgba(255, 255, 255, 0.12)'
              }`,
            }}
          >
            <span className="text-[10px] font-bold text-[#f6f4ef]/75">زاوية الرفع</span>
            <div className="relative w-3 h-16 rounded-full bg-white/12 overflow-hidden">
              <div
                className="absolute left-0 right-0 bg-[#22c55e]/35"
                style={{
                  bottom: `${(GRAU_SWEETSPOT_MIN_DEG / GRAU_FLIP_ANGLE_DEG) * 100}%`,
                  height: `${((GRAU_SWEETSPOT_MAX_DEG - GRAU_SWEETSPOT_MIN_DEG) / GRAU_FLIP_ANGLE_DEG) * 100}%`,
                }}
              />
              <div
                className="absolute left-0 right-0 top-0 bg-[#ef4444]/40"
                style={{
                  height: `${((GRAU_FLIP_ANGLE_DEG - GRAU_DANGER_MIN_DEG) / GRAU_FLIP_ANGLE_DEG) * 100}%`,
                }}
              />
              <div
                className="absolute bottom-0 left-0 right-0 transition-all duration-75"
                style={{
                  height: `${Math.min(100, (hud.wheelieAngleDeg / GRAU_FLIP_ANGLE_DEG) * 100)}%`,
                  backgroundColor:
                    hud.grauZone === 'danger'
                      ? '#ef4444'
                      : hud.grauZone === 'sweetspot'
                        ? '#facc15'
                        : '#22c55e',
                }}
              />
            </div>
            <span
              className={`font-hud text-sm font-bold leading-none ${
                hud.grauZone === 'danger'
                  ? 'text-[#ef4444]'
                  : hud.grauZone === 'sweetspot'
                    ? 'text-[#facc15]'
                    : 'text-white'
              }`}
              data-testid="hud-wheelie"
            >
              {hud.wheelieAngleDeg}°
            </span>
            {hud.grauZone === 'danger' && (
              <span className="text-[9px] font-bold text-[#fca5a5] whitespace-nowrap">فرامل S</span>
            )}
            {hud.drifting && hud.grauZone !== 'danger' && (
              <span className="text-[9px] font-bold text-[#e2b34c] whitespace-nowrap">انجراف!</span>
            )}
          </div>
        </div>
      )}

      {/* Mobile Landscape Racing Cockpit + Tactile Motorcycle Controls */}
      {showTouchControls && (
        <>
          {/* Compact Center Digital TFT Cockpit Bar (clear of both thumb zones) */}
          <div
            className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-2xl flex items-center gap-3"
            style={{
              backgroundColor: 'rgba(10, 15, 20, 0.84)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            {/* Compact Tachometer + Speed */}
            <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-[215deg]">
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="8"
                  strokeDasharray={`${arcTotal} 300`}
                  strokeLinecap="round"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="8"
                  strokeDasharray={`${arcTotal} 300`}
                  strokeDashoffset={arcOffset}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center pt-0.5">
                <span className="font-hud text-base font-bold leading-none text-white" data-testid="hud-speed">
                  {hud.speedKmh}
                </span>
                <span className="font-hud text-[7px] text-white/60">KM/H</span>
              </div>
            </div>

            {/* Gear + Nitro bar */}
            <div className="flex flex-col gap-1 min-w-[74px]">
              <div className="flex items-center justify-between">
                <span className="font-hud text-xs font-bold text-[#e2b34c]">G{hud.gear}</span>
                <span className="font-hud text-[10px] font-bold text-[#38bdf8] flex items-center gap-0.5">
                  <Flame className="w-3 h-3" />
                  {Math.round(hud.nitroRatio * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${hud.nitroActive ? 'bg-[#7dd3fc]' : 'bg-[#0ea5e9]'}`}
                  style={{ width: `${Math.max(0, Math.min(100, hud.nitroRatio * 100))}%` }}
                />
              </div>
            </div>

            {/* Mini Grau Wheelie Angle Pill */}
            <div className="flex flex-col items-center gap-0.5 border-r border-white/12 pr-2.5">
              <span className="text-[9px] font-bold text-white/65">رفع</span>
              <span
                className={`font-hud text-xs font-bold leading-none ${
                  hud.grauZone === 'danger'
                    ? 'text-[#ef4444]'
                    : hud.grauZone === 'sweetspot'
                      ? 'text-[#facc15]'
                      : 'text-white'
                }`}
                data-testid="hud-wheelie"
              >
                {hud.wheelieAngleDeg}°
              </span>
            </div>
          </div>

          {/* Left Thumb Zone (forced physical LTR: Left arrow on left, Right arrow on right) */}
          <div
            dir="ltr"
            data-testid="touch-steer-cluster"
            className="absolute bottom-3 left-3 flex items-end gap-2.5 pointer-events-auto"
          >
            <TouchControlButton
              control="left"
              label="يسار"
              testId="touch-left"
              onTouchControl={onTouchControl}
              className="w-16 h-16 rounded-2xl bg-[#0e151c]/82 border-2 border-white/20 shadow-[0_6px_18px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center text-white backdrop-blur-sm"
              activeClassName="scale-95 bg-[#16a34a]/90 border-[#4ade80] shadow-[0_0_20px_rgba(34,197,94,0.55)]"
            >
              <ChevronLeft className="w-8 h-8 stroke-[2.6]" />
              <span className="text-[10px] font-bold leading-none text-white/80">يسار</span>
            </TouchControlButton>

            <TouchControlButton
              control="right"
              label="يمين"
              testId="touch-right"
              onTouchControl={onTouchControl}
              className="w-16 h-16 rounded-2xl bg-[#0e151c]/82 border-2 border-white/20 shadow-[0_6px_18px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center text-white backdrop-blur-sm"
              activeClassName="scale-95 bg-[#16a34a]/90 border-[#4ade80] shadow-[0_0_20px_rgba(34,197,94,0.55)]"
            >
              <ChevronRight className="w-8 h-8 stroke-[2.6]" />
              <span className="text-[10px] font-bold leading-none text-white/80">يمين</span>
            </TouchControlButton>
          </div>

          {/* Right Thumb Zone (forced physical LTR: Brake & Gas pedals bottom, Nitro & Grau triggers top) */}
          <div
            dir="ltr"
            data-testid="touch-pedal-cluster"
            className="absolute bottom-3 right-3 flex flex-col items-end gap-2 pointer-events-auto"
          >
            {/* Upper trigger row: Nitro + Grau Wheelie */}
            <div className="flex items-center gap-2">
              <TouchControlButton
                control="nitro"
                label="نيترو"
                testId="touch-nitro"
                onTouchControl={onTouchControl}
                className="h-11 px-3.5 rounded-xl bg-[#0284c7]/85 border border-[#7dd3fc]/45 shadow-md flex items-center gap-1.5 text-white font-extrabold text-xs"
                activeClassName="scale-95 bg-[#0ea5e9] border-white shadow-[0_0_18px_rgba(56,189,248,0.75)]"
              >
                <Flame className="w-4 h-4 fill-current" />
                <span>نيترو</span>
              </TouchControlButton>

              <TouchControlButton
                control="wheelie"
                label="رفع العجلة"
                testId="touch-wheelie"
                onTouchControl={onTouchControl}
                className="h-11 px-3.5 rounded-xl bg-[#d97706]/88 border border-[#fcd34d]/45 shadow-md flex items-center gap-1 text-white font-extrabold text-xs"
                activeClassName="scale-95 bg-[#f59e0b] border-white shadow-[0_0_18px_rgba(250,204,21,0.7)]"
              >
                <span>رفع</span>
                <span className="font-hud text-[10px] opacity-85">GRAU</span>
              </TouchControlButton>
            </div>

            {/* Lower pedal row: Brake pedal + Ribbed Throttle Accelerator pedal */}
            <div className="flex items-end gap-2.5">
              <TouchControlButton
                control="brake"
                label="فرامل"
                testId="touch-brake"
                onTouchControl={onTouchControl}
                className="w-14 h-16 rounded-2xl bg-[#991b1b]/88 border-2 border-[#fca5a5]/35 shadow-[0_6px_16px_rgba(0,0,0,0.45)] flex flex-col items-center justify-between py-2 text-white"
                activeClassName="scale-95 bg-[#dc2626] border-white shadow-[0_0_18px_rgba(239,68,68,0.7)]"
              >
                <div className="flex flex-col gap-1 w-8 opacity-45">
                  <div className="h-0.5 rounded bg-white" />
                  <div className="h-0.5 rounded bg-white" />
                  <div className="h-0.5 rounded bg-white" />
                </div>
                <span className="text-xs font-extrabold leading-none">فرامل</span>
              </TouchControlButton>

              <TouchControlButton
                control="throttle"
                label="بنزين وتسارع"
                testId="touch-throttle"
                onTouchControl={onTouchControl}
                className="w-16 h-20 rounded-2xl bg-gradient-to-t from-[#14532d]/95 to-[#16a34a]/92 border-2 border-[#86efac]/45 shadow-[0_8px_22px_rgba(0,0,0,0.5)] flex flex-col items-center justify-between py-2.5 text-white"
                activeClassName="scale-95 from-[#15803d] to-[#22c55e] border-white shadow-[0_0_24px_rgba(34,197,94,0.75)]"
              >
                <div className="flex flex-col gap-1.5 w-10 opacity-45">
                  <div className="h-1 rounded bg-white" />
                  <div className="h-1 rounded bg-white" />
                  <div className="h-1 rounded bg-white" />
                  <div className="h-1 rounded bg-white" />
                </div>
                <span className="text-xs font-extrabold tracking-wide leading-none">بنزين</span>
              </TouchControlButton>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
