import { ApiError } from './api-client';

export const mediaLabels = { IMAGE: 'Image', AUDIO: 'Audio', VIDEO: 'Video' } as const;
export const blockLabels = { TEXT: 'Text', ...mediaLabels };
export type MediaType = keyof typeof mediaLabels;

export type StoryMedia = {
  id: string;
  mediaType: MediaType;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
};
export type StoryBlock = {
  id: string;
  capsuleId: string;
  type: keyof typeof blockLabels;
  position: number;
  textContent: string | null;
  caption: string | null;
  creator: { id: string; name: string };
  media: StoryMedia | null;
  createdAt: string;
  updatedAt: string;
};
export type StoryResponse = { blocks: StoryBlock[] };

const storyCharacters = /^(?:[^\0\p{Cf}]|[\u200c\u200d])*$/u;

export function validateStoryText(value: string, limit: number) {
  return [...value].length <= limit && storyCharacters.test(value);
}

export const mediaRules: Record<MediaType, { limitMiB: number; accept: string }> = {
  IMAGE: { limitMiB: 10, accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp' },
  AUDIO: { limitMiB: 25, accept: '.mp3,.m4a,.wav,.ogg,.webm,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm' },
  VIDEO: { limitMiB: 100, accept: '.mp4,.webm,video/mp4,video/webm' },
};

export function validateMediaFile(file: File, type: MediaType) {
  const rule = mediaRules[type];
  if (!file.size) return 'Choose a file that is not empty.';
  if (file.size > rule.limitMiB * 1024 * 1024) return 'Choose a file no larger than ' + rule.limitMiB + ' MiB.';
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
  const accepted = rule.accept.split(',');
  if (file.type === 'image/svg+xml' || (!accepted.includes(file.type) && (!extension || !accepted.includes(extension))))
    return 'Choose a supported ' + mediaLabels[type].toLowerCase() + ' file.';
}

export function storyErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 413) return 'This file exceeds the maximum size for its type.';
    if (error.status === 415) return 'The file format does not match this block.';
    if (error.code === 'STORY_SEALED') return 'This story is locked while the capsule is sealed.';
    if (error.code === 'CAPSULE_NOT_DRAFT') return 'This capsule is read-only.';
    if (error.code === 'BLOCK_NOT_FOUND') return 'This block no longer exists.';
    if (error.code === 'MEDIA_NOT_AVAILABLE') return 'This upload is no longer available. Choose the file again.';
    if (error.status === 404) return 'The story or media could not be found.';
    if (error.status === 400) return 'Check the story fields and try again.';
  }
  return 'Could not complete this story action. Please try again.';
}

export function blockNumber(position: number) {
  return String(position + 1).padStart(2, '0');
}

export function blockPreview(block: StoryBlock) {
  const raw = block.type === 'TEXT' ? block.textContent : block.caption || block.media?.originalFilename;
  const line = raw?.trim().split(/\r?\n/, 1)[0] || blockLabels[block.type];
  const characters = [...line];
  return characters.length > 50 ? characters.slice(0, 50).join('') + '…' : line;
}

export function mediaSize(bytes: number) {
  return bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MiB'
    : Math.max(1, Math.round(bytes / 1024)) + ' KiB';
}
