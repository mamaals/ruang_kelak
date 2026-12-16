import { MediaType } from '@prisma/client';
import type { MediaMime } from './media-formats';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const audioBrands = new Set(['M4A ', 'M4B ']);
const videoBrands = new Set(['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ']);

function brands(bytes: Buffer) {
  if (bytes.length < 16 || bytes.toString('latin1', 4, 8) !== 'ftyp') return [];
  const size = bytes.readUInt32BE(0);
  if (size < 16 || size > bytes.length || size % 4 !== 0) return [];
  const result = [bytes.toString('latin1', 8, 12)];
  for (let offset = 16; offset < size; offset += 4) result.push(bytes.toString('latin1', offset, offset + 4));
  return result;
}

function isMpegAudio(bytes: Buffer) {
  if (bytes.toString('latin1', 0, 3) === 'ID3') {
    return bytes.length >= 10 && bytes[3] >= 2 && bytes[3] <= 4 && bytes[4] === 0 &&
      (bytes[6] | bytes[7] | bytes[8] | bytes[9]) < 0x80;
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || (bytes[1] & 0xe0) !== 0xe0) return false;
  const version = (bytes[1] >> 3) & 3;
  const layer = (bytes[1] >> 1) & 3;
  const bitrate = bytes[2] >> 4;
  const sampleRate = (bytes[2] >> 2) & 3;
  return version !== 1 && layer === 1 && bitrate > 0 && bitrate < 15 && sampleRate !== 3;
}

function readVint(bytes: Buffer, offset: number, keepMarker: boolean) {
  const first = bytes[offset];
  if (!first) return undefined;
  let mask = 0x80;
  let width = 1;
  while (!(first & mask)) { mask >>= 1; width++; }
  if (width > 4 || offset + width > bytes.length) return undefined;
  let value = keepMarker ? first : first & (mask - 1);
  for (let i = 1; i < width; i++) value = value * 256 + bytes[offset + i];
  return { value, end: offset + width };
}

function isWebm(bytes: Buffer) {
  const header = readVint(bytes, 0, true);
  if (header?.value !== 0x1a45dfa3) return false;
  const size = readVint(bytes, header.end, false);
  if (!size || size.end + size.value > bytes.length) return false;
  const end = size.end + size.value;
  for (let offset = size.end; offset < end;) {
    const id = readVint(bytes, offset, true);
    const payload = id && readVint(bytes, id.end, false);
    if (!id || !payload) return false;
    offset = payload.end + payload.value;
    if (offset > end) return false;
    if (id.value === 0x4282) return bytes.toString('latin1', payload.end, offset) === 'webm';
  }
  return false;
}

export function sniffMedia(bytes: Buffer, type: MediaType): MediaMime | undefined {
  if (!bytes.length) return undefined;
  const riff = bytes.toString('latin1', 0, 4) === 'RIFF';
  const subtype = bytes.toString('latin1', 8, 12);
  if (type === 'IMAGE') {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.subarray(0, png.length).equals(png)) return 'image/png';
    if (riff && subtype === 'WEBP') return 'image/webp';
    return undefined;
  }
  const tokens = brands(bytes);
  const audioBrand = tokens.some(token => audioBrands.has(token));
  const videoBrand = tokens.some(token => videoBrands.has(token));
  if (type === 'VIDEO') {
    if (videoBrand && !audioBrands.has(tokens[0])) return 'video/mp4';
    return isWebm(bytes) ? 'video/webm' : undefined;
  }
  if (riff && subtype === 'WAVE') return 'audio/wav';
  if (bytes.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (isMpegAudio(bytes)) return 'audio/mpeg';
  if (audioBrand || videoBrand) return 'audio/mp4';
  return isWebm(bytes) ? 'audio/webm' : undefined;
}
