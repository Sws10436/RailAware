import { Router } from 'express';
import { env } from '../config/env';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { journeyService } from '../services/journey/journeyService';
import { monitoringService } from '../services/monitoring/monitoringService';
import { badRequest } from '../utils/errors';
import { SimulateTrainSchema } from '../validators/schemas';

export const monitoringRouter = Router();

monitoringRouter.use(requireAuth);

monitoringRouter.post('/start/:journeyId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const agg = await monitoringService.startMonitoring(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({ success: true, data: agg });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.post('/stop/:journeyId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const agg = await monitoringService.stopMonitoring(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({ success: true, data: agg });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get('/:journeyId/status', async (req: AuthenticatedRequest, res, next) => {
  try {
    const agg = await journeyService.getUserJourney(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({
      success: true,
      data: {
        journey: agg.journey,
        legs: agg.legs,
        connections: agg.connections,
      },
    });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.post('/:journeyId/refresh', async (req: AuthenticatedRequest, res, next) => {
  try {
    const agg = await monitoringService.runMonitoringCycleForJourney(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({ success: true, data: agg });
  } catch (err) {
    next(err);
  }
});

/**
 * Development-only simulation endpoint to test delay, platform change,
 * cancellation, or stale telemetry flows end-to-end without paid rail APIs.
 */
monitoringRouter.post('/:journeyId/simulate', async (req: AuthenticatedRequest, res, next) => {
  try {
    if (env.isProduction && !env.isProtectedDemo) {
      throw badRequest('Simulation is disabled in production', 'SIMULATION_DISABLED');
    }
    const body = SimulateTrainSchema.parse(req.body);
    const agg = await monitoringService.simulateTrainCondition(
      req.user!.userId,
      String(req.params.journeyId),
      {
        trainNumber: body.trainNumber,
        boardingDate: body.boardingDate,
        override: body.clear
          ? null
          : {
              delayMinutes: body.delayMinutes,
              status: body.status,
              platform: body.platform,
              isStale: body.isStale,
            },
      },
    );
    res.json({ success: true, data: agg });
  } catch (err) {
    next(err);
  }
});
