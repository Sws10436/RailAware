import { v4 as uuidv4 } from 'uuid';
import { clearJourneyDevTrainSimulations, setDevTrainSimulation, trainProvider } from '../../integrations/train-provider/trainProvider';
import { journeyRepository } from '../../repositories/journeyRepository';
import {
  BookingStatus,
  Connection,
  Journey,
  JourneyAggregate,
  JourneyLeg,
  JourneyStatus,
} from '../../types/domain';
import { badRequest, forbidden, notFound } from '../../utils/errors';
import { diffMinutes } from '../../utils/geo';

export interface CreateLegInput {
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

export interface ConnectionOverrideInput {
  minimumRequiredTransferMinutes?: number;
  requiresStationChange?: boolean;
  requiresPlatformChange?: boolean;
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

export function validateLegConnections(
  legs: Array<{
    trainNumber: string;
    boardingStationCode: string;
    boardingStationName: string;
    destinationStationCode: string;
    destinationStationName: string;
    scheduledDeparture: string;
    scheduledArrival: string;
    delayMinutes?: number;
  }>,
  options?: { allowStationChange?: boolean },
): ConnectionValidationResult {
  const connections: ConnectionValidationItem[] = [];
  let allValid = true;
  let firstError = 'All train connections are valid.';

  for (let i = 1; i < legs.length; i++) {
    const prev = legs[i - 1];
    const next = legs[i];
    const fromCode = prev.destinationStationCode.trim().toUpperCase();
    const toCode = next.boardingStationCode.trim().toUpperCase();
    const sameStation = fromCode === toCode;

    const prevArrMs =
      new Date(prev.scheduledArrival).getTime() + (prev.delayMinutes ?? 0) * 60000;
    const nextDepMs = new Date(next.scheduledDeparture).getTime();
    const transferMinutes = Math.round((nextDepMs - prevArrMs) / 60000);

    if (!sameStation && !options?.allowStationChange) {
      allValid = false;
      const msg = `Invalid connection between Train ${prev.trainNumber} and Train ${next.trainNumber}: Train ${prev.trainNumber} ends at ${prev.destinationStationName} (${fromCode}), while Train ${next.trainNumber} starts at ${next.boardingStationName} (${toCode}). They do not connect (different stations).`;
      if (firstError === 'All train connections are valid.') firstError = msg;
      connections.push({
        connectionIndex: i,
        previousTrainNumber: prev.trainNumber,
        nextTrainNumber: next.trainNumber,
        fromStationCode: fromCode,
        fromStationName: prev.destinationStationName,
        toStationCode: toCode,
        toStationName: next.boardingStationName,
        sameStation: false,
        valid: false,
        code: 'INVALID_STATION_MISMATCH',
        transferMinutes,
        message: msg,
      });
      continue;
    }

    if (Number.isNaN(prevArrMs) || Number.isNaN(nextDepMs) || nextDepMs <= new Date(prev.scheduledArrival).getTime()) {
      allValid = false;
      const msg = `Invalid timing between Train ${prev.trainNumber} and Train ${next.trainNumber}: next train departs before or at previous train's scheduled arrival.`;
      if (firstError === 'All train connections are valid.') firstError = msg;
      connections.push({
        connectionIndex: i,
        previousTrainNumber: prev.trainNumber,
        nextTrainNumber: next.trainNumber,
        fromStationCode: fromCode,
        fromStationName: prev.destinationStationName,
        toStationCode: toCode,
        toStationName: next.boardingStationName,
        sameStation,
        valid: false,
        code: 'INVALID_TIME_ORDER',
        transferMinutes,
        message: msg,
      });
      continue;
    }

    connections.push({
      connectionIndex: i,
      previousTrainNumber: prev.trainNumber,
      nextTrainNumber: next.trainNumber,
      fromStationCode: fromCode,
      fromStationName: prev.destinationStationName,
      toStationCode: toCode,
      toStationName: next.boardingStationName,
      sameStation,
      valid: true,
      code: 'VALID',
      transferMinutes,
      message:
        transferMinutes < 0
          ? `Connected at ${prev.destinationStationName} (${fromCode}), but current delay causes a missed connection (${transferMinutes} min).`
          : `Connected at ${prev.destinationStationName} (${fromCode}) with ${transferMinutes} min transfer window.`,
    });
  }

  return {
    valid: allValid,
    message: firstError,
    connections,
  };
}

function validateLegsChronology(
  legs: CreateLegInput[],
  options?: { allowStationChange?: boolean; allowSingleLeg?: boolean },
): void {
  const minLegs = options?.allowSingleLeg ? 1 : 2;
  if (legs.length < minLegs) {
    throw badRequest(
      'A protected multi-leg journey requires at least 2 consecutive train legs.',
      'MIN_TWO_LEGS_REQUIRED',
    );
  }

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.boardingStationCode.toUpperCase() === leg.destinationStationCode.toUpperCase()) {
      throw badRequest(
        `Leg ${i + 1}: Boarding and destination stations must be different.`,
        'INVALID_LEG_STATIONS',
      );
    }
    const depMs = new Date(leg.scheduledDeparture).getTime();
    const arrMs = new Date(leg.scheduledArrival).getTime();
    if (Number.isNaN(depMs) || Number.isNaN(arrMs) || arrMs <= depMs) {
      throw badRequest(
        `Leg ${i + 1}: Scheduled arrival must be strictly after scheduled departure.`,
        'INVALID_LEG_TIMES',
      );
    }
  }

  const connCheck = validateLegConnections(legs, options);
  if (!connCheck.valid) {
    const firstBad = connCheck.connections.find((c) => !c.valid);
    throw badRequest(
      connCheck.message,
      firstBad?.code || 'INVALID_CONNECTION',
      connCheck.connections,
    );
  }
}

async function buildConnectionsForLegs(
  journeyId: string,
  legs: JourneyLeg[],
  overrides?: ConnectionOverrideInput[],
): Promise<Connection[]> {
  const connections: Connection[] = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const prev = legs[i];
    const next = legs[i + 1];
    const override = overrides?.[i];

    // Do NOT assume similarly named stations are the same physical station;
    // compare explicit canonical stationCodes.
    const sameCode =
      prev.destinationStationCode.toUpperCase() === next.boardingStationCode.toUpperCase();
    const requiresStationChange = override?.requiresStationChange ?? !sameCode;
    const requiresPlatformChange =
      override?.requiresPlatformChange ??
      (requiresStationChange ||
        Boolean(prev.platform && next.platform && prev.platform !== next.platform));

    const scheduledTransferMinutes = diffMinutes(next.scheduledDeparture, prev.scheduledArrival);
    const minimumRequiredTransferMinutes =
      override?.minimumRequiredTransferMinutes ?? (requiresStationChange ? 45 : 15);

    const conn: Connection = {
      connectionId: uuidv4(),
      journeyId,
      connectionSequence: i + 1,
      previousLegId: prev.legId,
      nextLegId: next.legId,
      arrivalStationCode: prev.destinationStationCode.toUpperCase(),
      arrivalStationName: prev.destinationStationName,
      departureStationCode: next.boardingStationCode.toUpperCase(),
      departureStationName: next.boardingStationName,
      requiresStationChange,
      requiresPlatformChange,
      scheduledTransferMinutes,
      minimumRequiredTransferMinutes,
      estimatedAvailableMinutes: scheduledTransferMinutes,
      riskLevel: 'UNKNOWN',
      dataFreshnessStatus: 'INSUFFICIENT',
    };
    connections.push(conn);
  }
  return connections;
}

export const journeyService = {
  async createJourney(
    userId: string,
    input: {
      title?: string;
      journeyDate: string;
      activateImmediately?: boolean;
      allowDifferentStationTransfer?: boolean;
      allowSingleLeg?: boolean;
      legs: CreateLegInput[];
      connectionOverrides?: ConnectionOverrideInput[];
    },
  ): Promise<JourneyAggregate> {
    validateLegsChronology(input.legs, {
      allowStationChange: input.allowDifferentStationTransfer,
      allowSingleLeg: input.allowSingleLeg,
    });

    const now = new Date().toISOString();
    const journeyId = uuidv4();
    const firstLeg = input.legs[0];
    const lastLeg = input.legs[input.legs.length - 1];
    const defaultTitle = `${firstLeg.boardingStationCode.toUpperCase()} → ${lastLeg.destinationStationCode.toUpperCase()}`;

    const journey: Journey = {
      journeyId,
      userId,
      title: input.title?.trim() || defaultTitle,
      journeyDate: input.journeyDate,
      journeyStatus: input.activateImmediately ? 'ACTIVE' : 'UPCOMING',
      monitoringEnabled: Boolean(input.activateImmediately),
      totalLegs: input.legs.length,
      overallRisk: 'UNKNOWN',
      createdAt: now,
      updatedAt: now,
    };

    await journeyRepository.saveJourney(journey);

    const savedLegs: JourneyLeg[] = [];
    for (let i = 0; i < input.legs.length; i++) {
      const l = input.legs[i];
      if (l.initialDelayMinutes && l.initialDelayMinutes > 0) {
        setDevTrainSimulation(
          l.trainNumber.trim(),
          l.boardingDate,
          {
            delayMinutes: l.initialDelayMinutes,
            status: 'DELAYED',
          },
          journeyId,
        );
      }
      const snapshot = await trainProvider.getTrainRunningStatus({
        journeyId,
        trainNumber: l.trainNumber.trim(),
        boardingDate: l.boardingDate,
        scheduledDeparture: l.scheduledDeparture,
        scheduledArrival: l.scheduledArrival,
        defaultPlatform: l.platform,
      });

      const leg: JourneyLeg = {
        legId: uuidv4(),
        journeyId,
        legSequence: i + 1,
        trainNumber: l.trainNumber.trim(),
        trainName: l.trainName.trim(),
        boardingStationCode: l.boardingStationCode.toUpperCase().trim(),
        boardingStationName: l.boardingStationName.trim(),
        destinationStationCode: l.destinationStationCode.toUpperCase().trim(),
        destinationStationName: l.destinationStationName.trim(),
        boardingDate: l.boardingDate,
        scheduledDeparture: l.scheduledDeparture,
        scheduledArrival: l.scheduledArrival,
        estimatedDeparture: snapshot.estimatedDeparture,
        estimatedArrival: snapshot.estimatedArrival,
        predictedArrival: snapshot.estimatedArrival,
        platform: snapshot.platform ?? l.platform,
        pnr: l.pnr?.trim() || undefined,
        bookingStatus: l.bookingStatus,
        trainStatus: snapshot.status,
        delayMinutes: snapshot.delayMinutes,
        distanceKm: l.distanceKm,
        dataSource: snapshot.dataSource,
        isLiveVerified: snapshot.isLiveVerified,
        isStale: snapshot.isStale,
        lastUpdatedAt: snapshot.lastUpdatedAt,
      };
      await journeyRepository.saveLeg(leg);
      savedLegs.push(leg);
    }

    const connections = await buildConnectionsForLegs(
      journeyId,
      savedLegs,
      input.connectionOverrides,
    );
    for (const c of connections) {
      await journeyRepository.saveConnection(c);
    }

    const aggregate = await journeyRepository.getJourneyAggregate(journeyId);
    if (!aggregate) throw notFound('Journey could not be loaded after creation');
    return aggregate;
  },

  async listUserJourneys(userId: string): Promise<JourneyAggregate[]> {
    const journeys = await journeyRepository.listJourneysByUser(userId);
    const results: JourneyAggregate[] = [];
    for (const j of journeys) {
      const agg = await journeyRepository.getJourneyAggregate(j.journeyId);
      if (agg) results.push(agg);
    }
    return results;
  },

  async getUserJourney(userId: string, journeyId: string): Promise<JourneyAggregate> {
    const agg = await journeyRepository.getJourneyAggregate(journeyId);
    if (!agg) throw notFound('Journey not found', 'JOURNEY_NOT_FOUND');
    if (agg.journey.userId !== userId) {
      throw forbidden('You are not authorized to access this journey.', 'JOURNEY_FORBIDDEN');
    }
    return agg;
  },

  async updateJourney(
    userId: string,
    journeyId: string,
    updates: { title?: string; journeyDate?: string; journeyStatus?: JourneyStatus },
  ): Promise<JourneyAggregate> {
    const existing = await this.getUserJourney(userId, journeyId);
    await journeyRepository.updateJourney(userId, journeyId, {
      ...updates,
      ...(updates.journeyStatus === 'ACTIVE' ? { monitoringEnabled: true } : {}),
      ...(updates.journeyStatus === 'COMPLETED' || updates.journeyStatus === 'CANCELLED'
        ? { monitoringEnabled: false }
        : {}),
    });
    return this.getUserJourney(existing.journey.userId, journeyId);
  },

  async deleteJourney(userId: string, journeyId: string): Promise<void> {
    await this.getUserJourney(userId, journeyId);
    await journeyRepository.deleteJourney(userId, journeyId);
    clearJourneyDevTrainSimulations(journeyId);
  },

  async addLeg(userId: string, journeyId: string, legInput: CreateLegInput): Promise<JourneyAggregate> {
    const agg = await this.getUserJourney(userId, journeyId);
    const combinedInputs: CreateLegInput[] = [
      ...agg.legs.map((l) => ({
        trainNumber: l.trainNumber,
        trainName: l.trainName,
        boardingStationCode: l.boardingStationCode,
        boardingStationName: l.boardingStationName,
        destinationStationCode: l.destinationStationCode,
        destinationStationName: l.destinationStationName,
        boardingDate: l.boardingDate,
        scheduledDeparture: l.scheduledDeparture,
        scheduledArrival: l.scheduledArrival,
        platform: l.platform,
        pnr: l.pnr,
        bookingStatus: l.bookingStatus,
      })),
      legInput,
    ];
    validateLegsChronology(combinedInputs);

    const newLeg: JourneyLeg = {
      legId: uuidv4(),
      journeyId,
      legSequence: agg.legs.length + 1,
      trainNumber: legInput.trainNumber.trim(),
      trainName: legInput.trainName.trim(),
      boardingStationCode: legInput.boardingStationCode.toUpperCase().trim(),
      boardingStationName: legInput.boardingStationName.trim(),
      destinationStationCode: legInput.destinationStationCode.toUpperCase().trim(),
      destinationStationName: legInput.destinationStationName.trim(),
      boardingDate: legInput.boardingDate,
      scheduledDeparture: legInput.scheduledDeparture,
      scheduledArrival: legInput.scheduledArrival,
      platform: legInput.platform,
      pnr: legInput.pnr,
      bookingStatus: legInput.bookingStatus,
      trainStatus: 'UNKNOWN',
      delayMinutes: 0,
      dataSource: 'MOCK_PROVIDER',
      isLiveVerified: false,
      isStale: false,
      lastUpdatedAt: new Date().toISOString(),
    };

    await journeyRepository.saveLeg(newLeg);
    const updatedLegs = [...agg.legs, newLeg];

    await journeyRepository.deleteConnectionsForJourney(journeyId);
    const connections = await buildConnectionsForLegs(journeyId, updatedLegs);
    for (const c of connections) {
      await journeyRepository.saveConnection(c);
    }

    await journeyRepository.updateJourney(userId, journeyId, {
      totalLegs: updatedLegs.length,
    });

    return this.getUserJourney(userId, journeyId);
  },

  async updateLeg(
    userId: string,
    journeyId: string,
    legId: string,
    updates: Partial<CreateLegInput>,
  ): Promise<JourneyAggregate> {
    const agg = await this.getUserJourney(userId, journeyId);
    const idx = agg.legs.findIndex((l) => l.legId === legId);
    if (idx === -1) throw notFound('Journey leg not found', 'LEG_NOT_FOUND');

    const updatedLegs = agg.legs.map((l, i) =>
      i === idx
        ? {
            ...l,
            ...updates,
            boardingStationCode: (updates.boardingStationCode ?? l.boardingStationCode).toUpperCase(),
            destinationStationCode: (
              updates.destinationStationCode ?? l.destinationStationCode
            ).toUpperCase(),
          }
        : l,
    );

    validateLegsChronology(
      updatedLegs.map((l) => ({
        trainNumber: l.trainNumber,
        trainName: l.trainName,
        boardingStationCode: l.boardingStationCode,
        boardingStationName: l.boardingStationName,
        destinationStationCode: l.destinationStationCode,
        destinationStationName: l.destinationStationName,
        boardingDate: l.boardingDate,
        scheduledDeparture: l.scheduledDeparture,
        scheduledArrival: l.scheduledArrival,
        platform: l.platform,
        pnr: l.pnr,
        bookingStatus: l.bookingStatus,
      })),
    );

    await journeyRepository.saveLeg(updatedLegs[idx]);
    await journeyRepository.deleteConnectionsForJourney(journeyId);
    const connections = await buildConnectionsForLegs(journeyId, updatedLegs);
    for (const c of connections) {
      await journeyRepository.saveConnection(c);
    }
    return this.getUserJourney(userId, journeyId);
  },

  async removeLeg(userId: string, journeyId: string, legId: string): Promise<JourneyAggregate> {
    const agg = await this.getUserJourney(userId, journeyId);
    if (agg.legs.length <= 2) {
      throw badRequest(
        'Cannot remove leg: a multi-leg journey must contain at least 2 legs.',
        'MIN_TWO_LEGS_REQUIRED',
      );
    }

    const target = agg.legs.find((l) => l.legId === legId);
    if (!target) throw notFound('Journey leg not found', 'LEG_NOT_FOUND');

    for (const l of agg.legs) {
      await journeyRepository.deleteLeg(journeyId, l.legSequence, l.legId);
    }

    const remaining = agg.legs
      .filter((l) => l.legId !== legId)
      .map((l, idx) => ({ ...l, legSequence: idx + 1 }));

    for (const l of remaining) {
      await journeyRepository.saveLeg(l);
    }

    await journeyRepository.deleteConnectionsForJourney(journeyId);
    const connections = await buildConnectionsForLegs(journeyId, remaining);
    for (const c of connections) {
      await journeyRepository.saveConnection(c);
    }

    await journeyRepository.updateJourney(userId, journeyId, {
      totalLegs: remaining.length,
    });
    return this.getUserJourney(userId, journeyId);
  },
};
