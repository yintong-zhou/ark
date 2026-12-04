import { faceImage } from './faces';
import { SlimeImage } from './SlimeImage';

export function Avatar({ face, size = 40 }: { face: string; size?: number }) {
  return (
    <span aria-hidden className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-raised" style={{ width: size, height: size }}>
      {faceImage(face) && <SlimeImage src={faceImage(face)!} phase={face} />}
    </span>
  );
}
