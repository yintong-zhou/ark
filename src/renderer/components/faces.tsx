import face1 from '../assets/avatars/01.svg';
import face2 from '../assets/avatars/02.svg';
import face3 from '../assets/avatars/03.svg';
import face4 from '../assets/avatars/04.svg';
import face5 from '../assets/avatars/05.svg';
import face6 from '../assets/avatars/06.svg';
import face7 from '../assets/avatars/07.svg';
import face8 from '../assets/avatars/08.svg';
import face9 from '../assets/avatars/09.svg';
import face10 from '../assets/avatars/10.svg';

const faces = [face1, face2, face3, face4, face5, face6, face7, face8, face9, face10];

export function faceImage(id: string): string | undefined {
  if (id === 'face-head') return faces[0];
  const match = /^face-(0[1-9]|1[0-9]|2[0-4])$/.exec(id);
  return match ? faces[(Number(match[1]) - 1) % faces.length] : undefined;
}
