import { NestFactory } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';

try {
  process.loadEnvFile?.();
} catch {
  // .env is optional when environment variables are provided by the host
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const httpAdapter = app.getHttpAdapter();
  const expressApp = httpAdapter.getInstance() as {
    disable?: (setting: string) => void;
    set?: (setting: string, value: unknown) => void;
  };

  expressApp.disable?.('x-powered-by');
  if (process.env.TRUST_PROXY === 'true') {
    expressApp.set?.('trust proxy', 1);
  }

  const isProd = process.env.NODE_ENV === 'production';
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    if (isProd) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  });

  const rawCorsOrigin = (
    process.env.CORS_ORIGIN ??
    process.env.FRONTEND_URL ??
    ''
  ).trim();
  const allowedOrigins = rawCorsOrigin
    ? rawCorsOrigin
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : ['http://localhost:3000'];

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  });

  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
}
await bootstrap();
