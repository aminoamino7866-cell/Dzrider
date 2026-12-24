import { useState, useEffect } from 'react';
import { Flame, Instagram, Play, ShieldAlert, Sparkles, Trophy, Zap } from 'lucide-react';

interface IntroSplashProps {
  onEnter: () => void;
}

export function IntroSplash({ onEnter }: IntroSplashProps) {
  const [progress, setProgress] = useState(15);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          clearInterval(timer);
          setLoaded(true);
          return 100;
        }
        return prev + Math.floor(Math.random() * 22) + 12;
      });
    }, 180);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col items-center justify-between p-6 md:p-12 select-none overflow-hidden"
      style={{
        background: 'radial-gradient(circle at center, #18222d 0%, #0b1016 70%, #06080b 100%)',
      }}
    >
      {/* Background ambient lighting glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-[#16a34a]/12 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute top-1/4 right-1/4 w-[350px] h-[350px] bg-[#d9a036]/10 rounded-full blur-[100px] pointer-events-none" />

      {/* Top Studio Brand & Instagram Channel Badge */}
      <div className="flex flex-col md:flex-row items-center justify-between w-full max-w-2xl gap-3 opacity-95">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/6 border border-white/12 text-xs font-bold text-[#f6f4ef]/85">
          <Sparkles className="w-3.5 h-3.5 text-[#e2b34c]" />
          <span>ديزاد جيمز ستوديوز تقدم</span>
        </div>

        <a
          href="https://instagram.com"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#833ab4] via-[#fd1d1d] to-[#fcb045] text-white text-xs font-bold shadow-lg hover:scale-105 transition-transform pointer-events-auto"
        >
          <Instagram className="w-4 h-4" />
          <span>قناتي على انستغرام</span>
        </a>
      </div>

      {/* Center Game Title & Algerian Emblem */}
      <div className="flex flex-col items-center gap-5 text-center max-w-xl my-auto">
        <div className="relative">
          {/* Algerian Highway Road Shield Emblem */}
          <svg
            viewBox="0 0 96 80"
            className="w-24 h-20 md:w-28 md:h-24 mx-auto mb-3"
            role="img"
            aria-label="شعار ديزاد رايدر"
            style={{ filter: 'drop-shadow(0 8px 24px rgba(22, 163, 74, 0.4))' }}
          >
            <rect x="3" y="3" width="90" height="74" rx="12" fill="#16a34a" stroke="#f6f4ef" strokeWidth="5" />
            <rect x="12" y="10" width="72" height="24" rx="4" fill="#dc2626" />
            <text
              x="48"
              y="28"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="Chakra Petch, monospace"
              fontSize="18"
              fontWeight="700"
            >
              DZ W16
            </text>
            <text
              x="48"
              y="63"
              textAnchor="middle"
              fill="#f6f4ef"
              fontFamily="Chakra Petch, monospace"
              fontSize="28"
              fontWeight="700"
            >
              RIDER
            </text>
          </svg>

          <h1
            className="text-5xl md:text-7xl font-black tracking-wider text-[#f6f4ef] hud-stroke uppercase"
            style={{ textShadow: '0 4px 20px rgba(0,0,0,0.85)' }}
          >
            DZ RIDER
          </h1>
          <h2 className="text-xl md:text-2xl font-extrabold text-[#e2b34c] tracking-widest mt-1">
            ديزاد رايدر · مشروع جراو
          </h2>
        </div>

        <p className="text-sm md:text-base text-[#f6f4ef]/75 max-w-md leading-relaxed">
          أقوى محاكي لدراجات وهران وشارع الجزائر مع أسطول سيارات واقعية (Doblo, 207, Symbol, Logan, Leon) وتحديات الرفع (Proyecto Grau).
        </p>

        {/* Feature Highlights Badges */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <div className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 text-xs font-bold text-[#4ade80]">
            <Zap className="w-4 h-4" />
            <span>رسومات PBR فائقة</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 text-xs font-bold text-[#38bdf8]">
            <Flame className="w-4 h-4" />
            <span>فيزياء جراو الحقيقية</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 text-xs font-bold text-[#facc15]">
            <Trophy className="w-4 h-4" />
            <span>لوحة صدارة عالمية</span>
          </div>
        </div>
      </div>

      {/* Bottom Progress or Start CTA */}
      <div className="w-full max-w-md flex flex-col items-center gap-4">
        {!loaded ? (
          <div className="w-full flex flex-col items-center gap-2">
            <div className="w-full flex items-center justify-between text-xs font-bold text-[#f6f4ef]/75">
              <span>جارِ تحضير المحرك ثلاثي الأبعاد والبيئات...</span>
              <span className="font-hud">{Math.min(100, progress)}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#16a34a] to-[#4ade80] transition-all duration-200"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onEnter}
            className="w-full py-4 px-8 rounded-2xl bg-[#16a34a] hover:bg-[#15803d] active:scale-[0.98] text-white font-black text-lg md:text-xl flex items-center justify-center gap-3 transition-all cursor-pointer shadow-[0_8px_30px_rgba(22,163,74,0.5)] border border-[#4ade80]/40 animate-pulse"
          >
            <Play className="w-6 h-6 fill-current" />
            <span>اضغط للبدء والقيادة</span>
          </button>
        )}

        <div className="text-[11px] text-[#f6f4ef]/50 text-center">
          صنع بكل إتقان لعشاق التحدي والسرعة · DZ Rider 2026
        </div>
      </div>
    </div>
  );
}
