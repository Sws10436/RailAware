import { v4 as uuidv4 } from 'uuid';
import { publishFogModeEvent } from '../events/eventBus';
import { trainProvider } from '../integrations/train-provider/trainProvider';
import { journeyRepository } from '../repositories/journeyRepository';
import { JourneyAggregate } from '../types/domain';
import { logger } from '../utils/logger';
import { ArrivalObservationSchema } from '../integrations/ml-provider/mlContracts';

export interface TrainMonitorEvent {
  detailType?: string;
  detail?: {
    journeyId?: string;
  };
}

/**
 * AWS Lambda Handler: TrainMonitorLambda
 * Triggered by Amazon EventBridge schedule (rate 2 minutes) or on-demand start event.
 */
export async function handler(event: TrainMonitorEvent = {}): Promise<{ processedJourneys: number }> {
  const correlationId = uuidv4();
  const targetJourneyId = event.detail?.journeyId;

  const activeJourneys = targetJourneyId
    ? ([await journeyRepository.getJourneyById(targetJourneyId)].filter(Boolean) as NonNullable<
        Awaited<ReturnType<typeof journeyRepository.getJourneyById>>
      >[])
    : await journeyRepository.listJourneysByStatus('ACTIVE');

  let processedJourneys = 0;

  for (const journey of activeJourneys) {
    if (!journey.monitoringEnabled) continue;
    const agg: JourneyAggregate | null = await journeyRepository.getJourneyAggregate(journey.journeyId);
    if (!agg || agg.legs.length === 0) continue;

    for (const leg of agg.legs) {
      const snapshot = await trainProvider.getTrainRunningStatus({
        journeyId: journey.journeyId,
        trainNumber: leg.trainNumber,
        boardingDate: leg.boardingDate,
        scheduledDeparture: leg.scheduledDeparture,
        scheduledArrival: leg.scheduledArrival,
        defaultPlatform: leg.platform,
      });

      const previousPlatform = leg.platform;
      const platformChanged = Boolean(
        previousPlatform && snapshot.platform && previousPlatform !== snapshot.platform,
      );

      const previousDelay = leg.delayMinutes;
      const delayIncreased = snapshot.delayMinutes >= previousDelay + 15 && snapshot.delayMinutes > 10;

      const observationResult =
        ArrivalObservationSchema.safeParse(
          snapshot.arrivalObservation,
        );

      const observation = observationResult.success
        ? observationResult.data
        : undefined;

      const observationAgeMinutes = observation
        ? (Date.now() - Date.parse(observation.observedAt)) / 60000
        : Number.POSITIVE_INFINITY;

      const acceptedObservation =
        observation &&
        snapshot.isLiveVerified &&
        !snapshot.isStale &&
        observation.source === 'VERIFIED_RAILWAY_FEED' &&
        observation.features.train_number === leg.trainNumber &&
        observation.features.station_code === leg.destinationStationCode &&
        observation.boardingDate === leg.boardingDate &&
        Date.parse(observation.scheduledArrival) ===
          Date.parse(leg.scheduledArrival) &&
        observationAgeMinutes >= 0 &&
        observationAgeMinutes <= 10
          ? observation
          : undefined;

      await journeyRepository.saveLeg({
        ...leg,
        previousPlatform: platformChanged ? previousPlatform : leg.previousPlatform,
        platform: snapshot.platform ?? leg.platform,
        estimatedDeparture: snapshot.estimatedDeparture,
        estimatedArrival: snapshot.estimatedArrival,
        predictedArrival: snapshot.estimatedArrival ?? leg.predictedArrival,
        trainStatus: snapshot.status,
        delayMinutes: snapshot.delayMinutes,
        dataSource: snapshot.dataSource,
        isLiveVerified: snapshot.isLiveVerified,
        isStale: snapshot.isStale,
        lastUpdatedAt: snapshot.lastUpdatedAt,
        arrivalObservation: acceptedObservation,
      });

      if (platformChanged) {
        await publishFogModeEvent({
          source: 'fogmode.assessor',
          detailType: 'JourneyAlertTriggered',
          detail: {
            correlationId,
            alert: {
              userId: journey.userId,
              journeyId: journey.journeyId,
              notificationType: 'PLATFORM_CHANGE_DETECTED',
              title: `Platform Changed for Train ${leg.trainNumber}`,
              message: `Train ${leg.trainNumber} (${leg.trainName}) platform updated from ${previousPlatform} to ${snapshot.platform} at ${leg.boardingStationCode}.`,
              relatedTrain: `${leg.trainNumber} ${leg.trainName}`,
              riskLevel: journey.overallRisk,
              recommendedAction: `Head to Platform ${snapshot.platform} and verify station display boards.`,
              dedupKey: `platform-${leg.legId}-${snapshot.platform}`,
            },
          },
        });
      }

      if (snapshot.status === 'CANCELLED') {
        await publishFogModeEvent({
          source: 'fogmode.assessor',
          detailType: 'JourneyAlertTriggered',
          detail: {
            correlationId,
            alert: {
              userId: journey.userId,
              journeyId: journey.journeyId,
              notificationType: 'TRAIN_CANCELLED',
              title: `Train ${leg.trainNumber} Cancelled`,
              message: `Train ${leg.trainNumber} (${leg.boardingStationCode} → ${leg.destinationStationCode}) is reported as CANCELLED.`,
              relatedTrain: `${leg.trainNumber} ${leg.trainName}`,
              riskLevel: 'CRITICAL',
              recommendedAction: 'Check alternative rail or road routes immediately.',
              dedupKey: `cancelled-${leg.legId}`,
            },
          },
        });
      } else if (delayIncreased) {
        await publishFogModeEvent({
          source: 'fogmode.assessor',
          detailType: 'JourneyAlertTriggered',
          detail: {
            correlationId,
            alert: {
              userId: journey.userId,
              journeyId: journey.journeyId,
              notificationType: 'TRAIN_DELAY_DETECTED',
              title: `Delay Detected: Train ${leg.trainNumber} (+${snapshot.delayMinutes}m)`,
              message: `Train ${leg.trainNumber} is currently running ${snapshot.delayMinutes} minutes late.`,
              relatedTrain: `${leg.trainNumber} ${leg.trainName}`,
              riskLevel: snapshot.delayMinutes >= 40 ? 'HIGH' : 'MODERATE',
              recommendedAction: 'Monitor your downstream connection buffer on the live timeline.',
              dedupKey: `delay-${leg.legId}-${Math.floor(snapshot.delayMinutes / 15)}`,
            },
          },
        });
      }
    }

    await publishFogModeEvent({
      source: 'fogmode.monitoring',
      detailType: 'ConnectionAssessmentRequested',
      detail: {
        journeyId: journey.journeyId,
        userId: journey.userId,
        triggeredAt: new Date().toISOString(),
        correlationId,
      },
    });

    processedJourneys++;
  }

  logger.info('TrainMonitorLambda completed cycle', { processedJourneys, correlationId });
  return { processedJourneys };
}
