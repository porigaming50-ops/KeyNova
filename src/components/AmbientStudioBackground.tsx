/**
 * Rich, calm, GPU-composited colorful studio backdrop that keeps the lower viewport
 * alive with subtle drifting color washes, fine architectural arc ribbons, and rising
 * geometric prism accents — zero pointer interception, zero heavy canvas overhead.
 */
const FLOATING_PRISMS = [
  { left: '7%', bottom: '-24px', size: 10, color: '#FBBF24', delay: '0s', duration: '15s', kind: 'diamond' },
  { left: '19%', bottom: '-30px', size: 14, color: '#34D399', delay: '2.5s', duration: '18s', kind: 'ring' },
  { left: '34%', bottom: '-20px', size: 8, color: '#38BDF8', delay: '5s', duration: '14s', kind: 'diamond' },
  { left: '49%', bottom: '-28px', size: 16, color: '#FB7185', delay: '1s', duration: '20s', kind: 'ring' },
  { left: '63%', bottom: '-22px', size: 9, color: '#FCD34D', delay: '3.8s', duration: '16s', kind: 'diamond' },
  { left: '76%', bottom: '-32px', size: 13, color: '#2DD4BF', delay: '6.5s', duration: '19s', kind: 'ring' },
  { left: '89%', bottom: '-26px', size: 10, color: '#F43F5E', delay: '4.2s', duration: '17s', kind: 'diamond' },
] as const;

export function AmbientStudioBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0A0D14]"
    >
      {/* Subtle architectural micro-dot texture */}
      <div
        className="absolute inset-0 opacity-75"
        style={{
          backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.042) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />

      {/* 4 richly colored, softly drifting studio washes (amber, emerald, sapphire, ruby) */}
      <div
        className="animate-studio-wash-a absolute -left-28 -top-24 h-[380px] w-[380px] rounded-full blur-[95px] sm:h-[520px] sm:w-[520px]"
        style={{
          background:
            'radial-gradient(circle, rgba(245, 158, 11, 0.22) 0%, rgba(217, 119, 6, 0.06) 58%, transparent 78%)',
        }}
      />
      <div
        className="animate-studio-wash-b absolute -right-28 -top-20 h-[360px] w-[360px] rounded-full blur-[95px] sm:h-[500px] sm:w-[500px]"
        style={{
          background:
            'radial-gradient(circle, rgba(16, 185, 129, 0.24) 0%, rgba(13, 148, 136, 0.07) 56%, transparent 78%)',
        }}
      />
      <div
        className="animate-studio-wash-c absolute -bottom-24 -left-20 h-[400px] w-[400px] rounded-full blur-[100px] sm:h-[540px] sm:w-[540px]"
        style={{
          background:
            'radial-gradient(circle, rgba(14, 165, 233, 0.24) 0%, rgba(37, 99, 235, 0.09) 55%, transparent 78%)',
        }}
      />
      <div
        className="animate-studio-wash-d absolute -bottom-28 -right-20 h-[400px] w-[400px] rounded-full blur-[100px] sm:h-[540px] sm:w-[540px]"
        style={{
          background:
            'radial-gradient(circle, rgba(244, 63, 94, 0.24) 0%, rgba(190, 18, 60, 0.08) 55%, transparent 78%)',
        }}
      />

      {/* Luminous multi-tone horizon glow at the lower viewport edge */}
      <div
        className="animate-horizon-breathe absolute inset-x-0 bottom-0 h-[38vh]"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, rgba(15, 23, 42, 0.25) 45%, rgba(14, 165, 233, 0.1) 78%, rgba(244, 63, 94, 0.12) 100%)',
        }}
      />

      {/* Layered architectural curved wave ribbons spanning the bottom half */}
      <svg
        className="absolute inset-x-0 bottom-0 h-[260px] w-full opacity-55 sm:h-[320px]"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="ribbonAmberEmerald" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F59E0B" stopOpacity="0" />
            <stop offset="28%" stopColor="#FBBF24" stopOpacity="0.45" />
            <stop offset="56%" stopColor="#34D399" stopOpacity="0.52" />
            <stop offset="82%" stopColor="#38BDF8" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#F43F5E" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ribbonCyanRose" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0" />
            <stop offset="25%" stopColor="#38BDF8" stopOpacity="0.32" />
            <stop offset="60%" stopColor="#FB7185" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ribbonFill" x1="720" y1="120" x2="720" y2="320" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.09" />
            <stop offset="60%" stopColor="#10B981" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.11" />
          </linearGradient>
        </defs>

        <path
          d="M0 246 C 260 156, 520 296, 820 212 C 1090 136, 1280 236, 1440 198 L 1440 320 L 0 320 Z"
          fill="url(#ribbonFill)"
        />
        <path
          d="M0 246 C 260 156, 520 296, 820 212 C 1090 136, 1280 236, 1440 198"
          stroke="url(#ribbonAmberEmerald)"
          strokeWidth="1.6"
        />
        <path
          d="M0 278 C 320 218, 600 318, 940 248 C 1170 202, 1320 270, 1440 242"
          stroke="url(#ribbonCyanRose)"
          strokeWidth="1.2"
        />
        <path
          d="M0 196 C 310 264, 590 136, 910 204 C 1150 256, 1320 176, 1440 162"
          stroke="url(#ribbonCyanRose)"
          strokeWidth="1"
          strokeDasharray="6 10"
          strokeOpacity="0.6"
        />
      </svg>

      {/* Delicate floating geometric diamonds & hollow rings rising quietly across the viewport */}
      {FLOATING_PRISMS.map((item, idx) => (
        <span
          key={idx}
          className="animate-prism-rise absolute"
          style={{
            left: item.left,
            bottom: item.bottom,
            width: `${item.size}px`,
            height: `${item.size}px`,
            animationDelay: item.delay,
            animationDuration: item.duration,
            borderRadius: item.kind === 'ring' ? '9999px' : '2px',
            border: `1.5px solid ${item.color}`,
            backgroundColor: item.kind === 'diamond' ? `${item.color}28` : 'transparent',
            boxShadow: `0 0 12px ${item.color}55`,
          }}
        />
      ))}

      {/* Subtle corner decorative geometric arcs for crisp studio craft */}
      <svg
        className="absolute bottom-3 right-3 h-28 w-28 opacity-25 sm:h-36 sm:w-36"
        viewBox="0 0 140 140"
        fill="none"
      >
        <path d="M140 40 A100 100 0 0 0 40 140" stroke="#34D399" strokeWidth="1" strokeDasharray="4 6" />
        <path d="M140 72 A68 68 0 0 0 72 140" stroke="#FBBF24" strokeWidth="1.2" />
      </svg>
      <svg
        className="absolute bottom-3 left-3 h-24 w-24 opacity-20 sm:h-32 sm:w-32"
        viewBox="0 0 120 120"
        fill="none"
      >
        <path d="M0 32 A88 88 0 0 1 88 120" stroke="#38BDF8" strokeWidth="1" strokeDasharray="4 6" />
        <path d="M0 64 A56 56 0 0 1 56 120" stroke="#FB7185" strokeWidth="1.2" />
      </svg>
    </div>
  );
}
