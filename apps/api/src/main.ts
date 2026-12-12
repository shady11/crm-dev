import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '@/app.module';
import { configureApp } from '@/app.setup';

async function bootstrap() {
  // Required environment is validated inside AppModule (ConfigModule's
  // `validate` hook), so a missing variable fails here, before any provider
  // connects to anything.
  // Typed as the Express application so `set('trust proxy')` is available.
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  configureApp(app);

  // Off unless explicitly switched on. Useful to us while building the pilot;
  // not something to expose on the client's server by default.
  if (process.env.ENABLE_API_DOCS === 'true') {
    const config = new DocumentBuilder()
      .setTitle('CRM API')
      .setDescription('Real estate developer CRM')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    SwaggerModule.setup(
      'api/docs',
      app,
      SwaggerModule.createDocument(app, config),
    );
    Logger.log('API docs enabled at /api/docs', 'Bootstrap');
  }

  // Lets in-flight requests finish and Prisma disconnect cleanly when the
  // container is asked to stop, instead of the process being killed mid-write.
  app.enableShutdownHooks();

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  Logger.log(`API listening on port ${port}`, 'Bootstrap');
}

bootstrap().catch((error) => {
  // Without this, a startup failure surfaces as an unhandled promise rejection
  // with no context — which is exactly the wrong thing to be debugging over SSH
  // on someone else's server.
  Logger.error(
    error instanceof Error ? error.message : String(error),
    error instanceof Error ? error.stack : undefined,
    'Bootstrap',
  );
  process.exit(1);
});
