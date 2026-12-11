import { ArtThumb } from './Art';

export function NftArt({ id, name, imageUrl }: { id: string; name: string; imageUrl?: string }) {
  return <ArtThumb imageUrl={imageUrl} name={name || id} />;
}
