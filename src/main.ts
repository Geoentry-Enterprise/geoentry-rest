import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { SwaggerConfig } from './config/SwaggerConfig';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Detrás del proxy de Railway: necesario para limitar peticiones por IP real
  app.set('trust proxy', 1);

  app.setGlobalPrefix('api');

  // Cabeceras de seguridad. El CSP se desactiva porque esta API solo sirve JSON
  // y el CSP por defecto rompe la interfaz de Swagger.
  app.use(helmet({ contentSecurityPolicy: false }));

  // CORS: solo los orígenes de ALLOWED_ORIGINS (separados por comas).
  // Las apps móviles no envían Origin, así que no les afecta.
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const isProd = process.env.NODE_ENV === 'production';
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : isProd ? false : true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type, Authorization',
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  SwaggerConfig.setup(app);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  const baseUrl = process.env.PUBLIC_URL ?? `http://localhost:${port}`;
  logger.log(`API en ${baseUrl}/api  |  Swagger: ${baseUrl}/swagger-ui`);
  logger.log(
    `Autenticación ${process.env.AUTH_ENFORCED === 'true' ? 'ACTIVA' : 'en MODO SOMBRA (no bloquea)'}`,
  );
  if (isProd && allowedOrigins.length === 0) {
    logger.warn(
      'ALLOWED_ORIGINS vacío en producción: se bloquean todos los orígenes de navegador.',
    );
  }
}

bootstrap().catch((error) => {
  console.error('❌ Error starting the application:', error);
  process.exit(1);
});
