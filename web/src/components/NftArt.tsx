import { useState } from 'react';

export function NftArt({ id, name, imageUrl }: { id: string; name: string; imageUrl?: string }) {
  const [failed, setFailed] = useState(false);
  if (imageUrl && !failed) {
    return <img className="art" alt="" src={imageUrl} onError={() => setFailed(true)} />;
  }
  const hue = [...(id + name)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const a = 28 + (hue % 28);
  const b = 18 + ((hue * 3) % 24);
  return (
    <div
      className="art art-gen"
      aria-hidden="true"
      style={{
        background: `radial-gradient(circle at 28% 30%, hsl(${a}, 42%, 58%), transparent 42%),
          radial-gradient(circle at 72% 68%, hsl(${b + 70}, 28%, 32%), transparent 46%),
          linear-gradient(160deg, #2a2618, #14160f)`,
      }}
    >
      <span>{name.slice(0, 1).toUpperCase()}</span>
    </div>
  );
}
