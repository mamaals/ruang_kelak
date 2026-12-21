import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { CONFIG, Config } from './common/config/env';
import { ApiError, HttpExceptionFilter } from './common/errors';
import { AppSocketIoAdapter } from './modules/collaboration/socket-io.adapter';

export function configure(app: INestApplication) {
  const config = app.get<Config>(CONFIG);
  app.useWebSocketAdapter(new AppSocketIoAdapter(app, config));
  app.useLogger(app.get(Logger));
  
  app.setGlobalPrefix('api/v1');
  
  app.use(helmet({
    frameguard: { action: 'deny' }, referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  }));
  app.use(cookieParser());
  
  app.enableCors({ origin: config.origins, credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Requested-With', 'Range'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Accept-Ranges', 'Content-Range', 'Content-Length', 'Content-Disposition'], maxAge: 600 
  });
  
  // A JSON-escaped astral character can take 12 bytes on the wire.
  const storyJson = json({ limit: '610kb' });
  
  // Keep Nest's default JSON parser registered for all other routes.
  app.use('/api/v1/capsules/:capsuleId/blocks', function storyBody(req: Request, res: Response, next: NextFunction) {
    return storyJson(req, res, next);
  });
  
  app.useGlobalFilters(new HttpExceptionFilter());
  
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: errors => new ApiError('VALIDATION_ERROR', 'Request validation failed', 400,
      errors.flatMap(e => Object.values(e.constraints ?? {}).map(message => ({ field: e.property, message })))),
  }));
}
