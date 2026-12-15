import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Request, Response } from 'express';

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
  429: ['RATE_LIMIT_EXCEEDED', 'Too many requests'],
  503: ['SERVICE_UNAVAILABLE', 'Service unavailable'],
};

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const statusCode = exception instanceof HttpException ? exception.getStatus() : 500;
    const [code, message] = defaults[statusCode] ?? ['INTERNAL_SERVER_ERROR', 'Internal server error'];
    const known = exception instanceof ApiError ? exception : undefined;
    if (known?.retryAfter) res.setHeader('Retry-After', known.retryAfter);
    res.status(statusCode).json({ error: {
      code: known?.code ?? code, message: known?.message ?? message,
      statusCode, timestamp: new Date().toISOString(), path: req.path,
      ...(known?.details ? { details: known.details } : {}),
    } });
  }
}
