import { mediaRange } from './media-range';
import { sniffMedia } from './media-sniff';

function ftyp(major: string, compatible: string) {
  const bytes = Buffer.alloc(20);
  bytes.writeUInt32BE(bytes.length);
  bytes.write('ftyp' + major, 4);
  bytes.write(compatible, 16);
  return bytes;
}

// EBML header containing a DocType node (0x4282) with a four-byte value.
const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);

it('detects the permitted image and audio formats from bytes', () => {
  expect(sniffMedia(Buffer.from('ffd8ff', 'hex'), 'IMAGE')).toBe('image/jpeg');
  expect(sniffMedia(Buffer.from('89504e470d0a1a0a', 'hex'), 'IMAGE')).toBe('image/png');
  expect(sniffMedia(Buffer.from('RIFF0000WEBP'), 'IMAGE')).toBe('image/webp');
  expect(sniffMedia(Buffer.from('RIFF0000WAVE'), 'AUDIO')).toBe('audio/wav');
  expect(sniffMedia(Buffer.from('OggS'), 'AUDIO')).toBe('audio/ogg');
  expect(sniffMedia(Buffer.from('49443304000000000000', 'hex'), 'AUDIO')).toBe('audio/mpeg');
  expect(sniffMedia(Buffer.from('49443304000080000000', 'hex'), 'AUDIO')).toBeUndefined();
  expect(sniffMedia(Buffer.from('ID3 fake text'), 'AUDIO')).toBeUndefined();
  expect(sniffMedia(Buffer.from('ID3'), 'AUDIO')).toBeUndefined();
  expect(sniffMedia(Buffer.from('fffb9064', 'hex'), 'AUDIO')).toBe('audio/mpeg');
  expect(sniffMedia(ftyp('M4A ', 'M4A '), 'AUDIO')).toBe('audio/mp4');
  expect(sniffMedia(webm, 'AUDIO')).toBe('audio/webm');
});

it('recognizes MP4 and WebM video and rejects mismatched or truncated containers', () => {
  expect(sniffMedia(ftyp('isom', 'mp42'), 'VIDEO')).toBe('video/mp4');
  expect(sniffMedia(webm, 'VIDEO')).toBe('video/webm');
  expect(sniffMedia(ftyp('M4A ', 'isom'), 'VIDEO')).toBeUndefined();
  expect(sniffMedia(webm.subarray(0, 10), 'VIDEO')).toBeUndefined();
  expect(sniffMedia(Buffer.from('89504e470d0a1a0a', 'hex'), 'VIDEO')).toBeUndefined();
  expect(sniffMedia(Buffer.from('fff90000', 'hex'), 'AUDIO')).toBeUndefined();
  expect(sniffMedia(Buffer.alloc(0), 'IMAGE')).toBeUndefined();
  expect(sniffMedia(Buffer.from('﻿  <svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'IMAGE')).toBeUndefined();
});

it('parses bounded single byte ranges, including suffix and open-ended ranges', () => {
  expect(mediaRange(undefined, 10)).toBeUndefined();
  expect(mediaRange('bytes=2-4', 10)).toEqual({ start: 2, end: 4 });
  expect(mediaRange('bytes=2-', 10)).toEqual({ start: 2, end: 9 });
  expect(mediaRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 });
  expect(mediaRange('bytes=8-20', 10)).toEqual({ start: 8, end: 9 });
  for (const value of ['bytes=-0', 'bytes=10-', 'bytes=3-2', 'bytes=0-2,5-9', 'items=1-2', 'bytes=9007199254740992-', 'bytes=-'])
    expect(() => mediaRange(value, 10)).toThrow(expect.objectContaining({ status: 416 }));
});
