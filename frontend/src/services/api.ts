
import axios from 'axios';
import type {
  AlternativeOption,
  AppNotification,
  BookingStatus,
  ConnectionValidationResult,
  JourneyAggregate,
  JourneyStatus,
  NotificationPreferences,
  PassengerLocation,
  Station,
  TrainDetailsResponse,
  TrainSchedule,
  User,
} from '../types';

const baseURL =
  import.meta.env.VITE_API_BASE_URL ||
  'https://fog-mode-srfz.onrender.com/api';

export const apiClient = axios.create({
  baseURL,
  timeout: import.meta.env.VITE_CLOUD_DEMO === 'true' ? 150000 : 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('fogmode_token');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export function extractApiError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    return (
      err.response?.data?.error?.message ||
      err.message ||
      'Request failed'
    );
  }

  return err instanceof Error
    ? err.message
    : 'Unexpected error';
}

// ======================================================
// AUTHENTICATION API
// ======================================================

export const authApi = {
  async sendOtp(payload: {
    countryCode: string;
    mobileNumber: string;
    purpose?: 'LOGIN' | 'REGISTER';
  }) {
    const res = await apiClient.post(
      '/auth/send-otp',
      payload,
    );

    return res.data.data as {
      accountExists: boolean;
      purpose: 'LOGIN' | 'REGISTER';
      expiresInSeconds: number;
      providerMode: 'mock' | 'sns';
      devPreviewOtp?: string;
      message: string;
    };
  },

  async verifyOtp(payload: {
    countryCode: string;
    mobileNumber: string;
    otpCode: string;
  }) {
    const res = await apiClient.post(
      '/auth/verify-otp',
      payload,
    );

    return res.data.data as {
      token: string;
      user: User;
    };
  },

  async register(payload: {
    fullName: string;
    countryCode: string;
    mobileNumber: string;
    otpCode: string;
  }) {
    const res = await apiClient.post(
      '/auth/register',
      payload,
    );

    return res.data.data as {
      token: string;
      user: User;
    };
  },

  async me() {
    const res = await apiClient.get('/auth/me');

    return res.data.data as User;
  },

  async logout() {
    await apiClient.post('/auth/logout');
  },
};

// ======================================================
// USER API
// ======================================================

export const userApi = {
  async updateProfile(payload: {
    fullName?: string;
    notificationPreferences?: Partial<NotificationPreferences>;
  }) {
    const res = await apiClient.put(
      '/users/profile',
      payload,
    );

    return res.data.data as User;
  },
};

// ======================================================
// JOURNEY API
// ======================================================

export interface CreateLegPayload {
  trainNumber: string;
  trainName: string;
  boardingStationCode: string;
  boardingStationName: string;
  destinationStationCode: string;
  destinationStationName: string;
  boardingDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  platform?: string;
  pnr?: string;
  bookingStatus?: BookingStatus;
  initialDelayMinutes?: number;
  distanceKm?: number;
}

export const journeyApi = {
  async list() {
    const res = await apiClient.get('/journeys');

    return res.data.data as JourneyAggregate[];
  },

  async get(journeyId: string) {
    const res = await apiClient.get(
      `/journeys/${journeyId}`,
    );

    return res.data.data as JourneyAggregate;
  },

  async create(payload: {
    title?: string;
    journeyDate: string;
    activateImmediately: boolean;
    allowDifferentStationTransfer?: boolean;
    allowSingleLeg?: boolean;
    legs: CreateLegPayload[];
    connectionOverrides?: Array<{
      minimumRequiredTransferMinutes?: number;
      requiresStationChange?: boolean;
      requiresPlatformChange?: boolean;
    }>;
  }) {
    const res = await apiClient.post(
      '/journeys',
      payload,
    );

    return res.data.data as JourneyAggregate;
  },

  async update(
    journeyId: string,
    payload: {
      title?: string;
      journeyDate?: string;
      journeyStatus?: JourneyStatus;
    },
  ) {
    const res = await apiClient.put(
      `/journeys/${journeyId}`,
      payload,
    );

    return res.data.data as JourneyAggregate;
  },

  async remove(journeyId: string) {
    await apiClient.delete(
      `/journeys/${journeyId}`,
    );
  },

  async addLeg(
    journeyId: string,
    leg: CreateLegPayload,
  ) {
    const res = await apiClient.post(
      `/journeys/${journeyId}/legs`,
      leg,
    );

    return res.data.data as JourneyAggregate;
  },

  async removeLeg(
    journeyId: string,
    legId: string,
  ) {
    const res = await apiClient.delete(
      `/journeys/${journeyId}/legs/${legId}`,
    );

    return res.data.data as JourneyAggregate;
  },
};

// ======================================================
// TRAIN SEARCH AND CONNECTION VALIDATION API
// ======================================================

export const trainApi = {
  async searchStations(q = '') {
    const res = await apiClient.get(
      '/stations/search',
      {
        params: { q },
      },
    );

    return res.data.data as Station[];
  },

  async searchTrains(q = '') {
    const res = await apiClient.get(
      '/trains/search',
      {
        params: { q },
      },
    );

    return res.data.data as TrainSchedule[];
  },

  async getByNumber(trainNumber: string) {
    const res = await apiClient.get(
      `/trains/${encodeURIComponent(trainNumber)}`,
    );

    return res.data.data as TrainSchedule;
  },

  async getDetails(
    trainNumber: string,
    params: {
      boarding?: string;
      destination?: string;
      date?: string;
      delayMinutes?: number;
    } = {},
  ) {
    const res = await apiClient.get(
      `/trains/${encodeURIComponent(trainNumber)}/details`,
      {
        params,
      },
    );

    return res.data.data as TrainDetailsResponse;
  },

  async validateConnections(payload: {
    allowDifferentStationTransfer?: boolean;
    legs: Array<{
      trainNumber: string;
      boardingStationCode: string;
      boardingStationName: string;
      destinationStationCode: string;
      destinationStationName: string;
      scheduledDeparture: string;
      scheduledArrival: string;
      delayMinutes?: number;
    }>;
  }) {
    const res = await apiClient.post(
      '/trains/validate-connections',
      payload,
    );

    return res.data.data as ConnectionValidationResult;
  },
};

// ======================================================
// TRAINED ML HISTORICAL PRE-BOOKING RISK API
// ======================================================

export interface PrebookingRiskRequest {
  first_train_number: string;
  second_train_number: string;
  station_code: string;
  railway_zone?: string;
  scheduled_arrival: string;
  scheduled_departure: string;
}

export interface PrebookingRiskResponse {
  prediction_type: string;

  first_train_number: string;
  second_train_number: string;
  station_code: string;
  railway_zone: string;

  raw_probability: number;
  missed_connection_probability: number;
  missed_connection_risk_pct: number;

  classification_threshold: number;
  risk_flag: boolean;
  calibration_method: string;

  required_transfer_min: number;
  prediction_advance_hours: number;

  has_unseen_category: boolean;
  unseen_categories: string[];

  first_history_count: number;
  second_history_count: number;

  limited_history: boolean;
  requires_caution: boolean;
  caution_reasons: string[];

  target_type: string;

  prediction_cutoff: string;
  scheduled_arrival: string;
  scheduled_departure: string;

  first_history_timestamp: string | null;
  second_history_timestamp: string | null;

  history_source: string;
  history_beyond_dataset: boolean;
  timezone: string;

  modelVersion: string;
  predictionSource: string;
  isMockPrediction: boolean;
  isTrainedModelPrediction: boolean;
  predictionMethod: string;
}

export const predictionApi = {
  async getPrebookingRisk(
    payload: PrebookingRiskRequest,
    signal?: AbortSignal,
  ): Promise<PrebookingRiskResponse> {
    const res = await apiClient.post(
      '/predictions/prebooking-risk',
      payload,
      {
        timeout: 40000,
        signal,
      },
    );

    const data = res.data?.data as
      | PrebookingRiskResponse
      | undefined;

    if (!data) {
      throw new Error(
        'The ML service returned an empty prediction.',
      );
    }

    if (
      data.isMockPrediction !== false ||
      data.isTrainedModelPrediction !== true ||
      data.predictionMethod !== 'historical_lightgbm' ||
      data.predictionSource !== 'EXTERNAL_ML_SERVICE'
    ) {
      throw new Error(
        'A verified trained-model prediction is unavailable.',
      );
    }

    const probability =
      data.missed_connection_probability;

    const percentage =
      data.missed_connection_risk_pct;

    if (
      !Number.isFinite(probability) ||
      probability < 0 ||
      probability > 1 ||
      !Number.isFinite(percentage) ||
      percentage < 0 ||
      percentage > 100 ||
      Math.abs(percentage - probability * 100) > 0.1
    ) {
      throw new Error(
        'The ML service returned an invalid risk probability.',
      );
    }

    if (
      data.first_train_number !==
        payload.first_train_number.trim() ||
      data.second_train_number !==
        payload.second_train_number.trim() ||
      data.station_code !==
        payload.station_code.trim().toUpperCase()
    ) {
      throw new Error(
        'The prediction does not match the requested connection.',
      );
    }

    if (
      !Array.isArray(data.caution_reasons) ||
      !Array.isArray(data.unseen_categories) ||
      !Number.isInteger(data.first_history_count) ||
      !Number.isInteger(data.second_history_count) ||
      data.first_history_count < 0 ||
      data.second_history_count < 0 ||
      typeof data.requires_caution !== 'boolean' ||
      typeof data.limited_history !== 'boolean' ||
      typeof data.history_beyond_dataset !== 'boolean'
    ) {
      throw new Error(
        'The ML service returned incomplete historical reliability information.',
      );
    }

    return data;
  },
};

// ======================================================
// JOURNEY MONITORING API
// ======================================================

export const monitoringApi = {
  async start(journeyId: string) {
    const res = await apiClient.post(
      `/monitoring/start/${journeyId}`,
    );

    return res.data.data as JourneyAggregate;
  },

  async stop(journeyId: string) {
    const res = await apiClient.post(
      `/monitoring/stop/${journeyId}`,
    );

    return res.data.data as JourneyAggregate;
  },

  async refresh(journeyId: string) {
    const res = await apiClient.post(
      `/monitoring/${journeyId}/refresh`,
    );

    return res.data.data as JourneyAggregate;
  },

  async simulate(
    journeyId: string,
    payload: {
      trainNumber: string;
      boardingDate: string;
      clear?: boolean;
      delayMinutes?: number;
      status?: string;
      platform?: string;
      isStale?: boolean;
    },
  ) {
    const res = await apiClient.post(
      `/monitoring/${journeyId}/simulate`,
      payload,
    );

    return res.data.data as JourneyAggregate;
  },
};

// ======================================================
// ALTERNATIVE JOURNEY API
// ======================================================

export const alternativesApi = {
  async getForJourney(journeyId: string) {
    const res = await apiClient.get(
      `/alternatives/${journeyId}`,
    );

    return res.data.data as AlternativeOption[];
  },

  async getForConnection(connectionId: string) {
    const res = await apiClient.get(
      `/alternatives/connection/${connectionId}`,
    );

    return res.data.data as AlternativeOption[];
  },
};

// ======================================================
// NOTIFICATIONS API
// ======================================================

export const notificationsApi = {
  async list() {
    const res = await apiClient.get(
      '/notifications',
    );

    return res.data.data as AppNotification[];
  },

  async markRead(notificationId: string) {
    const res = await apiClient.patch(
      `/notifications/${notificationId}/read`,
    );

    return res.data.data as AppNotification;
  },

  async markAllRead() {
    await apiClient.patch(
      '/notifications/read-all',
    );
  },
};

// ======================================================
// PASSENGER LOCATION API
// ======================================================

export const locationApi = {
  async update(payload: {
    journeyId: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
    source: 'BROWSER_GPS' | 'MANUAL_FALLBACK';
    targetLegId?: string;
  }) {
    const res = await apiClient.post(
      '/location/update',
      payload,
    );

    return res.data.data as PassengerLocation;
  },
};
