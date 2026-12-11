import { useId, useState, type ReactNode } from 'react';

export const ART_STYLES = ['nebula', 'pulse', 'ember', 'prism', 'orbit', 'glyph', 'frost', 'bloom', 'signal', 'wave', 'relic', 'grid'] as const;
export type ArtStyle = (typeof ART_STYLES)[number];

export function artUrl(style: string, seed: string): string {
  return `https://art.minerva.test/v1/${style}/${seed}`;
}

export function parseArtUrl(url: string): { style: ArtStyle; seed: string } | null {
  const match = /^https:\/\/art\.minerva\.test\/v1\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(url);
  if (!match?.[1] || !match[2]) return null;
  const style = ART_STYLES.find((item) => item === match[1]);
  if (!style) return null;
  return { style, seed: match[2] };
}

function mix(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(seed: string, index: number): number {
  return mix(`${seed}:${index}`);
}

function hsl(seed: string, index: number, sat: number, light: number): string {
  return `hsl(${pick(seed, index) % 360} ${sat}% ${light}%)`;
}

function styleFrom(name: string): ArtStyle {
  return ART_STYLES[mix(name) % ART_STYLES.length] ?? 'nebula';
}

function Generated({ style, seed }: { style: ArtStyle; seed: string }) {
  const gid = useId().replace(/:/g, '');
  const a = hsl(seed, 1, 78, 58);
  const b = hsl(seed, 2, 70, 42);
  const c = hsl(seed, 3, 64, 18);
  const ink = hsl(seed, 4, 30, 96);
  const n = (index: number, mod: number, offset = 0) => offset + (pick(seed, index) % mod);
  let body: ReactNode;
  if (style === 'nebula') {
    body = (
      <>
        <circle cx={n(5, 30, 18)} cy={n(6, 24, 16)} r={n(7, 16, 18)} fill={a} opacity="0.9" />
        <circle cx={n(8, 26, 40)} cy={n(9, 20, 36)} r={n(10, 14, 16)} fill={b} opacity="0.85" />
        <circle cx="40" cy="40" r="6" fill={ink} />
      </>
    );
  } else if (style === 'pulse') {
    body = (
      <>
        {[14, 24, 34].map((r) => (
          <circle key={r} cx="40" cy="40" r={r} fill="none" stroke={r === 24 ? a : b} strokeWidth="3" />
        ))}
        <circle cx="40" cy="40" r="6" fill={ink} />
      </>
    );
  } else if (style === 'ember') {
    body = (
      <>
        <path d={`M40 8 L${n(5, 16, 58)} 72 L${n(6, 16, 10)} 72 Z`} fill={a} />
        <path d="M40 22 L54 70 L26 70 Z" fill={b} />
        <path d="M40 36 L48 68 L32 68 Z" fill={ink} />
      </>
    );
  } else if (style === 'prism') {
    body = (
      <>
        <polygon points="40,6 74,28 62,70 18,70 6,28" fill={b} />
        <polygon points="40,16 60,32 52,62 28,62 20,32" fill={a} />
        <polygon points="40,28 48,40 40,58 32,40" fill={ink} />
      </>
    );
  } else if (style === 'orbit') {
    body = (
      <>
        <ellipse cx="40" cy="40" rx="30" ry="14" fill="none" stroke={a} strokeWidth="3" transform={`rotate(${n(5, 80, -20)} 40 40)`} />
        <ellipse cx="40" cy="40" rx="22" ry="30" fill="none" stroke={b} strokeWidth="3" />
        <circle cx={n(6, 20, 30)} cy={n(7, 20, 28)} r="7" fill={ink} />
      </>
    );
  } else if (style === 'glyph') {
    body = (
      <>
        <rect x="14" y="14" width="52" height="52" fill="none" stroke={a} strokeWidth="3" />
        <path d={`M24 54 L40 ${n(5, 16, 16)} L56 54`} fill="none" stroke={ink} strokeWidth="3" />
        <circle cx="40" cy="40" r="4" fill={b} />
      </>
    );
  } else if (style === 'frost') {
    body = (
      <>
        <rect x="18" y="18" width="28" height="28" transform="rotate(45 40 40)" fill={a} />
        <rect x="28" y="28" width="24" height="24" transform="rotate(18 40 40)" fill={b} />
        <circle cx="40" cy="40" r="4" fill={ink} />
      </>
    );
  } else if (style === 'bloom') {
    body = (
      <>
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <ellipse key={deg} cx="40" cy="22" rx="8" ry="16" fill={deg % 120 === 0 ? a : b} transform={`rotate(${deg} 40 40)`} />
        ))}
        <circle cx="40" cy="40" r="7" fill={ink} />
      </>
    );
  } else if (style === 'signal') {
    body = (
      <>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={12 + i * 12} y={58 - n(10 + i, 36, 12)} width="8" height={n(10 + i, 36, 12)} fill={i % 2 ? a : b} />
        ))}
      </>
    );
  } else if (style === 'wave') {
    body = (
      <>
        <path d="M4 28 C18 12 28 44 40 28 C52 12 62 44 76 28" fill="none" stroke={a} strokeWidth="4" />
        <path d="M4 46 C18 30 28 62 40 46 C52 30 62 62 76 46" fill="none" stroke={b} strokeWidth="4" />
        <circle cx={n(8, 40, 20)} cy="36" r="5" fill={ink} />
      </>
    );
  } else if (style === 'relic') {
    body = (
      <>
        <circle cx="40" cy="40" r="28" fill="none" stroke={a} strokeWidth="3" />
        <circle cx="40" cy="40" r="18" fill={b} />
        <path d="M40 26 L46 40 L40 54 L34 40 Z" fill={ink} />
      </>
    );
  } else {
    body = (
      <>
        {Array.from({ length: 16 }, (_, i) => {
          const x = 12 + (i % 4) * 16;
          const y = 12 + Math.floor(i / 4) * 16;
          return <rect key={i} x={x} y={y} width="10" height="10" fill={i % 3 === 0 ? a : i % 3 === 1 ? b : c} />;
        })}
      </>
    );
  }
  return (
    <svg className="gen" viewBox="0 0 80 80" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c} />
          <stop offset="1" stopColor="#07080d" />
        </linearGradient>
      </defs>
      <rect width="80" height="80" fill={`url(#${gid})`} />
      {body}
    </svg>
  );
}

export function ArtThumb({
  imageUrl,
  name,
  progress = 0,
  large = false,
}: {
  imageUrl?: string;
  name: string;
  progress?: number;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const parsed = imageUrl && !failed ? parseArtUrl(imageUrl) : null;
  const external = Boolean(imageUrl) && !parsed && !failed;
  const color = progress >= 100 ? '#16c784' : progress >= 55 ? '#38bdf8' : '#3b82f6';
  return (
    <div
      className={large ? 'thumb lg' : 'thumb'}
      style={{ background: `conic-gradient(${color} ${progress}%, #1f2636 ${progress}% 100%)` }}
    >
      <div className="thumb-face">
        {external ? (
          <img alt="" src={imageUrl} onError={() => setFailed(true)} />
        ) : (
          <Generated style={parsed?.style ?? styleFrom(name)} seed={parsed?.seed ?? name} />
        )}
      </div>
    </div>
  );
}
