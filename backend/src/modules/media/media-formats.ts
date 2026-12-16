import { MediaType } from '@prisma/client';

export const mediaByteLimit: Record<MediaType, number> = {
  IMAGE: 10 * 1024 * 1024,
  AUDIO: 25 * 1024 * 1024,
  VIDEO: 100 * 1024 * 1024,
};

export const mediaExtensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
} as const;

export type MediaMime = keyof typeof mediaExtensions;

export function mediaExtension(mime: string) {
  return Object.hasOwn(mediaExtensions, mime) ? mediaExtensions[mime as MediaMime] : undefined;
}
