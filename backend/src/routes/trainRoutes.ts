import { Router } from 'express';
import { trainProvider } from '../integrations/train-provider/trainProvider';
import { validateLegConnections } from '../services/journey/journeyService';
import { badRequest, notFound } from '../utils/errors';
import { addMinutes, diffMinutes } from '../utils/geo';
import { ValidateConnectionsSchema } from '../validators/schemas';

export const trainRouter = Router();

function buildStopIso(boardingDate: string, hhmm: string, dayOffset: number): string {
  const baseMs = new Date(`${boardingDate}T00:00:00.000Z`).getTime() + dayOffset * 86400000;
  const dateStr = new Date(baseMs).toISOString().slice(0, 10);
  return new Date(`${dateStr}T${hhmm}:00+05:30`).toISOString();
}

function formatIstTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

function todayIst(): string {
  return new Date(Date.now() + 330 * 60000)
    .toISOString()
    .slice(0, 10);
}

trainRouter.get('/stations/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '');
    const stations = await trainProvider.searchStations(q);
    res.json({ success: true, data: stations });
  } catch (err) {
    next(err);
  }
});

trainRouter.get('/trains/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '');
    const trains = await trainProvider.searchTrains(q);
    const enriched = trains.map((t) => {
      const first = t.stationSequence[0];
      const last = t.stationSequence[t.stationSequence.length - 1];
      const depHhmm = first?.scheduledDeparture || '06:00';
      const arrHhmm = last?.scheduledArrival || '12:00';
      const today = todayIst();
      const depIso = buildStopIso(today, depHhmm, first?.dayOffset ?? 0);
      const arrIso = buildStopIso(today, arrHhmm, last?.dayOffset ?? 0);
      const durationMinutes = Math.max(0, diffMinutes(arrIso, depIso));
      const distanceKm = Math.max(0, (last?.distanceKm ?? 0) - (first?.distanceKm ?? 0));
      return {
        ...t,
        summary: {
          boardingStationCode: first?.stationCode || t.sourceStation,
          boardingStationName: first?.stationName || t.sourceStation,
          destinationStationCode: last?.stationCode || t.destinationStation,
          destinationStationName: last?.stationName || t.destinationStation,
          scheduledDepartureTime: depHhmm,
          scheduledArrivalTime: arrHhmm,
          durationMinutes,
          distanceKm,
          stopsCount: t.stationSequence.length,
        },
      };
    });
    res.json({ success: true, data: enriched });
  } catch (err) {
    next(err);
  }
});

trainRouter.post('/trains/validate-connections', async (req, res, next) => {
  try {
    const body = ValidateConnectionsSchema.parse(req.body);
    const result = validateLegConnections(body.legs, {
      allowStationChange: body.allowDifferentStationTransfer,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

trainRouter.get('/trains/:trainNumber', async (req, res, next) => {
  try {
    const schedule = await trainProvider.getTrainSchedule(String(req.params.trainNumber));
    if (!schedule) {
      throw notFound('Train not found in catalog', 'TRAIN_NOT_FOUND');
    }
    res.json({ success: true, data: schedule });
  } catch (err) {
    next(err);
  }
});

trainRouter.get('/trains/:trainNumber/details', async (req, res, next) => {
  try {
    const trainNumber = String(req.params.trainNumber);
    const schedule = await trainProvider.getTrainSchedule(trainNumber);
    if (!schedule || schedule.stationSequence.length < 2) {
      throw notFound('Train schedule not found', 'TRAIN_NOT_FOUND');
    }

    const boardingDate = String(req.query.date || todayIst());
    const boardingCode = String(
      req.query.boarding || schedule.stationSequence[0].stationCode,
    ).toUpperCase();
    const destCode = String(
      req.query.destination ||
        schedule.stationSequence[schedule.stationSequence.length - 1].stationCode,
    ).toUpperCase();

    const boardingIdx = schedule.stationSequence.findIndex(
      (s) => s.stationCode.toUpperCase() === boardingCode,
    );
    const destIdx = schedule.stationSequence.findIndex(
      (s) => s.stationCode.toUpperCase() === destCode,
    );

    if (boardingIdx < 0 || destIdx < 0 || destIdx <= boardingIdx) {
      throw badRequest(
        'Destination station must appear after boarding station on this train route.',
        'INVALID_STOP_PAIR',
      );
    }

    const boardingStop = schedule.stationSequence[boardingIdx];
    const destStop = schedule.stationSequence[destIdx];

    const depHhmm =
      boardingStop.scheduledDeparture || boardingStop.scheduledArrival || '06:00';
    const arrHhmm = destStop.scheduledArrival || destStop.scheduledDeparture || '12:00';

    const scheduledDepartureIso = buildStopIso(boardingDate, depHhmm, 0);
    const daySpan = Math.max(0, destStop.dayOffset - boardingStop.dayOffset);
    let scheduledArrivalIso = buildStopIso(boardingDate, arrHhmm, daySpan);
    if (new Date(scheduledArrivalIso).getTime() <= new Date(scheduledDepartureIso).getTime()) {
      scheduledArrivalIso = buildStopIso(boardingDate, arrHhmm, daySpan + 1);
    }

    const liveSnapshot = await trainProvider.getTrainRunningStatus({
      trainNumber,
      boardingDate,
      scheduledDeparture: scheduledDepartureIso,
      scheduledArrival: scheduledArrivalIso,
      defaultPlatform: boardingStop.platform,
    });

    const delayOverrideRaw = req.query.delayMinutes;
    const delayMinutes =
      delayOverrideRaw !== undefined && delayOverrideRaw !== ''
        ? Math.max(0, Number(delayOverrideRaw) || 0)
        : liveSnapshot.delayMinutes;

    const newArrivalIso = addMinutes(scheduledArrivalIso, delayMinutes);
    const scheduledDurationMinutes = Math.max(
      1,
      diffMinutes(scheduledArrivalIso, scheduledDepartureIso),
    );
    const estimatedDurationMinutes = scheduledDurationMinutes + delayMinutes;
    const distanceKm = Math.max(0, destStop.distanceKm - boardingStop.distanceKm);

    res.json({
      success: true,
      data: {
        trainNumber: schedule.trainNumber,
        trainName: schedule.trainName,
        dataSource: schedule.dataSource,
        boardingDate,
        boardingStop,
        destinationStop: destStop,
        scheduledDeparture: scheduledDepartureIso,
        scheduledArrival: scheduledArrivalIso,
        scheduledDepartureTime: formatIstTime(scheduledDepartureIso),
        scheduledArrivalTime: formatIstTime(scheduledArrivalIso),
        delayMinutes,
        trainStatus: delayMinutes > 5 ? 'DELAYED' : liveSnapshot.status,
        estimatedArrival: newArrivalIso,
        newArrivalTime: formatIstTime(newArrivalIso),
        scheduledDurationMinutes,
        estimatedDurationMinutes,
        distanceKm,
        stationSequence: schedule.stationSequence,
      },
    });
  } catch (err) {
    next(err);
  }
});

trainRouter.get('/trains/:trainNumber/status', async (req, res, next) => {
  try {
    const trainNumber = String(req.params.trainNumber);
    const boardingDate = String(req.query.date || todayIst());
    const schedule = await trainProvider.getTrainSchedule(trainNumber);
    const first = schedule?.stationSequence[0];
    const last = schedule?.stationSequence[schedule.stationSequence.length - 1];
    const scheduledDeparture = buildStopIso(
  boardingDate,
  first?.scheduledDeparture || '06:00',
  0,
);

let scheduledArrival = buildStopIso(
  boardingDate,
  last?.scheduledArrival || '12:00',
  Math.max(0, (last?.dayOffset ?? 0) - (first?.dayOffset ?? 0)),
);

if (
  new Date(scheduledArrival).getTime() <=
  new Date(scheduledDeparture).getTime()
) {
  scheduledArrival = new Date(
    new Date(scheduledArrival).getTime() + 86400000
  ).toISOString();
}

    const status = await trainProvider.getTrainRunningStatus({
      trainNumber,
      boardingDate,
      scheduledDeparture,
      scheduledArrival,
      defaultPlatform: first?.platform,
    });
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});
