export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'UNKNOWN';
export type JourneyStatus = 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type TrainRunningStatus =
  | 'ON_TIME'
  | 'DELAYED'
  | 'EARLY'
  | 'ARRIVED'
  | 'CANCELLED'
  | 'STALE'
  | 'UNKNOWN';
export type BookingStatus = 'CONFIRMED' | 'RAC' | 'WAITLISTED' | 'NOT_BOOKED';
export type AlternativeType =
  | 'TAXI'
  | 'PUBLIC_TRANSIT'
  | 'SUBSEQUENT_STATION_CATCH'
  | 'ALTERNATIVE_TRAIN';

export interface NotificationPreferences {
  inAppEnabled: boolean;
  smsEnabled: boolean;
  minRiskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  notifyOnPlatformChange: boolean;
  notifyOnDelayMinutes: number;
}

export interface User {
  userId: string;
  fullName: string;
  mobileNumber: string;
  countryCode: string;
  e164Mobile: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  notificationPreferences: NotificationPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface Station {
  stationCode: string;
  stationName: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  platforms: number;
}

export interface TrainStop {
  stationCode: string;
  stationName: string;
  dayOffset: number;
  scheduledArrival: string | null;
  scheduledDeparture: string | null;
  platform?: string;
  distanceKm: number;
}

export interface TrainSchedule {
  trainNumber: string;
  trainName: string;
  sourceStation: string;
  destinationStation: string;
  stationSequence: TrainStop[];
  dataSource: string;
  isLiveVerified: boolean;
  summary?: {
    boardingStationCode: string;
    boardingStationName: string;
    destinationStationCode: string;
    destinationStationName: string;
    scheduledDepartureTime: string;
    scheduledArrivalTime: string;
    durationMinutes: number;
    distanceKm: number;
    stopsCount: number;
  };
}

export interface TrainDetailsResponse {
  trainNumber: string;
  trainName: string;
  dataSource: string;
  boardingDate: string;
  boardingStop: TrainStop;
  destinationStop: TrainStop;
  scheduledDeparture: string;
  scheduledArrival: string;
  scheduledDepartureTime: string;
  scheduledArrivalTime: string;
  delayMinutes: number;
  trainStatus: string;
  estimatedArrival: string;
  newArrivalTime: string;
  scheduledDurationMinutes: number;
  estimatedDurationMinutes: number;
  distanceKm: number;
  stationSequence: TrainStop[];
}

export interface ConnectionValidationItem {
  connectionIndex: number;
  previousTrainNumber: string;
  nextTrainNumber: string;
  fromStationCode: string;
  fromStationName: string;
  toStationCode: string;
  toStationName: string;
  sameStation: boolean;
  valid: boolean;
  code: 'VALID' | 'INVALID_STATION_MISMATCH' | 'INVALID_TIME_ORDER';
  transferMinutes: number;
  message: string;
}

export interface ConnectionValidationResult {
  valid: boolean;
  message: string;
  connections: ConnectionValidationItem[];
}

export interface Journey {
  journeyId: string;
  userId: string;
  title: string;
  journeyDate: string;
  journeyStatus: JourneyStatus;
  monitoringEnabled: boolean;
  totalLegs: number;
  overallRisk: RiskLevel;
  lastMonitoredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JourneyLeg {
  legId: string;
  journeyId: string;
  legSequence: number;
  trainNumber: string;
  trainName: string;
  boardingStationCode: string;
  boardingStationName: string;
  destinationStationCode: string;
  destinationStationName: string;
  boardingDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  estimatedDeparture?: string;
  estimatedArrival?: string;
  predictedArrival?: string;
  platform?: string;
  previousPlatform?: string;
  pnr?: string;
  bookingStatus?: BookingStatus;
  trainStatus: TrainRunningStatus;
  delayMinutes: number;
  distanceKm?: number;
  dataSource: string;
  isLiveVerified: boolean;
  isStale: boolean;
  lastUpdatedAt: string;
}

export interface Connection {
  connectionId: string;
  journeyId: string;
  connectionSequence: number;
  previousLegId: string;
  nextLegId: string;
  arrivalStationCode: string;
  arrivalStationName: string;
  departureStationCode: string;
  departureStationName: string;
  requiresStationChange: boolean;
  requiresPlatformChange: boolean;
  scheduledTransferMinutes: number;
  minimumRequiredTransferMinutes: number;
  estimatedAvailableMinutes?: number;
  riskLevel: RiskLevel;
  predictedMissProbability?: number;
  riskReason?: string;
  predictionSource?: string;
  isMockPrediction?: boolean;
  dataFreshnessStatus: 'FRESH' | 'STALE' | 'INSUFFICIENT';
  lastAssessedAt?: string;
}

export interface PredictionRecord {
  etaModelVersion?: string;
  etaPredictionSource?: string;
  etaPredictionMethod?: string;
  etaIsTrainedModelPrediction?: boolean;
  etaIsMockPrediction?: boolean;
  etaConfidenceIsCalibrated?: boolean;
  etaWarning?: string;

  arrivalP10?: string;
  arrivalP50?: string;
  arrivalP90?: string;

  p10DelayMinutes?: number;
  p50DelayMinutes?: number;
  p90DelayMinutes?: number;

  riskPredictionMethod?: string;
  riskProbabilityIsCalibrated?: boolean;
  isLiveDataVerified?: boolean;
  predictionId: string;
  journeyId: string;
  connectionId: string;
  predictedArrival: string;
  estimatedRemainingMinutes: number;
  missProbability: number;
  riskLevel: RiskLevel;
  estimatedAvailableConnectionMinutes: number;
  predictedDelayImpactMinutes: number;
  predictionConfidence: number;
  explanation: string;
  modelVersion: string;
  predictionSource: string;
  isMockPrediction: boolean;
  createdAt: string;
}

export interface AlternativeOption {
  alternativeId: string;
  journeyId: string;
  connectionId: string;
  alternativeType: AlternativeType;
  title: string;
  summary: string;
  originStationCode: string;
  originName: string;
  destinationStationCode: string;
  destinationName: string;
  estimatedDeparture: string;
  estimatedArrival: string;
  estimatedDurationMinutes: number;
  distanceKm?: number;
  estimatedCostInr?: number;
  transferCount: number;
  feasibilityStatus: 'FEASIBLE' | 'TIGHT' | 'UNVERIFIED' | 'NOT_FEASIBLE';
  confidenceScore: number;
  rankScore: number;
  provider: string;
  isMockData: boolean;
  metadata?: {
    trainNumber?: string;
    trainName?: string;
    seatAvailabilityNote?: string;
    boardingCaveat?: string;
    bookingUrl?: string;
    polylinePoints?: Array<{ lat: number; lng: number }>;
    steps?: Array<{
      instruction: string;
      mode: string;
      durationMinutes: number;
      distanceKm: number;
    }>;
  };
  createdAt: string;
}

export interface AppNotification {
  notificationId: string;
  userId: string;
  journeyId: string;
  connectionId?: string;
  notificationType: string;
  title: string;
  message: string;
  relatedTrain?: string;
  relatedConnection?: string;
  riskLevel: RiskLevel;
  recommendedAction: string;
  alternativeSummary?: string;
  channelsDispatched: Array<'IN_APP' | 'SNS_SMS'>;
  snsMessageId?: string;
  readStatus: boolean;
  createdAt: string;
}

export interface PassengerLocation {
  journeyId: string;
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  source: 'BROWSER_GPS' | 'MANUAL_FALLBACK';
  destinationStationCode: string;
  remainingDistanceKm: number;
  estimatedRoadMinutes: number;
  updatedAt: string;
}

export interface JourneyAggregate {
  journey: Journey;
  legs: JourneyLeg[];
  connections: Connection[];
  predictions: PredictionRecord[];
  alternatives: AlternativeOption[];
  passengerLocation?: PassengerLocation;
}
