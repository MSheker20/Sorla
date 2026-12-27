import type {CSSProperties, ReactNode} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SHAPE_PATHS, TEAM_SHAPES} from '../../frontend/src/components/team/shapes';
import {C, F, optColor, stamp, teamColor} from './theme';

/** 0→1 yay; damping 200 aşmasız, küçük değer zıplar. */
export const useEnter = (delay = 0, damping = 200, durationInFrames?: number) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return spring({frame: frame - delay, fps, config: {damping}, durationInFrames});
};

/** Kelime kelime bulanıklıktan çıkan başlık; *kelime* vurgu rengiyle yazılır. */
export const Headline = ({text, delay = 0, size = 104, align = 'left'}: {text: string; delay?: number; size?: number; align?: 'left' | 'center'}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return (
    <h1
      style={{
        fontFamily: F.sans,
        fontWeight: 800,
        fontSize: size,
        lineHeight: 1.02,
        letterSpacing: '-0.035em',
        margin: 0,
        color: C.ink,
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: '0.24em',
        justifyContent: align === 'center' ? 'center' : 'flex-start',
      }}
    >
      {text.split(' ').map((raw, i) => {
        const p = spring({frame: frame - delay - i * 3, fps, config: {damping: 200}, durationInFrames: 20});
        const em = raw.startsWith('*') && raw.endsWith('*');
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              opacity: p,
              transform: `translateY(${(1 - p) * 0.45}em)`,
              filter: `blur(${(1 - p) * 12}px)`,
              color: em ? C.accent : undefined,
            }}
          >
            {em ? raw.slice(1, -1) : raw}
          </span>
        );
      })}
    </h1>
  );
};

export const Eyebrow = ({children, delay = 0}: {children: ReactNode; delay?: number}) => {
  const p = useEnter(delay);
  return (
    <div style={{display: 'flex', alignItems: 'center', gap: 16, opacity: p, fontFamily: F.mono, fontWeight: 500, fontSize: 28, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted}}>
      <span style={{width: 18, height: 18, borderRadius: 4, background: C.accent, transform: `scale(${p})`}} />
      {children}
    </div>
  );
};

export const Sub = ({children, delay = 0}: {children: ReactNode; delay?: number}) => {
  const p = useEnter(delay);
  return <p style={{margin: 0, fontFamily: F.sans, fontWeight: 450, fontSize: 40, lineHeight: 1.3, color: C.muted, opacity: p, transform: `translateY(${(1 - p) * 24}px)`}}>{children}</p>;
};

/** Zıplayarak beliren sarmalayıcı. */
export const Pop = ({delay = 0, children, style}: {delay?: number; children: ReactNode; style?: CSSProperties}) => {
  const p = useEnter(delay, 14);
  return <div style={{...style, opacity: Math.min(1, p * 2), transform: `${style?.transform ?? ''} scale(${interpolate(p, [0, 1], [0.6, 1])})`}}>{children}</div>;
};

/** Kâğıt zemin + yavaş kayan nokta ızgarası. */
const Paper = ({children}: {children: ReactNode}) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        background: C.paper,
        backgroundImage: `radial-gradient(${C.line} 2px, transparent 2px)`,
        backgroundSize: '48px 48px',
        backgroundPosition: `${frame * 0.4}px ${frame * 0.2}px`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

/** Dikey (Reels) tuval mi? */
export const useVertical = () => {
  const {width, height} = useVideoConfig();
  return height > width;
};

/** Standart özellik sahnesi: yatayda solda başlık, sağda canlı örnek; dikeyde başlık üstte. */
export const Split = ({eyebrow, title, sub, children}: {eyebrow: string; title: string; sub?: string; children: ReactNode}) => {
  const v = useVertical();
  return (
  <Paper>
    {/* Dikeyde üst ve alt boşluk Reels arayüzünün kapladığı alanı korur. */}
    <AbsoluteFill style={v ? {padding: '240px 80px 300px', flexDirection: 'column', gap: 64} : {padding: '120px 120px', flexDirection: 'row', alignItems: 'center', gap: 80}}>
      <div style={{flex: v ? '0 0 auto' : '0 0 740px', display: 'flex', flexDirection: 'column', gap: 36}}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <Headline text={title} delay={4} size={v ? 124 : 104} />
        {sub ? <Sub delay={16}>{sub}</Sub> : null}
      </div>
      <div style={{flex: 1, alignSelf: 'stretch', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>{children}</div>
    </AbsoluteFill>
  </Paper>
  );
};

export const Centered = ({children}: {children: ReactNode}) => (
  <Paper>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 40, padding: useVertical() ? 80 : 120}}>{children}</AbsoluteFill>
  </Paper>
);

export const TeamMark = ({i, size = 56}: {i: number; size?: number}) => (
  <svg viewBox="0 0 24 24" width={size} height={size} style={{display: 'block', overflow: 'visible'}}>
    <path d={SHAPE_PATHS[TEAM_SHAPES[i % TEAM_SHAPES.length]]} fill={teamColor(i)} stroke={C.ink} strokeWidth={1.4} strokeLinejoin="round" />
  </svg>
);

export const OptionKey = ({i, size = 120, label, style}: {i: number; size?: number; label?: string; style?: CSSProperties}) => (
  <div
    style={{
      height: size,
      minWidth: size,
      padding: label ? '0 32px' : 0,
      borderRadius: 12,
      border: `3px solid ${C.ink}`,
      boxShadow: `5px 5px 0 0 ${C.ink}`,
      background: optColor(i),
      color: C.paper,
      display: 'flex',
      alignItems: 'center',
      gap: 24,
      justifyContent: label ? 'flex-start' : 'center',
      fontFamily: F.sans,
      fontWeight: 800,
      fontSize: size * 0.42,
      ...style,
    }}
  >
    <span>{'ABCDEF'[i]}</span>
    {label ? <span style={{fontWeight: 600, fontSize: size * 0.3}}>{label}</span> : null}
  </div>
);

export const Chip = ({children, accent = false, style}: {children: ReactNode; accent?: boolean; style?: CSSProperties}) => (
  <div
    style={{
      ...stamp(4),
      background: accent ? C.accent : C.paper,
      color: accent ? C.paper : C.ink,
      borderRadius: 999,
      padding: '12px 28px',
      fontFamily: F.sans,
      fontWeight: 700,
      fontSize: 30,
      whiteSpace: 'nowrap',
      ...style,
    }}
  >
    {children}
  </div>
);

/** Sorla wordmark'ı: frontend/src/components/Wordmark.tsx ile aynı ("o" tikli düğme). Boyut fontSize ile. */
export const Wordmark = ({size = 200}: {size?: number}) => (
  <div style={{display: 'inline-flex', alignItems: 'baseline', whiteSpace: 'nowrap', borderRadius: 999, background: C.accent, padding: '0.14em 0.43em 0.24em', fontFamily: F.logo, fontWeight: 700, fontSize: size, lineHeight: 1, letterSpacing: '-0.01em', color: C.paper, boxShadow: `0 0.1em 0 ${C.ink}`}}>
    s
    <svg viewBox="0 0 64 64" style={{margin: '0 0.03em', width: '0.53em', height: '0.53em'}}>
      <circle cx="32" cy="32" r="30" fill="currentColor" />
      <path d="M19 33 L28 42 L46 22" fill="none" stroke={C.accent} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    rla
  </div>
);
