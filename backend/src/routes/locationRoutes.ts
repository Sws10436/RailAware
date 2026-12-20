import { Router } from 'express';
import { env } from '../config/env';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { locationService } from '../services/location/locationService';
import { LocationUpdateSchema } from '../validators/schemas';

export const locationRouter = Router();

locationRouter.use(requireAuth);

locationRouter.post('/update', async (req: AuthenticatedRequest, res, next) => {
  try {
    if (env.isProtectedDemo) {
      res.status(403).json({
        success: false,
        code: 'DEMO_LOCATION_DISABLED',
        message: 'Passenger location collection is disabled in demo mode.',
      });
      return;
    }

    const body = LocationUpdateSchema.parse(req.body);
    const saved = await locationService.updatePassengerLocation(req.user!.userId, body);
    res.json({ success: true, data: saved });
  } catch (err) {
    next(err);
  }
});

locationRouter.get('/:journeyId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const loc = await locationService.getPassengerLocation(
      req.user!.userId,
      String(req.params.journeyId),
    );
    res.json({ success: true, data: loc });
  } catch (err) {
    next(err);
  }
});
