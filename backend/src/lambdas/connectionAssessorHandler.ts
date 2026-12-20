import { v4 as uuidv4 } from 'uuid';
import {
  ConnectionAssessmentRequestedDetail,
  publishFogModeEvent,
} from '../events/eventBus';
import { RISK_SEVERITY_ORDER } from '../integrations/ml-provider/mlContracts';
import { mlProvider } from '../integrations/ml-provider/mlProvider';
import { trainProvider } from '../integrations/train-provider/trainProvider';
import { journeyRepository } from '../repositories/journeyRepository';
import { alternativeService } from '../services/alternatives/alternativeService';
import { Connection, PredictionRecord, RiskLevel } from '../types/domain';
import { haversineDistanceKm } from '../utils/geo';
import { logger } from '../utils/logger';

/**
 * AWS Lambda Handler: ConnectionAssessorLambda
 * Triggered by EventBridge `ConnectionAssessmentRequested`.
 * Calls the ML integration contract (mock or external), computes connection risks,
 * stores Predictions & Alternatives in DynamoDB, and emits alert events when thresholds cross.
 */
export async function handler(event: { detail: ConnectionAssessmentRequestedDetail }): Promise<void> {
  const { journeyId, userId, correlationId } = event.detail;
  const agg = await journeyRepository.getJourneyAggregate(journeyId);
  if (!agg || agg.legs.length === 0) return;

  if (agg.legs.length === 1) {
    const leg = agg.legs[0];
    const singleRisk: RiskLevel =
      leg.trainStatus === 'CANCELLED'
        ? 'CRITICAL'
        : leg.isStale || leg.trainStatus === 'UNKNOWN'
          ? 'UNKNOWN'
          : leg.delayMinutes >= 30
            ? 'MODERATE'
            : 'LOW';

    await journeyRepository.saveLeg({
      ...leg,
      predictedArrival: leg.estimatedArrival ?? leg.scheduledArrival,
    });
    await journeyRepository.updateJourney(userId, journeyId, {
      overallRisk: singleRisk,
      lastMonitoredAt: new Date().toISOString(),
    });
    return;
  }

  let highestRisk: RiskLevel = 'LOW';
  let hasUnknown = false;

  // Only intermediate connections (leg[i] -> leg[i+1]) are evaluated for missed connection risk.
  // The final destination leg has no downstream connection to miss.
  for (const conn of agg.connections) {
    const prevLeg = agg.legs.find((l) => l.legId === conn.previousLegId);
    const nextLeg = agg.legs.find((l) => l.legId === conn.nextLegId);
    if (!prevLeg || !nextLeg) continue;

    const destStation = await trainProvider.getStation(prevLeg.destinationStationCode);
    const remainingDistanceKm =
      agg.passengerLocation && destStation
        ? haversineDistanceKm(
            agg.passengerLocation.latitude,
            agg.passengerLocation.longitude,
            destStation.latitude,
            destStation.longitude,
          )
        : 120;

    const etaOutput = await mlProvider.predictArrivalTime({
      journeyId,
      legId: prevLeg.legId,
      trainNumber: prevLeg.trainNumber,

      targetStationCode: prevLeg.destinationStationCode,
      boardingDate: prevLeg.boardingDate,

      arrivalObservation:
        prevLeg.isLiveVerified &&
        !prevLeg.isStale &&
        prevLeg.arrivalObservation?.source ===
          'VERIFIED_RAILWAY_FEED'
          ? prevLeg.arrivalObservation
          : undefined,
      passengerLocation: agg.passengerLocation
        ? {
            latitude: agg.passengerLocation.latitude,
            longitude: agg.passengerLocation.longitude,
            updatedAt: agg.passengerLocation.updatedAt,
          }
        : undefined,
      trainLocation: {
        stationCode: prevLeg.boardingStationCode,
        stationName: prevLeg.boardingStationName,
        lastUpdatedAt: prevLeg.lastUpdatedAt,
      },
      remainingDistanceKm,
      scheduledArrival: prevLeg.scheduledArrival,
      reportedDelayMinutes: prevLeg.delayMinutes,
      trainStatus: prevLeg.trainStatus,
      isDataStale: prevLeg.isStale,
    });

    const platformTransferMinutes = conn.requiresStationChange
      ? conn.minimumRequiredTransferMinutes
      : conn.requiresPlatformChange
        ? 10
        : 5;

    const riskOutput = await mlProvider.predictConnectionRisk({
      journeyId,
      connectionId: conn.connectionId,
      predictedArrival: etaOutput.predictedArrival,
      nextTrainDeparture:
        !nextLeg.isStale &&
        nextLeg.trainStatus !== 'UNKNOWN' &&
        nextLeg.trainStatus !== 'STALE' &&
        nextLeg.estimatedDeparture &&
        Number.isFinite(Date.parse(nextLeg.estimatedDeparture))
          ? nextLeg.estimatedDeparture
          : nextLeg.scheduledDeparture,
      estimatedPlatformTransferMinutes: platformTransferMinutes,
      minimumRequiredTransferMinutes: conn.minimumRequiredTransferMinutes,
      predictionConfidence: etaOutput.predictionConfidence,
      isDataStale: prevLeg.isStale || nextLeg.isStale,
      incomingTrainStatus: prevLeg.trainStatus,
      outgoingTrainStatus: nextLeg.trainStatus,
    });

    const nowIso = new Date().toISOString();
    const predictionRecord: PredictionRecord = {
      etaModelVersion: etaOutput.modelVersion,
      etaPredictionSource: etaOutput.predictionSource,
      etaPredictionMethod:
        etaOutput.predictionMethod ?? 'unknown',
      etaIsTrainedModelPrediction:
        etaOutput.isTrainedModelPrediction === true,
      etaIsMockPrediction: etaOutput.isMockPrediction,
      etaConfidenceIsCalibrated:
        etaOutput.confidenceIsCalibrated ?? false,
      etaWarning: etaOutput.warning ?? undefined,

      arrivalP10: etaOutput.arrivalP10,
      arrivalP50: etaOutput.arrivalP50,
      arrivalP90: etaOutput.arrivalP90,

      p10DelayMinutes: etaOutput.p10_delay_min,
      p50DelayMinutes: etaOutput.p50_delay_min,
      p90DelayMinutes: etaOutput.p90_delay_min,

      riskPredictionMethod:
        riskOutput.modelVersion === 'connection-rules-v2'
          ? 'rule_based_connection_assessment'
          : riskOutput.isMockPrediction
            ? 'mock_estimate'
            : 'unknown',

      riskProbabilityIsCalibrated: false,

      isLiveDataVerified:
        prevLeg.isLiveVerified &&
        nextLeg.isLiveVerified &&
        !prevLeg.isStale &&
        !nextLeg.isStale,
      predictionId: uuidv4(),
      journeyId,
      connectionId: conn.connectionId,
      predictedArrival: etaOutput.predictedArrival,
      estimatedRemainingMinutes: etaOutput.estimatedRemainingMinutes,
      missProbability: riskOutput.missProbability,
      riskLevel: riskOutput.riskLevel,
      estimatedAvailableConnectionMinutes: riskOutput.estimatedAvailableConnectionMinutes,
      predictedDelayImpactMinutes: riskOutput.predictedDelayImpactMinutes,
      predictionConfidence: etaOutput.predictionConfidence,
      explanation: riskOutput.explanation,
      modelVersion: riskOutput.modelVersion,
      predictionSource: riskOutput.predictionSource,
      isMockPrediction: riskOutput.isMockPrediction,
      createdAt: nowIso,
      TTL: Math.floor(Date.now() / 1000) + 90 * 86400,
    };

    await journeyRepository.savePrediction(predictionRecord);

    await journeyRepository.saveLeg({
      ...prevLeg,
      predictedArrival: etaOutput.predictedArrival,
    });

    const previousRisk = conn.riskLevel;
    const updatedConn: Connection = {
      ...conn,
      estimatedAvailableMinutes: riskOutput.estimatedAvailableConnectionMinutes,
      riskLevel: riskOutput.riskLevel,
      predictedMissProbability: riskOutput.missProbability,
      riskReason: riskOutput.explanation,
      predictionSource: riskOutput.predictionSource,
      isMockPrediction: riskOutput.isMockPrediction,
      dataFreshnessStatus:
        prevLeg.isStale ||
        nextLeg.isStale ||
        prevLeg.trainStatus === 'STALE' ||
        nextLeg.trainStatus === 'STALE'
          ? 'STALE'
          : prevLeg.trainStatus === 'UNKNOWN' ||
              nextLeg.trainStatus === 'UNKNOWN'
            ? 'INSUFFICIENT'
            : 'FRESH',
      lastAssessedAt: nowIso,
    };
    await journeyRepository.saveConnection(updatedConn);

    if (riskOutput.riskLevel === 'UNKNOWN') {
      hasUnknown = true;
    } else if (RISK_SEVERITY_ORDER[riskOutput.riskLevel] > RISK_SEVERITY_ORDER[highestRisk]) {
      highestRisk = riskOutput.riskLevel;
    }

    let topAlternativeSummary: string | undefined;
    if (riskOutput.riskLevel === 'HIGH' || riskOutput.riskLevel === 'CRITICAL') {
      const alts = await alternativeService.generateAndRankAlternatives({
        journeyId,
        connection: updatedConn,
        previousLeg: { ...prevLeg, predictedArrival: etaOutput.predictedArrival },
        nextLeg,
        riskLevel: riskOutput.riskLevel,
        passengerLocation: agg.passengerLocation,
      });
      if (alts.length > 0) {
        const candidate = alts[0];

        topAlternativeSummary =
          `Review possible recovery option: ${candidate.title} ` +
          `(${candidate.feasibilityStatus}). ` +
          'Verify actual train status, transport availability, ' +
          'boarding eligibility and tickets before travelling.';
      }
    }

    const escalated =
      previousRisk !== 'UNKNOWN' &&
      riskOutput.riskLevel !== 'UNKNOWN' &&
      RISK_SEVERITY_ORDER[riskOutput.riskLevel] > RISK_SEVERITY_ORDER[previousRisk];

    if (riskOutput.riskLevel === 'CRITICAL') {
      await publishFogModeEvent({
        source: 'fogmode.assessor',
        detailType: 'JourneyAlertTriggered',
        detail: {
          correlationId,
          alert: {
            userId,
            journeyId,
            connectionId: conn.connectionId,
            notificationType: 'CRITICAL_RISK_ALERT',
            title: `CRITICAL Connection Risk at ${conn.arrivalStationName}`,
            message: `${riskOutput.explanation} You are at serious risk of missing Train ${nextLeg.trainNumber}.`,
            relatedTrain: `${prevLeg.trainNumber} Ã¢â€ â€™ ${nextLeg.trainNumber}`,
            relatedConnection: `${conn.arrivalStationCode} Ã¢â€ â€™ ${conn.departureStationCode}`,
            riskLevel: 'CRITICAL',
            recommendedAction:
              topAlternativeSummary ||
              'Review alternative travel recommendations immediately.',
            alternativeSummary: topAlternativeSummary,
            dedupKey: `critical-${conn.connectionId}`,
          },
        },
      });
    } else if (riskOutput.riskLevel === 'HIGH') {
      await publishFogModeEvent({
        source: 'fogmode.assessor',
        detailType: 'JourneyAlertTriggered',
        detail: {
          correlationId,
          alert: {
            userId,
            journeyId,
            connectionId: conn.connectionId,
            notificationType: 'HIGH_RISK_ALERT',
            title: `HIGH Connection Risk at ${conn.arrivalStationName}`,
            message: `${riskOutput.explanation} Prepare an alternative option for Train ${nextLeg.trainNumber}.`,
            relatedTrain: `${prevLeg.trainNumber} Ã¢â€ â€™ ${nextLeg.trainNumber}`,
            relatedConnection: `${conn.arrivalStationCode} Ã¢â€ â€™ ${conn.departureStationCode}`,
            riskLevel: 'HIGH',
            recommendedAction:
              topAlternativeSummary || 'Inspect prepared recovery routes on your journey screen.',
            alternativeSummary: topAlternativeSummary,
            dedupKey: `high-${conn.connectionId}`,
          },
        },
      });
    } else if (escalated) {
      await publishFogModeEvent({
        source: 'fogmode.assessor',
        detailType: 'JourneyAlertTriggered',
        detail: {
          correlationId,
          alert: {
            userId,
            journeyId,
            connectionId: conn.connectionId,
            notificationType: 'RISK_INCREASED',
            title: `Connection Risk Increased (${riskOutput.riskLevel})`,
            message: riskOutput.explanation,
            relatedTrain: `${prevLeg.trainNumber} Ã¢â€ â€™ ${nextLeg.trainNumber}`,
            relatedConnection: `${conn.arrivalStationCode} Ã¢â€ â€™ ${conn.departureStationCode}`,
            riskLevel: riskOutput.riskLevel,
            recommendedAction: 'Keep monitoring train updates.',
            dedupKey: `risk-${conn.connectionId}-${riskOutput.riskLevel}`,
          },
        },
      });
    }
  }

  const finalOverallRisk: RiskLevel =
    highestRisk === 'HIGH' || highestRisk === 'CRITICAL'
      ? highestRisk
      : hasUnknown
        ? 'UNKNOWN'
        : highestRisk;

  await journeyRepository.updateJourney(userId, journeyId, {
    overallRisk: finalOverallRisk,
    lastMonitoredAt: new Date().toISOString(),
  });

  logger.info('ConnectionAssessorLambda assessed journey', {
    journeyId,
    overallRisk: finalOverallRisk,
    correlationId,
  });
}
