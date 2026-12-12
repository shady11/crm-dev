import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { json, urlencoded } from 'express';
import { corsOptions } from '@/config/env.config';

/**
 * Everything main.ts does to the app between creating it and listening.
 * Kept in one place so the e2e tests boot exactly the same HTTP pipeline
 * (prefix, validation, body limits) as production instead of a copy that
 * can drift.
 */
export function configureApp(app: NestExpressApplication): void {
  // Behind a reverse proxy, the client IP arrives in X-Forwarded-For. Without
  // this every request looks like it came from the proxy, and the login rate
  // limit would throttle the whole company as if it were one attacker.
  app.set('trust proxy', 1);

  app.use(helmet());

  // Document uploads have their own 20 MB limit inside multer; JSON bodies in
  // this API are small, so anything larger is either a mistake or an attempt to
  // exhaust memory.
  app.use(json({ limit: '1mb' }));
  app.use(urlencoded({ extended: true, limit: '1mb' }));

  app.setGlobalPrefix('api');

  app.enableCors(corsOptions());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
}
