export function prismaErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, errorCode } = error as { code?: unknown; errorCode?: unknown };
  const value = code ?? errorCode;
  return typeof value === 'string' && /^P\d{4}$/.test(value) ? value : undefined;
}

/** PostgreSQL 23514 (check_violation). Prisma 6 may surface it as an unknown request error, so the message is checked too. */
export function isCheckViolation(error: unknown) {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === '23514' || /\b23514\b|_chk\b/.test(error.message);
}
