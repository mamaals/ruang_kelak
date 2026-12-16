/** PostgreSQL 23514 (check_violation). Prisma 6 may surface it as an unknown request error, so the message is checked too. */
export function isCheckViolation(error: unknown) {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === '23514' || /\b23514\b|_chk\b/.test(error.message);
}
