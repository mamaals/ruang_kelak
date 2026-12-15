import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { CONFIG, Config } from './common/config/env';
import { ApiError, HttpExceptionFilter } from './common/errors';

export function configure(app: INestApplication) {
  const config = app.get<Config>(CONFIG);
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api/v1');
  app.use(helmet({
    frameguard: { action: 'deny' }, referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  }));
  app.use(cookieParser());
  app.enableCors({ origin: config.origins, credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Requested-With'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'], maxAge: 600 });
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: errors => new ApiError('VALIDATION_ERROR', 'Request validation failed', 400,
      errors.flatMap(e => Object.values(e.constraints ?? {}).map(message => ({ field: e.property, message })))),
  }));
}
