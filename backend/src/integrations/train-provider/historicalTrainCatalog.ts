import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';

import { env } from '../../config/env';
import { TrainSchedule, TrainStop } from '../../types/domain';

interface HistoricalScheduleRow {
  train_number: string;
  train_name: string;
  station_sequence: number;
  station_code: string;
  station_name: string;
  scheduled_arrival: string;
  scheduled_departure: string;
  distance_km: number;
  route_quality: string;
  is_first_recorded_stop: boolean;
  is_last_recorded_stop: boolean;
}

const TABLE_NAME =
  process.env.HISTORICAL_SCHEDULE_TABLE ||
  'FogMode_TrainSchedules';

let documentClient: DynamoDBDocumentClient | undefined;

export function isHistoricalCatalogEnabled(): boolean {
  return (
    !env.isTest &&
    env.dynamoDbMode === 'aws' &&
    process.env.HISTORICAL_CATALOG_ENABLED === 'true'
  );
}

function getClient(): DynamoDBDocumentClient {
  if (documentClient) {
    return documentClient;
  }

  const endpoint = env.dynamoDbEndpoint || undefined;

  const isLocal = endpoint
    ? ['localhost', '127.0.0.1', '[::1]'].includes(
        new URL(endpoint).hostname,
      )
    : false;

  const client = new DynamoDBClient({
    region: process.env.AWS_REGION || 'ap-south-1',
    ...(endpoint ? { endpoint } : {}),
    ...(isLocal
      ? {
          credentials: {
            accessKeyId: 'local',
            secretAccessKey: 'local',
          },
        }
      : {}),
  });

  documentClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  });

  return documentClient;
}

function normalizeClock(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const match = value.trim().match(
    /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/,
  );

  if (!match) {
    return null;
  }

  // Existing train routes expect HH:mm.
  // Reject non-zero seconds rather than silently truncate.
  if (match[3] && match[3] !== '00') {
    return null;
  }

  return `${match[1]}:${match[2]}`;
}

function clockMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);

  return hours * 60 + minutes;
}

function buildSchedule(
  rows: HistoricalScheduleRow[],
): TrainSchedule | null {
  if (rows.length < 2) {
    return null;
  }

  const sorted = [...rows].sort(
    (a, b) =>
      Number(a.station_sequence) -
      Number(b.station_sequence),
  );

  if (
    sorted.some(
      (row) => row.route_quality !== 'PASSED_CHECKS',
    )
  ) {
    return null;
  }

  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (
    !first.is_first_recorded_stop ||
    !last.is_last_recorded_stop
  ) {
    return null;
  }

  const stationCodes = new Set<string>();

  const stops: TrainStop[] = [];

  let dayOffset = 0;
  let previousClock: number | null = null;
  let previousDistance = -1;
  let previousSequence = -1;

  for (let index = 0; index < sorted.length; index++) {
    const row = sorted[index];

    const sequence = Number(row.station_sequence);
    const distance = Number(row.distance_km);

    const stationCode = String(
      row.station_code || '',
    ).trim().toUpperCase();

    const stationName = String(
      row.station_name || '',
    ).trim();

    if (
      !stationCode ||
      !stationName ||
      stationCodes.has(stationCode) ||
      !Number.isInteger(sequence) ||
      sequence <= previousSequence ||
      !Number.isFinite(distance) ||
      distance < 0 ||
      distance < previousDistance ||
      row.train_number !== first.train_number
    ) {
      return null;
    }

    const isFirst = index === 0;
    const isLast = index === sorted.length - 1;

    const arrival = isFirst
      ? null
      : normalizeClock(row.scheduled_arrival);

    const departure = isLast
      ? null
      : normalizeClock(row.scheduled_departure);

    if (
      (!isFirst && arrival === null) ||
      (!isLast && departure === null)
    ) {
      return null;
    }

    const referenceClock = arrival || departure;

    if (!referenceClock) {
      return null;
    }

    const currentClock = clockMinutes(referenceClock);

    if (
      previousClock !== null &&
      currentClock < previousClock
    ) {
      dayOffset++;
    }

    // Existing TrainStop supports one dayOffset per stop.
    // Reject stops whose dwell crosses midnight.
    if (
      arrival &&
      departure &&
      clockMinutes(departure) < clockMinutes(arrival)
    ) {
      return null;
    }

    stops.push({
      stationCode,
      stationName,
      dayOffset,
      scheduledArrival: arrival,
      scheduledDeparture: departure,
      distanceKm: distance,
    });

    stationCodes.add(stationCode);

    previousClock = clockMinutes(
      departure || referenceClock,
    );

    previousDistance = distance;
    previousSequence = sequence;
  }

  return {
    trainNumber: first.train_number,
    trainName: first.train_name,
    sourceStation: stops[0].stationCode,
    destinationStation: stops[stops.length - 1].stationCode,
    stationSequence: stops,
    dataSource: 'HISTORICAL_TIMETABLE',
    isLiveVerified: false,
    lastUpdated: '2017-12-22T00:00:00+05:30',
  };
}

async function queryStationRows(
  stationCode: string,
): Promise<HistoricalScheduleRow[]> {
  const code = stationCode.trim().toUpperCase();

  if (!/^[A-Z0-9]{1,10}$/.test(code)) {
    return [];
  }

  const rows: HistoricalScheduleRow[] = [];

  let lastKey: Record<string, any> | undefined;

  do {
    const result = await getClient().send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'StationDepartureIndex',
        KeyConditionExpression: '#station = :station',
        ExpressionAttributeNames: {
          '#station': 'station_code',
        },
        ExpressionAttributeValues: {
          ':station': code,
        },
        ScanIndexForward: true,
        ExclusiveStartKey: lastKey,
      }),
    );

    rows.push(
      ...(result.Items || []) as HistoricalScheduleRow[],
    );

    lastKey = result.LastEvaluatedKey;

  } while (
    lastKey &&
    Object.keys(lastKey).length > 0
  );

  return rows;
}

export const historicalTrainCatalog = {
  async findTrainsBetweenStations(params: {
    originStationCode: string;
    destinationStationCode: string;
  }): Promise<TrainSchedule[]> {
    if (!isHistoricalCatalogEnabled()) {
      return [];
    }

    const origin =
      params.originStationCode.trim().toUpperCase();

    const destination =
      params.destinationStationCode.trim().toUpperCase();

    if (!origin || !destination || origin === destination) {
      return [];
    }

    const [originRows, destinationRows] =
      await Promise.all([
        queryStationRows(origin),
        queryStationRows(destination),
      ]);

    const destinationsByTrain =
      new Map<string, HistoricalScheduleRow[]>();

    for (const row of destinationRows) {
      if (
        row.route_quality !== 'PASSED_CHECKS' ||
        row.is_first_recorded_stop ||
        !normalizeClock(row.scheduled_arrival)
      ) {
        continue;
      }

      const existing =
        destinationsByTrain.get(row.train_number) || [];

      existing.push(row);

      destinationsByTrain.set(
        row.train_number,
        existing,
      );
    }

    const candidateNumbers = new Set<string>();

    for (const row of originRows) {
      if (
        row.route_quality !== 'PASSED_CHECKS' ||
        row.is_last_recorded_stop ||
        !normalizeClock(row.scheduled_departure)
      ) {
        continue;
      }

      const destinationStops =
        destinationsByTrain.get(row.train_number) || [];

      const validDirection = destinationStops.some(
        (stop) =>
          Number(stop.station_sequence) >
          Number(row.station_sequence),
      );

      if (validDirection) {
        candidateNumbers.add(row.train_number);
      }
    }

    const numbers = Array.from(candidateNumbers);
    const schedules: TrainSchedule[] = [];

    // Limit concurrent DynamoDB queries.
    const batchSize = 8;

    for (
      let index = 0;
      index < numbers.length;
      index += batchSize
    ) {
      const batch = numbers.slice(
        index,
        index + batchSize,
      );

      const results = await Promise.all(
        batch.map((number) =>
          historicalTrainCatalog.getTrainSchedule(number),
        ),
      );

      for (const schedule of results) {
        if (!schedule) {
          continue;
        }

        const originIndex =
          schedule.stationSequence.findIndex(
            (stop) => stop.stationCode === origin,
          );

        const destinationIndex =
          schedule.stationSequence.findIndex(
            (stop) => stop.stationCode === destination,
          );

        if (
          originIndex < 0 ||
          destinationIndex <= originIndex
        ) {
          continue;
        }

        if (
          !schedule.stationSequence[originIndex]
            .scheduledDeparture ||
          !schedule.stationSequence[destinationIndex]
            .scheduledArrival
        ) {
          continue;
        }

        schedules.push(schedule);
      }
    }

    return schedules;
  },

  async getTrainSchedule(
    trainNumber: string,
  ): Promise<TrainSchedule | null> {
    if (!isHistoricalCatalogEnabled()) {
      return null;
    }

    const number = trainNumber.trim();

    if (!/^\d{1,6}$/.test(number)) {
      return null;
    }

    const rows: HistoricalScheduleRow[] = [];

    let lastKey: Record<string, any> | undefined;

    do {
      const result = await getClient().send(
        new QueryCommand({
          TableName: TABLE_NAME,
          KeyConditionExpression: '#train = :train',
          ExpressionAttributeNames: {
            '#train': 'train_number',
          },
          ExpressionAttributeValues: {
            ':train': number,
          },
          ScanIndexForward: true,
          ConsistentRead: true,
          ExclusiveStartKey: lastKey,
        }),
      );

      rows.push(
        ...(result.Items || []) as HistoricalScheduleRow[],
      );

      lastKey = result.LastEvaluatedKey;

    } while (
      lastKey &&
      Object.keys(lastKey).length > 0
    );

    return buildSchedule(rows);
  },
};
