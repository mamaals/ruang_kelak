const seen = new Set<string>();

export function hasSeenOpeningRitual(userId: string, capsuleId: string) {
  return seen.has(userId + ':' + capsuleId);
}

export function markOpeningRitualSeen(userId: string, capsuleId: string) {
  seen.add(userId + ':' + capsuleId);
}

export function clearOpeningRituals(userId: string) {
  for (const key of seen) if (key.startsWith(userId + ':')) seen.delete(key);
}
