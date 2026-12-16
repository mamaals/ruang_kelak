import { ApiError } from '../../common/errors';

export function mediaRange(header: string | undefined, size: number) {
  if (header === undefined) return undefined;
  const invalid = () => new ApiError('RANGE_NOT_SATISFIABLE', 'Requested range not satisfiable', 416);
  const result = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!result || size <= 0) throw invalid();
  const [, first, last] = result;
  if (!first) {
    const suffix = Number(last);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) throw invalid();
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }
  const start = Number(first);
  const end = last ? Number(last) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) throw invalid();
  return { start, end: Math.min(end, size - 1) };
}
