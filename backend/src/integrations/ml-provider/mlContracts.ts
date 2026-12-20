import { z } from 'zod';
import { RiskLevel } from '../../types/domain';

export const ArrivalFeaturesSchema = z.object({
  train_number: z.string().trim().min(1),
  station_code: z.string().trim().min(1),
  previous_station_code: z.string().trim().min(1),
  railway_zone: z.string().trim().min(1),

  station_sequence: z.number().int().min(1),
  distance_km: z.number().finite().nonnegative(),
  segment_distance_km: z.number().finite().nonnegative(),
  scheduled_segment_min: z.number().finite().positive(),
  previous_delay_min: z.number().finite().nonnegative(),

  previous_departure_hour: z.number().int().min(0).max(23),
  scheduled_hour: z.number().int().min(0).max(23),
  weekday: z.number().int().min(0).max(6),
  is_weekend: z.number().int().min(0).max(1),
}).refine(
  (features) =>
    features.station_code !== features.previous_station_code &&
    features.segment_distance_km <= features.distance_km &&
    features.is_weekend === (features.weekday >= 5 ? 1 : 0),
  {
    message: 'Inconsistent station-level arrival features',
  },
);

export const ArrivalObservationSchema = z.object({
  source: z.enum([
    'VERIFIED_RAILWAY_FEED',
    'HISTORICAL_REPLAY',
  ]),

  observedAt: z.string().datetime({ offset: true }),
  scheduledArrival: z.string().datetime({ offset: true }),
  boardingDate: z.string(),
  features: ArrivalFeaturesSchema,
});

export type ArrivalFeatures =
  z.infer<typeof ArrivalFeaturesSchema>;

export type ArrivalObservation =
  z.infer<typeof ArrivalObservationSchema>;

export const ETAPredictionInputSchema = z.object({
  arrivalObservation: ArrivalObservationSchema.optional(),
  targetStationCode: z.string().optional(),
  boardingDate: z.string().optional(),
  journeyId: z.string(),
  legId: z.string(),
  trainNumber: z.string(),
  passengerLocation: z
    .object({
      latitude: z.number(),
      longitude: z.number(),
      updatedAt: z.string(),
    })
    .optional(),
  trainLocation: z
    .object({
      stationCode: z.string().optional(),
      stationName: z.string().optional(),
      lastUpdatedAt: z.string(),
    })
    .optional(),
  remainingDistanceKm: z.number().nonnegative(),
  scheduledArrival: z.string(),
  reportedDelayMinutes: z.number(),
  trainStatus: z.string(),
  isDataStale: z.boolean(),
});

export const ETAPredictionOutputSchema = z.object({
  predictedArrival: z.string(),
  estimatedRemainingMinutes: z.number().nonnegative(),
  predictionConfidence: z.number().min(0).max(1),
  modelVersion: z.string(),
  predictionSource: z.enum(['MOCK_ML_PLACEHOLDER', 'EXTERNAL_ML_SERVICE']),
  isMockPrediction: z.boolean(),

  // Additional information returned by the Python ML service
  predictionMethod: z.string().optional(),
  isTrainedModelPrediction: z.boolean().optional(),
  warning: z.string().nullable().optional(),
  arrivalP10: z.string().optional(),
arrivalP50: z.string().optional(),
arrivalP90: z.string().optional(),

p10_delay_min: z.number().nonnegative().optional(),
p50_delay_min: z.number().nonnegative().optional(),
p90_delay_min: z.number().nonnegative().optional(),

confidenceIsCalibrated: z.boolean().optional(),
});

export const ConnectionRiskInputSchema = z.object({
  journeyId: z.string(),
  connectionId: z.string(),
  predictedArrival: z.string(),
  nextTrainDeparture: z.string(),
  estimatedPlatformTransferMinutes: z.number().nonnegative(),
  minimumRequiredTransferMinutes: z.number().nonnegative(),
  predictionConfidence: z.number().min(0).max(1),
  isDataStale: z.boolean(),
  incomingTrainStatus: z.string(),
  outgoingTrainStatus: z.string(),
});

export const ConnectionRiskOutputSchema = z.object({
  missProbability: z.number().min(0).max(1),
  riskLevel: z.enum(['LOW', 'MODERATE', 'HIGH', 'CRITICAL', 'UNKNOWN']),
  estimatedAvailableConnectionMinutes: z.number(),
  predictedDelayImpactMinutes: z.number(),
  explanation: z.string(),
  modelVersion: z.string(),
  predictionSource: z.enum(['MOCK_ML_PLACEHOLDER', 'EXTERNAL_ML_SERVICE']),
  isMockPrediction: z.boolean(),
});

export const AlternativeRankingInputSchema = z.object({
  journeyId: z.string(),
  connectionId: z.string(),
  currentRiskLevel: z.enum(['LOW', 'MODERATE', 'HIGH', 'CRITICAL', 'UNKNOWN']),
  candidates: z.array(
    z.object({
      alternativeId: z.string(),
      alternativeType: z.string(),
      estimatedDurationMinutes: z.number(),
      estimatedCostInr: z.number().optional(),
      transferCount: z.number(),
      feasibilityStatus: z.string(),
      confidenceScore: z.number(),
    }),
  ),
});

export const AlternativeRankingOutputSchema = z.object({
  rankedIds: z.array(
    z.object({
      alternativeId: z.string(),
      rankScore: z.number().min(0).max(100),
    }),
  ),
  modelVersion: z.string(),
  predictionSource: z.enum(['MOCK_ML_PLACEHOLDER', 'EXTERNAL_ML_SERVICE']),
  isMockPrediction: z.boolean(),
});

export type ETAPredictionInput = z.infer<typeof ETAPredictionInputSchema>;
export type ETAPredictionOutput = z.infer<typeof ETAPredictionOutputSchema>;
export type ConnectionRiskInput = z.infer<typeof ConnectionRiskInputSchema>;
export type ConnectionRiskOutput = z.infer<typeof ConnectionRiskOutputSchema>;
export type AlternativeRankingInput = z.infer<typeof AlternativeRankingInputSchema>;
export type AlternativeRankingOutput = z.infer<typeof AlternativeRankingOutputSchema>;

export interface IMLPredictionProvider {
  predictArrivalTime(input: ETAPredictionInput): Promise<ETAPredictionOutput>;
  predictConnectionRisk(input: ConnectionRiskInput): Promise<ConnectionRiskOutput>;
  rankAlternatives(input: AlternativeRankingInput): Promise<AlternativeRankingOutput>;
}

export const RISK_SEVERITY_ORDER: Record<RiskLevel, number> = {
  LOW: 1,
  MODERATE: 2,
  HIGH: 3,
  CRITICAL: 4,
  UNKNOWN: 2,
};
