import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { MulterError } from 'multer';
import { prismaErrorCode } from './db-errors';

export class ApiError extends HttpException {
  constructor(readonly code: string, message: string, status: number,
    readonly details?: { field: string; message: string }[], readonly retryAfter?: number) {
    super(message, status);
  }
}

const defaults: Record<number, [string, string]> = {
  400: ['VALIDATION_ERROR', 'Request validation failed'],
  401: ['UNAUTHORIZED', 'Authentication required'],
  403: ['FORBIDDEN', 'Access denied'],
  404: ['NOT_FOUND', 'Resource not found'],
  413: ['PAYLOAD_TOO_LARGE', 'Request body too large'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'],
  416: ['RANGE_NOT_SATISFIABLE', 'Requested range not satisfiable'],
  429: ['RATE_LIMIT_EXCEEDED', 'Too many requests'],
  503: ['SERVICE_UNAVAILABLE', 'Service unavailable'],
};

const unavailablePrismaCodes = new Set(['P1001', 'P1017', 'P2024', 'P2028', 'P2034']);

// Errors raised by Express middleware (body-parser and other http-errors) are not HttpExceptions.
function externalStatus(exception: unknown) {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const { status, statusCode } = exception as { status?: unknown; statusCode?: unknown };
  const value = typeof status === 'number' ? status : statusCode;
  return typeof value === 'number' && Number.isInteger(value) && value >= 400 && value < 500 ? value : undefined;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const prismaCode = prismaErrorCode(exception);
    const unavailable = prismaCode !== undefined && unavailablePrismaCodes.has(prismaCode);
    const uploadError = exception instanceof MulterError
      ? new ApiError(exception.code === 'LIMIT_FILE_SIZE' ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
        exception.code === 'LIMIT_FILE_SIZE' ? 'File exceeds maximum allowed size' : 'Invalid multipart upload',
        exception.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
      : exception instanceof HttpException && exception.getStatus() === 413 && exception.message === 'File too large'
        ? new ApiError('PAYLOAD_TOO_LARGE', 'File exceeds maximum allowed size', 413)
        : undefined;
    const statusCode = uploadError?.getStatus() ?? (exception instanceof HttpException ? exception.getStatus()
      : unavailable ? 503 : externalStatus(exception) ?? 500);
    const [code, message] = defaults[statusCode] ??
      (statusCode < 500 ? ['BAD_REQUEST', 'Request rejected'] : ['INTERNAL_SERVER_ERROR', 'Internal server error']);
    if (statusCode >= 500) this.logger.error({ path: req.path, method: req.method,
      errorName: exception instanceof Error ? exception.name : typeof exception,
      ...(prismaCode ? { prismaCode } : {}) }, 'Unhandled request error');
    const known = uploadError ?? (exception instanceof ApiError ? exception : undefined);
    const retryAfter = unavailable ? 1 : known?.retryAfter;
    if (retryAfter) res.setHeader('Retry-After', retryAfter);
    res.status(statusCode).json({ error: {
      code: known?.code ?? code, message: known?.message ?? message,
      statusCode, timestamp: new Date().toISOString(), path: req.path,
      ...(known?.details ? { details: known.details } : {}),
    } });
  }
}
