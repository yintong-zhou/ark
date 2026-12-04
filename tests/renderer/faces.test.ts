import { expect, test } from 'vitest';
import { FACES, HEAD_FACE } from '@shared/avatars';
import { faceImage } from '../../src/renderer/components/faces';

test('all gallery avatars have distinct images', () => {
  const images = FACES.map(faceImage);
  expect(images.every(Boolean)).toBe(true);
  expect(new Set(images).size).toBe(FACES.length);
  expect(faceImage(HEAD_FACE)).toBeTruthy();
});

test('old avatar identifiers keep a stable image', () => {
  expect(faceImage('face-11')).toBe(faceImage('face-01'));
  expect(faceImage('face-24')).toBe(faceImage('face-04'));
  expect(faceImage('face-25')).toBeUndefined();
  expect(faceImage('custom')).toBeUndefined();
});
