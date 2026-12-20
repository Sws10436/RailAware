
import axios from 'axios';
import { z } from 'zod';
import { env } from '../config/env';
import { Router } from 'express';
import { mlProvider } from '../integrations/ml-provider/mlProvider';
import {
  ConnectionRiskInputSchema,
  ETAPredictionInputSchema,
} from '../integrations/ml-provider/mlContracts';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { journeyRepository } from '../repositories/journeyRepository';
import { journeyService } from '../services/journey/journeyService';
import { forbidden, notFound } from '../utils/errors';

export const predictionRouter = Router();

predictionRouter.use(requireAuth);

predictionRouter.get('/:journeyId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const agg = await journeyService.getUserJourney(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({ success: true, data: agg.predictions });
  } catch (err) {
    next(err);
  }
});

predictionRouter.get('/connection/:connectionId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conn = await journeyRepository.getConnectionById(
      String(req.params.connectionId),
    );

    if (!conn) {
      throw notFound('Connection not found', 'CONNECTION_NOT_FOUND');
    }

    const agg = await journeyService.getUserJourney(
      req.user!.userId,
      conn.journeyId,
    );

    if (agg.journey.userId !== req.user!.userId) {
      throw forbidden('Access denied');
    }

    const preds = agg.predictions.filter(
      (p) => p.connectionId === conn.connectionId,
    );

    res.json({
      success: true,
      data: { connection: conn, predictions: preds },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * ETA prediction endpoint.
 */
predictionRouter.post('/ml-contract/eta', async (req, res, next) => {
  try {
    const input = ETAPredictionInputSchema.omit({
      arrivalObservation: true,
    }).strict().parse(req.body);
    const output = await mlProvider.predictArrivalTime(input);

    res.json({ success: true, data: output });
  } catch (err) {
    next(err);
  }
});

/**
 * Real-time connection risk endpoint.
 */
predictionRouter.post('/ml-contract/connection-risk', async (req, res, next) => {
  try {
    const input = ConnectionRiskInputSchema.parse(req.body);
    const output = await mlProvider.predictConnectionRisk(input);

    res.json({ success: true, data: output });
  } catch (err) {
    next(err);
  }
});

/**
 * Historical pre-booking prediction schema.
 */
const PrebookingRiskSchema = z.object({
  first_train_number: z.string().trim().min(1),
  second_train_number: z.string().trim().min(1),
  station_code: z.string().trim().min(1),
  railway_zone: z.string().trim().min(1).optional(),
  scheduled_arrival: z.string().datetime({ offset: true }),
  scheduled_departure: z.string().datetime({ offset: true }),
});

/**
 * Actual trained LightGBM historical risk endpoint.
 */
predictionRouter.post('/prebooking-risk', async (req, res, next) => {
  try {
    const input = PrebookingRiskSchema.parse(req.body);

    if (!env.mlServiceUrl) {
      res.status(503).json({
        success: false,
        message: 'Historical ML service is not configured.',
      });
      return;
    }

    const response = await axios.post(
      `${env.mlServiceUrl.replace(/\/+$/, '')}/predict/prebooking-risk`,
      input,
      {
        timeout: process.env.DEMO_CLOUD_MODE === 'true' ? 120000 : 30000,
        headers: env.mlServiceApiKey
          ? { 'x-api-key': env.mlServiceApiKey }
          : undefined,
      },
    );

    res.json({
      success: true,
      data: response.data,
    });
  } catch (err) {
    if (axios.isAxiosError(err)) {
      const status = err.response?.status === 422 ? 422 : 503;

      res.status(status).json({
        success: false,
        message:
          status === 422
            ? 'Unsupported or invalid connection details.'
            : 'Historical ML service is temporarily unavailable.',
      });
      return;
    }

    next(err);
  }
});
