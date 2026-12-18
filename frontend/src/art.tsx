import { Activity, FileCheck2, HeartPulse, ScanLine, ShieldCheck } from 'lucide-react'

/** Animated ECG trace (draws itself in a loop). */
export function EcgLine({ className = '', color = '#5eead4', width = 3 }: { className?: string; color?: string; width?: number }) {
  const d = 'M0 70 L70 70 L88 70 L100 22 L114 118 L127 46 L139 70 L230 70 L300 70 L318 70 L330 22 L344 118 L357 46 L369 70 L460 70 L530 70 L548 70 L560 22 L574 118 L587 46 L599 70 L700 70'
  return (
    <svg className={className} viewBox="0 0 700 140" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity=".18" />
      <path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1400" strokeDashoffset="1400"
        style={{ animation: 'ecg 3.4s linear infinite', filter: `drop-shadow(0 0 6px ${color})` }} />
    </svg>
  )
}

/** Animated DNA helix. */
function Helix({ style }: { style?: React.CSSProperties }) {
  const rungs = Array.from({ length: 16 }, (_, i) => i)
  return (
    <svg viewBox="0 0 340 120" style={style} aria-hidden="true">
      {rungs.map((i) => {
        const x = 12 + i * 20
        const delay = `${-i * 0.22}s`
        return (
          <g key={i}>
            <line x1={x} x2={x} y1="22" y2="98" stroke="#99f6e4" strokeOpacity=".28" strokeWidth="2" style={{ transformOrigin: `${x}px 60px`, animation: 'helixscale 3.5s ease-in-out infinite', animationDelay: delay }} />
            <circle cx={x} cy="22" r="5" fill="#5eead4" style={{ animation: 'helixtop 3.5s ease-in-out infinite', animationDelay: delay }} />
            <circle cx={x} cy="98" r="5" fill="#60a5fa" style={{ animation: 'helixbot 3.5s ease-in-out infinite', animationDelay: delay }} />
          </g>
        )
      })}
      <style>{`
        @keyframes helixtop { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(34px) scale(.6); opacity:.5 } }
        @keyframes helixbot { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-34px) scale(.6); opacity:.5 } }
        @keyframes helixscale { 0%,100% { transform: scaleY(1); } 50% { transform: scaleY(.1); } }
      `}</style>
    </svg>
  )
}

/** Large hero illustration for the login page: pulsing heart, ECG, DNA and floating data cards. */
export function LoginArt() {
  return (
    <div className="art" aria-hidden="true">
      {/* heart with pulse rings */}
      <div style={{ position: 'absolute', left: '50%', top: 44, transform: 'translateX(-50%)', width: 150, height: 150, display: 'grid', placeItems: 'center' }}>
        {[0, 0.6, 1.2].map((d) => <span key={d} style={{ position: 'absolute', inset: 24, borderRadius: '50%', border: '2px solid #5eead4', animation: 'pulse-ring 2.4s infinite', animationDelay: `${d}s` }} />)}
        <div style={{ width: 108, height: 108, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'radial-gradient(circle at 30% 25%, #2dd4bf, #0f766e 70%)', boxShadow: '0 0 60px rgba(45,212,191,.55)' }}>
          <HeartPulse size={54} color="#fff" style={{ animation: 'beat 1.3s infinite' }} />
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 100, opacity: .9 }}><EcgLine color="#5eead4" /></div>
      <Helix style={{ position: 'absolute', left: 0, bottom: 0, width: '58%', opacity: .85 }} />

      <div className="glass" style={{ left: 0, top: 10, animationDelay: '0s' }}><span>HbA1c · extracted</span><b>7.4 %</b><span style={{ color: '#fbbf24' }}>● needs review</span></div>
      <div className="glass" style={{ right: 0, top: 0, animationDelay: '-2s' }}><span className="row" style={{ gap: 6 }}><FileCheck2 size={15} /> Summary draft</span><b>12 sources</b><span style={{ color: '#86efac' }}>● cited &amp; traceable</span></div>
      <div className="glass" style={{ right: 20, bottom: 14, animationDelay: '-4s', display: 'flex', gap: 14, alignItems: 'center' }}>
        <ScanLine size={30} color="#93c5fd" /><div><span>Imaging QC score</span><b>92</b></div>
      </div>
      <div className="glass" style={{ left: '38%', bottom: 0, animationDelay: '-1s', padding: '10px 16px', display: 'flex', gap: 10, alignItems: 'center' }}>
        <ShieldCheck size={22} color="#5eead4" /><span style={{ color: '#fff' }}>Audit trail on</span>
      </div>
    </div>
  )
}

export const Logo = ({ size = 40 }: { size?: number }) => (
  <span className="logo" style={{ width: size, height: size, borderRadius: size * 0.3, display: 'grid', placeItems: 'center' }}><Activity size={size * 0.55} color="#fff" /></span>
)
