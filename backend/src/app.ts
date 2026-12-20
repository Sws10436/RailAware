import { createDemoAccessRouter } from './middleware/demoAccess';
import cors from 'cors';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env';
import { checkSupabaseHealth } from './integrations/supabase/supabaseClient';
import { errorHandler } from './middleware/errorHandler';
import { alternativeRouter } from './routes/alternativeRoutes';
import { authRouter } from './routes/authRoutes';
import { journeyRouter } from './routes/journeyRoutes';
import { locationRouter } from './routes/locationRoutes';
import { monitoringRouter } from './routes/monitoringRoutes';
import { notificationRouter } from './routes/notificationRoutes';
import { predictionRouter } from './routes/predictionRoutes';
import { trainRouter } from './routes/trainRoutes';
import { userRouter } from './routes/userRoutes';
import { initializeEventDrivenPipeline } from './services/monitoring/monitoringService';

export function createApp() {
  initializeEventDrivenPipeline();

  const app = express();

  app.use(helmet());

  if (env.isProtectedDemo) {
    app.use((_req, res, next) => {
      res.setHeader(
        'Permissions-Policy',
        'geolocation=(), camera=(), microphone=()',
      );
      res.setHeader('Referrer-Policy', 'same-origin');
      next();
    });
  }
  app.use(createDemoAccessRouter());
  // Protected demo uses a single origin for frontend and API.
  // Cross-origin access remains available only outside demo mode.
  if (!env.isProtectedDemo) {
    app.use(
      cors({
        origin: env.frontendUrl,
        credentials: true,
      }),
    );
  }
  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.isTest ? 5000 : 500,
    standardHeaders: true,
    legacyHeaders: false,
    // Cloud health probes must not consume the application API quota.
    skip: (req) =>
      process.env.DEMO_CLOUD_MODE === 'true' &&
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.path === '/health',
  });

  app.use('/api', apiLimiter);

  app.get('/api/health', async (_req, res) => {
    const supabase = await checkSupabaseHealth();
    res.json({
      success: true,
      data: {
        service: 'fog-mode-backend',
        status: 'OK',
        environment: env.nodeEnv,
        providers: {
          dynamoDb: env.dynamoDbMode,
          supabase,
          eventBus: env.eventBusMode,
          sns: env.snsMode,
          trainData: env.trainProviderMode,
          mlPrediction: env.mlProviderMode,
          otp: env.otpProviderMode,
          googleMapsConfigured: Boolean(env.googleMapsApiKey),
        },
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', userRouter);
  app.use('/api/journeys', journeyRouter);
  app.use('/api', trainRouter);
  app.use('/api/monitoring', monitoringRouter);
  app.use('/api/predictions', predictionRouter);
  app.use('/api/alternatives', alternativeRouter);
  app.use('/api/notifications', notificationRouter);
  app.use('/api/location', locationRouter);

  // Unknown API requests must never receive the React HTML page.
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      code: 'API_NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  if (env.isProtectedDemo) {
    const frontendDist = path.resolve(
      __dirname,
      '../../frontend/dist',
    );

    const frontendIndex = path.join(
      frontendDist,
      'index.html',
    );

    if (!fs.existsSync(frontendIndex)) {
      throw new Error(
        'Protected demo frontend build is missing.',
      );
    }

    app.use(
      express.static(frontendDist, {
        index: false,
        dotfiles: 'deny',
        redirect: false,
        maxAge: 0,
      }),
    );

    // React Router support for direct page visits.
    app.get('*', (req, res) => {
      if (
        path.extname(req.path) ||
        !req.accepts('html')
      ) {
        res.status(404).json({
          success: false,
          code: 'RESOURCE_NOT_FOUND',
          message: 'Resource not found.',
        });
        return;
      }

      res.sendFile(frontendIndex);
    });
  }

  app.use(errorHandler);
  return app;
}
