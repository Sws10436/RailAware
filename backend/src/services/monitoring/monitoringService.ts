import { env } from '../../config/env';
import { localEventBus } from '../../events/eventBus';
import { handler as alertDispatcherHandler } from '../../lambdas/alertDispatcherHandler';
import { handler as connectionAssessorHandler } from '../../lambdas/connectionAssessorHandler';
import { handler as trainMonitorHandler } from '../../lambdas/trainMonitorHandler';
import { setDevTrainSimulation, TrainSimulationOverride } from '../../integrations/train-provider/trainProvider';
import { journeyRepository } from '../../repositories/journeyRepository';
import { JourneyAggregate } from '../../types/domain';
import { logger } from '../../utils/logger';
import { badRequest } from '../../utils/errors';
import { journeyService } from '../journey/journeyService';

let schedulerHandle: NodeJS.Timeout | null = null;
let scheduledTickRunning = false;
let busInitialized = false;

export function initializeEventDrivenPipeline(): void {
  if (busInitialized) return;
  busInitialized = true;

  localEventBus.register('ConnectionAssessmentRequested', async (event) => {
    if (event.detailType === 'ConnectionAssessmentRequested') {
      await connectionAssessorHandler({ detail: event.detail });
    }
  });

  localEventBus.register('JourneyAlertTriggered', async (event) => {
    if (event.detailType === 'JourneyAlertTriggered') {
      await alertDispatcherHandler({ detail: event.detail });
    }
  });

  logger.info('Initialized local EventBridge -> Lambda -> SNS pipeline');
}

export function startScheduledMonitoringLoop(): void {
  if (schedulerHandle || env.isTest) return;

  schedulerHandle = setInterval(async () => {
    // Prevent slow ML requests from creating overlapping scheduled ticks.
    if (scheduledTickRunning) {
      return;
    }

    scheduledTickRunning = true;

    try {
      await trainMonitorHandler({ detailType: 'fogmode.monitoring.tick' });
    } catch (err) {
      logger.error('Scheduled monitoring tick failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      scheduledTickRunning = false;
    }
  }, env.monitoringIntervalMs);

  schedulerHandle.unref();
}

export const monitoringService = {
  async startMonitoring(userId: string, journeyId: string): Promise<JourneyAggregate> {
    await journeyService.getUserJourney(userId, journeyId);
    await journeyRepository.updateJourney(userId, journeyId, {
      journeyStatus: 'ACTIVE',
      monitoringEnabled: true,
    });
    await trainMonitorHandler({ detail: { journeyId } });
    return journeyService.getUserJourney(userId, journeyId);
  },

  async stopMonitoring(userId: string, journeyId: string): Promise<JourneyAggregate> {
    await journeyService.getUserJourney(userId, journeyId);
    await journeyRepository.updateJourney(userId, journeyId, {
      monitoringEnabled: false,
    });
    return journeyService.getUserJourney(userId, journeyId);
  },

  async runMonitoringCycleForJourney(userId: string, journeyId: string): Promise<JourneyAggregate> {
    await journeyService.getUserJourney(userId, journeyId);
    await trainMonitorHandler({ detail: { journeyId } });
    return journeyService.getUserJourney(userId, journeyId);
  },

  async simulateTrainCondition(
    userId: string,
    journeyId: string,
    params: {
      trainNumber: string;
      boardingDate: string;
      override: TrainSimulationOverride | null;
    },
  ): Promise<JourneyAggregate> {
    const aggregate = await journeyService.getUserJourney(
      userId,
      journeyId,
    );

    const trainNumber = params.trainNumber.trim();

    const matchingLeg = aggregate.legs.some(
      (leg) =>
        leg.trainNumber.trim() === trainNumber &&
        leg.boardingDate === params.boardingDate,
    );

    if (!matchingLeg) {
      throw badRequest(
        'The simulated train and boarding date must belong to this journey.',
        'INVALID_SIMULATION_TARGET',
      );
    }

    setDevTrainSimulation(
      trainNumber,
      params.boardingDate,
      params.override,
      journeyId,
    );
    await trainMonitorHandler({ detail: { journeyId } });
    return journeyService.getUserJourney(userId, journeyId);
  },
};
