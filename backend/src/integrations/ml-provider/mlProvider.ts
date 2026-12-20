
import axios from 'axios';
import { env } from '../../config/env';
import { addMinutes, diffMinutes } from '../../utils/geo';
import {
  AlternativeRankingInput,
  AlternativeRankingInputSchema,
  AlternativeRankingOutput,
  AlternativeRankingOutputSchema,
  ConnectionRiskInput,
  ConnectionRiskInputSchema,
  ConnectionRiskOutput,
  ConnectionRiskOutputSchema,
  ETAPredictionInput,
  ETAPredictionInputSchema,
  ETAPredictionOutput,
  ETAPredictionOutputSchema,
  IMLPredictionProvider,
} from './mlContracts';

class MockMLPredictionProvider implements IMLPredictionProvider {
  private readonly modelVersion = 'mock-contract-v0.1';

  async predictArrivalTime(rawInput: ETAPredictionInput): Promise<ETAPredictionOutput> {
    const input = ETAPredictionInputSchema.parse(rawInput);

    const predictedArrival = addMinutes(input.scheduledArrival, input.reportedDelayMinutes);
    const remainingMinutes = Math.max(0, diffMinutes(predictedArrival, new Date().toISOString()));

    return ETAPredictionOutputSchema.parse({
      predictedArrival,
      estimatedRemainingMinutes: remainingMinutes,
      predictionConfidence: input.isDataStale ? 0.35 : 0.86,
      modelVersion: this.modelVersion,
      predictionSource: 'MOCK_ML_PLACEHOLDER',
      isMockPrediction: true,
      predictionMethod: 'mock_estimate',
      isTrainedModelPrediction: false,
    });
  }

  async predictConnectionRisk(
    rawInput: ConnectionRiskInput,
  ): Promise<ConnectionRiskOutput> {
    const input = ConnectionRiskInputSchema.parse(rawInput);

    const base = {
      modelVersion: 'connection-rules-v2',
      predictionSource: 'MOCK_ML_PLACEHOLDER',
      isMockPrediction: true,
    };

    if (
      input.incomingTrainStatus === 'CANCELLED' ||
      input.outgoingTrainStatus === 'CANCELLED'
    ) {
      return ConnectionRiskOutputSchema.parse({
        ...base,
        missProbability: 0.99,
        riskLevel: 'CRITICAL',
        estimatedAvailableConnectionMinutes: 0,
        predictedDelayImpactMinutes: 0,
        explanation:
          'A train is reported cancelled. Verify its status and review alternative travel options.',
      });
    }

    const arrivalMs = Date.parse(input.predictedArrival);
    const departureMs = Date.parse(input.nextTrainDeparture);

    if (
      input.isDataStale ||
      input.incomingTrainStatus === 'UNKNOWN' ||
      input.incomingTrainStatus === 'STALE' ||
      input.outgoingTrainStatus === 'UNKNOWN' ||
      input.outgoingTrainStatus === 'STALE' ||
      !Number.isFinite(arrivalMs) ||
      !Number.isFinite(departureMs)
    ) {
      return ConnectionRiskOutputSchema.parse({
        ...base,
        missProbability: 0.5,
        riskLevel: 'UNKNOWN',
        estimatedAvailableConnectionMinutes: 0,
        predictedDelayImpactMinutes: 0,
        explanation:
          'Train information is stale, unavailable or invalid. Connection safety cannot be assessed.',
      });
    }

    const totalSlack =
      (departureMs - arrivalMs) / 60000;

    // Both values describe transfer requirements.
    // Use the stricter requirement without counting it twice.
    const requiredTransfer = Math.max(
      input.minimumRequiredTransferMinutes,
      input.estimatedPlatformTransferMinutes,
    );

    const safetyMargin =
      totalSlack - requiredTransfer;

    let riskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
    let missProbability: number;
    let explanation: string;

    if (totalSlack <= 0) {
      riskLevel = 'CRITICAL';
      missProbability = 0.94;

      explanation =
        'The estimated arrival is at or after the connecting train departure.';
    } else if (safetyMargin < 0) {
      riskLevel = 'HIGH';
      missProbability = 0.74;

      explanation =
        `Available connection time is ${totalSlack.toFixed(1)} minutes, ` +
        `below the ${requiredTransfer.toFixed(1)} minute transfer requirement.`;
    } else if (safetyMargin < 10) {
      riskLevel = 'MODERATE';
      missProbability = 0.38;

      explanation =
        `Only ${safetyMargin.toFixed(1)} minutes of additional safety margin remain.`;
    } else {
      riskLevel = 'LOW';
      missProbability = 0.08;

      explanation =
        `The estimated connection has ${safetyMargin.toFixed(1)} minutes ` +
        'of additional safety margin.';
    }

    return ConnectionRiskOutputSchema.parse({
      ...base,
      missProbability,
      riskLevel,
      estimatedAvailableConnectionMinutes: totalSlack,
      predictedDelayImpactMinutes: Math.max(
        0,
        -safetyMargin,
      ),
      explanation,
    });
  }

  async rankAlternatives(rawInput: AlternativeRankingInput): Promise<AlternativeRankingOutput> {
    const input = AlternativeRankingInputSchema.parse(rawInput);

    const rankedIds = input.candidates.map((candidate) => {
      let score = 50;

      if (candidate.feasibilityStatus === 'FEASIBLE') score += 30;
      else if (candidate.feasibilityStatus === 'TIGHT') score += 12;
      else if (candidate.feasibilityStatus === 'UNVERIFIED') score += 5;
      else score -= 35;

      score -= Math.min(20, Math.floor(candidate.estimatedDurationMinutes / 20));
      score -= candidate.transferCount * 6;
      score += Math.round(candidate.confidenceScore * 15);

      return {
        alternativeId: candidate.alternativeId,
        rankScore: Math.max(0, Math.min(100, score)),
      };
    });

    rankedIds.sort((a, b) => b.rankScore - a.rankScore);

    return AlternativeRankingOutputSchema.parse({
      rankedIds,
      modelVersion: this.modelVersion,
      predictionSource: 'MOCK_ML_PLACEHOLDER',
      isMockPrediction: true,
    });
  }
}

class ExternalMLServiceProvider implements IMLPredictionProvider {
  private readonly fallback = new MockMLPredictionProvider();

  private headers() {
    return env.mlServiceApiKey ? { 'x-api-key': env.mlServiceApiKey } : undefined;
  }

  async predictArrivalTime(rawInput: ETAPredictionInput): Promise<ETAPredictionOutput> {
    const input = ETAPredictionInputSchema.parse(rawInput);

    if (!env.mlServiceUrl) {
      return this.fallback.predictArrivalTime(input);
    }

    const now = new Date();
    const scheduledArrival = new Date(input.scheduledArrival);

    const schedLeftMin = Math.max(
      0,
      (scheduledArrival.getTime() - now.getTime()) / 60000,
    );

    const updateTimestamp = input.trainLocation?.lastUpdatedAt;

    const updateTimeMs = updateTimestamp
      ? Date.parse(updateTimestamp)
      : Number.NaN;

    const rawUpdateAge =
      (now.getTime() - updateTimeMs) / 60000;

    const updateAgeMin =
      Number.isFinite(rawUpdateAge) && rawUpdateAge >= 0
        ? rawUpdateAge
        : 999;

    const observation = input.arrivalObservation;

    const observationAgeMin = observation
      ? (now.getTime() - Date.parse(observation.observedAt)) / 60000
      : 999;

    const scheduledIst = new Date(
      scheduledArrival.getTime() + 330 * 60000,
    );

    const validObservation = Boolean(
      observation &&
      observation.source === 'VERIFIED_RAILWAY_FEED' &&
      !input.isDataStale &&
      updateAgeMin <= 10 &&
      Number.isFinite(observationAgeMin) &&
      observationAgeMin >= 0 &&
      observationAgeMin <= 10 &&
      observation.features.train_number === input.trainNumber &&
      observation.features.station_code === input.targetStationCode &&
      observation.boardingDate === input.boardingDate &&
      Date.parse(observation.scheduledArrival) ===
        scheduledArrival.getTime() &&
      observation.features.scheduled_hour ===
        scheduledIst.getUTCHours() &&
      input.trainStatus !== 'CANCELLED' &&
      input.trainStatus !== 'UNKNOWN' &&
      input.trainStatus !== 'STALE' &&
      input.trainStatus !== 'ARRIVED'
    );

    const nowIst = new Date(
      now.getTime() + 330 * 60000,
    );

    const request = {
      scheduled_arrival: input.scheduledArrival,

      arrival_features: validObservation
        ? observation?.features
        : undefined,
      dist_left_km: input.remainingDistanceKm,
      recent_speed_kmh: null,
      current_delay_min: input.reportedDelayMinutes,
      sched_left_min: schedLeftMin,
      stops_left: null,
      hour: nowIst.getUTCHours(),
      weekday: (nowIst.getUTCDay() + 6) % 7,
      month: nowIst.getUTCMonth() + 1,
      fog: null,
      update_age_min: validObservation ? observationAgeMin : updateAgeMin,
      feed_is_stale: input.isDataStale,
    };

    try {
      const response = await axios.post(
        `${env.mlServiceUrl.replace(/\/+$/, '')}/predict/eta`,
        request,
        {
          headers: this.headers(),
          timeout: process.env.DEMO_CLOUD_MODE === 'true' ? 120000 : 10000,
        },
      );

      const method = response.data.method;
      const trainedPrediction =
      validObservation &&
      response.data.isTrainedModelPrediction === true &&
      method === 'station_quantile_model';

      return ETAPredictionOutputSchema.parse({
        ...response.data,
        predictionSource: 'EXTERNAL_ML_SERVICE',
        isMockPrediction: false,
        predictionMethod: method ?? 'unknown',
        isTrainedModelPrediction: trainedPrediction,
        warning:
          response.data.warning ??
          (!trainedPrediction
            ? 'The trained real-time model was not used. A timetable-based fallback estimate was returned.'
            : null),
      });
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.message
        : 'Unknown ML service error';

      console.error('[ML] ETA service request failed:', message);

      // Preserve the existing application fallback, but label it honestly.
      return this.fallback.predictArrivalTime(input);
    }
  }

  async predictConnectionRisk(
    rawInput: ConnectionRiskInput,
  ): Promise<ConnectionRiskOutput> {
    const input = ConnectionRiskInputSchema.parse(rawInput);

    const result = await this.fallback.predictConnectionRisk(input);

    return ConnectionRiskOutputSchema.parse({
      ...result,
      modelVersion: 'connection-rules-v2',
      explanation:
        result.explanation.replace(/^Mock estimate:\s*/, '') +
        ' Rule-based assessment; not a calibrated ML probability.',
      predictionSource: 'MOCK_ML_PLACEHOLDER',
      isMockPrediction: true,
    });
  }

  async rankAlternatives(
    rawInput: AlternativeRankingInput,
  ): Promise<AlternativeRankingOutput> {
    const input = AlternativeRankingInputSchema.parse(rawInput);

    const result = await this.fallback.rankAlternatives(input);

    return AlternativeRankingOutputSchema.parse({
      ...result,
      modelVersion: 'alternative-ranking-rules-v1',
      predictionSource: 'MOCK_ML_PLACEHOLDER',
      isMockPrediction: true,
    });
  }
}

export const mlProvider: IMLPredictionProvider =
  env.mlProviderMode === 'external'
    ? new ExternalMLServiceProvider()
    : new MockMLPredictionProvider();
