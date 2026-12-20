import { v4 as uuidv4 } from 'uuid';
import { googleMapsProvider } from '../../integrations/google-maps/googleMapsProvider';
import { mlProvider } from '../../integrations/ml-provider/mlProvider';
import { trainProvider } from '../../integrations/train-provider/trainProvider';
import { journeyRepository } from '../../repositories/journeyRepository';
import {
  AlternativeOption,
  Connection,
  JourneyLeg,
  PassengerLocation,
  RiskLevel,
} from '../../types/domain';
import { addMinutes, diffMinutes } from '../../utils/geo';

export const alternativeService = {
  async generateAndRankAlternatives(params: {
    journeyId: string;
    connection: Connection;
    previousLeg: JourneyLeg;
    nextLeg: JourneyLeg;
    riskLevel: RiskLevel;
    passengerLocation?: PassengerLocation;
  }): Promise<AlternativeOption[]> {
    const { journeyId, connection, previousLeg, nextLeg, riskLevel, passengerLocation } = params;
    const nowIso = new Date().toISOString();
    const candidates: AlternativeOption[] = [];

    const arrivalStation = await trainProvider.getStation(connection.arrivalStationCode);
    const departureStation = await trainProvider.getStation(connection.departureStationCode);
    const nextSchedule = await trainProvider.getTrainSchedule(nextLeg.trainNumber);
    const hasCoords = (st: { latitude: number; longitude: number } | null | undefined) =>
      Boolean(st && (st.latitude !== 0 || st.longitude !== 0));

    const arrivalEstimate =
      previousLeg.predictedArrival ||
      previousLeg.estimatedArrival ||
      previousLeg.scheduledArrival;

    const arrivalEstimateMs = Date.parse(arrivalEstimate);

    const effectiveArrivalIso = new Date(
      Math.max(
        Date.now(),
        Number.isFinite(arrivalEstimateMs)
          ? arrivalEstimateMs
          : Date.now(),
      ),
    ).toISOString();

    const canVerifyConnectingTrain =
      nextLeg.isLiveVerified === true &&
      !nextLeg.isStale &&
      nextLeg.trainStatus !== 'CANCELLED' &&
      nextLeg.trainStatus !== 'UNKNOWN' &&
      nextLeg.trainStatus !== 'STALE' &&
      nextLeg.trainStatus !== 'ARRIVED';

    // 1. Taxi / Road transport: either to different departure station OR to subsequent stop of nextLeg
    let taxiTargetStationCode = connection.departureStationCode;
    let taxiTargetStationName = connection.departureStationName;
    let taxiTargetDepartureIso = nextLeg.scheduledDeparture;

    // If same station transfer or already missed at connecting station, check next downstream stop of nextLeg
    const nextStopCandidate = (() => {
      if (
        !nextSchedule ||
        !canVerifyConnectingTrain ||
        nextSchedule.dataSource === 'HISTORICAL_TIMETABLE'
      ) {
        return null;
      }
      const idx = nextSchedule.stationSequence.findIndex(
        (s) => s.stationCode.toUpperCase() === nextLeg.boardingStationCode.toUpperCase(),
      );
      if (idx >= 0 && idx + 1 < nextSchedule.stationSequence.length) {
        const downstream = nextSchedule.stationSequence[idx + 1];
        const destinationIdx =
          nextSchedule.stationSequence.findIndex(
            (stop) =>
              stop.stationCode.toUpperCase() ===
              nextLeg.destinationStationCode.toUpperCase(),
          );

        if (
          destinationIdx > idx + 1 &&
          downstream.scheduledDeparture
        ) {
          return downstream;
        }
      }
      return null;
    })();

    if (connection.requiresStationChange && hasCoords(arrivalStation) && hasCoords(departureStation) && arrivalStation && departureStation) {
      const road = await googleMapsProvider.getRouteEstimate({
        originLat: arrivalStation.latitude,
        originLng: arrivalStation.longitude,
        destLat: departureStation.latitude,
        destLng: departureStation.longitude,
        mode: 'DRIVING',
      });
      const etaAtStation = addMinutes(effectiveArrivalIso, road.durationMinutes + 10);
      const margin = diffMinutes(taxiTargetDepartureIso, etaAtStation);
      const feasible = margin >= 10 ? 'FEASIBLE' : margin >= 0 ? 'TIGHT' : 'NOT_FEASIBLE';

      if (feasible !== 'NOT_FEASIBLE') {
        candidates.push({
          alternativeId: uuidv4(),
          journeyId,
          connectionId: connection.connectionId,
          alternativeType: 'TAXI',
          title: `Direct Cab: ${arrivalStation.stationCode} → ${departureStation.stationCode}`,
          summary: `Road transfer (~${road.distanceKm} km, ~${road.durationMinutes} min) to reach ${departureStation.stationName} before train ${nextLeg.trainNumber} departs.`,
          originStationCode: arrivalStation.stationCode,
          originName: arrivalStation.stationName,
          destinationStationCode: departureStation.stationCode,
          destinationName: departureStation.stationName,
          estimatedDeparture: addMinutes(effectiveArrivalIso, 10),
          estimatedArrival: etaAtStation,
          estimatedDurationMinutes: road.durationMinutes + 10,
          distanceKm: road.distanceKm,
          estimatedCostInr: Math.max(250, Math.round(road.distanceKm * 22)),
          transferCount: 0,
          feasibilityStatus: feasible,
          confidenceScore: road.isMockData ? 0.65 : 0.85,
          rankScore: 0,
          provider: road.provider,
          isMockData: road.isMockData,
          metadata: {
            polylinePoints: road.polylinePoints,
            steps: road.steps,
          },
          createdAt: nowIso,
        });
      }

      const transit = await googleMapsProvider.getRouteEstimate({
        originLat: arrivalStation.latitude,
        originLng: arrivalStation.longitude,
        destLat: departureStation.latitude,
        destLng: departureStation.longitude,
        mode: 'TRANSIT',
      });
      const transitEta = addMinutes(effectiveArrivalIso, transit.durationMinutes + 12);
      const transitMargin = diffMinutes(taxiTargetDepartureIso, transitEta);
      if (transitMargin >= 0) {
        candidates.push({
          alternativeId: uuidv4(),
          journeyId,
          connectionId: connection.connectionId,
          alternativeType: 'PUBLIC_TRANSIT',
          title: `Metro / Bus Transit: ${arrivalStation.stationCode} → ${departureStation.stationCode}`,
          summary: `Public transit transfer (~${transit.distanceKm} km, ~${transit.durationMinutes} min).`,
          originStationCode: arrivalStation.stationCode,
          originName: arrivalStation.stationName,
          destinationStationCode: departureStation.stationCode,
          destinationName: departureStation.stationName,
          estimatedDeparture: addMinutes(effectiveArrivalIso, 12),
          estimatedArrival: transitEta,
          estimatedDurationMinutes: transit.durationMinutes + 12,
          distanceKm: transit.distanceKm,
          estimatedCostInr: 60,
          transferCount: 1,
          feasibilityStatus: transitMargin >= 10 ? 'FEASIBLE' : 'TIGHT',
          confidenceScore: transit.isMockData ? 0.6 : 0.8,
          rankScore: 0,
          provider: transit.provider,
          isMockData: transit.isMockData,
          metadata: {
            polylinePoints: transit.polylinePoints,
            steps: transit.steps,
          },
          createdAt: nowIso,
        });
      }
    }

    // 2. Catch same connecting train at subsequent stop (if stops downstream & road travel can beat it)
    if (nextStopCandidate && hasCoords(arrivalStation) && arrivalStation) {
      const downstreamStation = await trainProvider.getStation(nextStopCandidate.stationCode);
      if (hasCoords(downstreamStation) && downstreamStation && nextStopCandidate.scheduledDeparture) {
        const originLat = passengerLocation?.latitude ?? arrivalStation.latitude;
        const originLng = passengerLocation?.longitude ?? arrivalStation.longitude;

        const roadToNext = await googleMapsProvider.getRouteEstimate({
          originLat,
          originLng,
          destLat: downstreamStation.latitude,
          destLng: downstreamStation.longitude,
          mode: 'DRIVING',
        });

        const boardingStop =
          nextSchedule?.stationSequence.find(
            (stop) =>
              stop.stationCode.toUpperCase() ===
              nextLeg.boardingStationCode.toUpperCase(),
          );

        const daySpan = Math.max(
          0,
          nextStopCandidate.dayOffset -
            (boardingStop?.dayOffset ?? 0),
        );

        const baseDate = new Date(
          Date.parse(
            `${nextLeg.boardingDate}T00:00:00.000Z`,
          ) + daySpan * 86400000,
        ).toISOString().slice(0, 10);

        const downstreamDepIso = new Date(
          `${baseDate}T${nextStopCandidate.scheduledDeparture}:00+05:30`,
        ).toISOString();
        const passengerReachIso = addMinutes(effectiveArrivalIso, roadToNext.durationMinutes + 15);
        const catchMargin = diffMinutes(downstreamDepIso, passengerReachIso);

        if (catchMargin >= 5) {
          candidates.push({
            alternativeId: uuidv4(),
            journeyId,
            connectionId: connection.connectionId,
            alternativeType: 'SUBSEQUENT_STATION_CATCH',
            title: `Intercept Train ${nextLeg.trainNumber} at ${downstreamStation.stationName} (${downstreamStation.stationCode})`,
            summary: `Road transfer (~${roadToNext.distanceKm} km, ~${roadToNext.durationMinutes} min) to catch the same train at its next scheduled stop with ~${catchMargin} min buffer.`,
            originStationCode: arrivalStation.stationCode,
            originName: arrivalStation.stationName,
            destinationStationCode: downstreamStation.stationCode,
            destinationName: downstreamStation.stationName,
            estimatedDeparture: addMinutes(effectiveArrivalIso, 15),
            estimatedArrival: passengerReachIso,
            estimatedDurationMinutes: roadToNext.durationMinutes + 15,
            distanceKm: roadToNext.distanceKm,
            estimatedCostInr: Math.max(400, Math.round(roadToNext.distanceKm * 20)),
            transferCount: 0,
            feasibilityStatus: catchMargin >= 20 ? 'FEASIBLE' : 'TIGHT',
            confidenceScore: roadToNext.isMockData ? 0.62 : 0.8,
            rankScore: 0,
            provider: roadToNext.provider,
            isMockData: roadToNext.isMockData,
            metadata: {
              trainNumber: nextLeg.trainNumber,
              trainName: nextLeg.trainName,
              boardingCaveat:
                'Important: Verify Indian Railways boarding-point rules and ticket validity with the TTE/IRCTC before boarding at a subsequent station.',
              polylinePoints: roadToNext.polylinePoints,
              steps: roadToNext.steps,
            },
            createdAt: nowIso,
          });
        }
      }
    }

    // 3. Public Transit / Direct Taxi to final destination of nextLeg if short corridor (< 220 km)
    if (hasCoords(arrivalStation) && arrivalStation) {
      const nextDestStation = await trainProvider.getStation(nextLeg.destinationStationCode);
      if (hasCoords(nextDestStation) && nextDestStation) {
        const roadToDest = await googleMapsProvider.getRouteEstimate({
          originLat: arrivalStation.latitude,
          originLng: arrivalStation.longitude,
          destLat: nextDestStation.latitude,
          destLng: nextDestStation.longitude,
          mode: 'TRANSIT',
        });
        if (roadToDest.distanceKm <= 220) {
          candidates.push({
            alternativeId: uuidv4(),
            journeyId,
            connectionId: connection.connectionId,
            alternativeType: 'PUBLIC_TRANSIT',
            title: `Intercity Bus / Road Transit to ${nextDestStation.stationName}`,
            summary: `Skip missed train leg and take intercity bus/transit directly to ${nextDestStation.stationCode} (~${roadToDest.distanceKm} km, ~${roadToDest.durationMinutes} min).`,
            originStationCode: arrivalStation.stationCode,
            originName: arrivalStation.stationName,
            destinationStationCode: nextDestStation.stationCode,
            destinationName: nextDestStation.stationName,
            estimatedDeparture: addMinutes(effectiveArrivalIso, 20),
            estimatedArrival: addMinutes(effectiveArrivalIso, roadToDest.durationMinutes + 20),
            estimatedDurationMinutes: roadToDest.durationMinutes + 20,
            distanceKm: roadToDest.distanceKm,
            estimatedCostInr: Math.max(150, Math.round(roadToDest.distanceKm * 2.5)),
            transferCount: 1,
            feasibilityStatus: 'FEASIBLE',
            confidenceScore: 0.72,
            rankScore: 0,
            provider: roadToDest.provider,
            isMockData: roadToDest.isMockData,
            metadata: {
              polylinePoints: roadToDest.polylinePoints,
              steps: roadToDest.steps,
            },
            createdAt: nowIso,
          });
        }
      }
    }

    // 4. Alternative trains departing from connection station.
    const effectiveArrivalMs = Date.parse(effectiveArrivalIso);

    const earliestRailDepartureIso = addMinutes(
      new Date(
        Math.max(
          Date.now(),
          Number.isFinite(effectiveArrivalMs)
            ? effectiveArrivalMs
            : Date.now(),
        ),
      ).toISOString(),
      connection.minimumRequiredTransferMinutes,
    );

    const altTrains = await trainProvider.findAlternativeTrainsBetween({
      originStationCode: connection.departureStationCode,
      destinationStationCode: nextLeg.destinationStationCode,
      earliestDepartureIso: earliestRailDepartureIso,
    });

    let historicalAlternativeCount = 0;

    for (const tr of altTrains) {
      if (tr.trainNumber === nextLeg.trainNumber) continue;

      const isHistorical =
        tr.dataSource === 'HISTORICAL_TIMETABLE';

      if (
        isHistorical &&
        (
          connection.requiresStationChange ||
          connection.arrivalStationCode.toUpperCase() !==
            connection.departureStationCode.toUpperCase()
        )
      ) {
        // Historical rail candidates cannot establish
        // cross-station transfer feasibility.
        continue;
      }

      const durationMin = diffMinutes(
        tr.scheduledArrival,
        tr.scheduledDeparture,
      );

      if (!Number.isFinite(durationMin) || durationMin <= 0) {
        continue;
      }

      if (isHistorical) {
        if (historicalAlternativeCount >= 5) continue;
        historicalAlternativeCount++;
      }

      const departureIst = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(tr.scheduledDeparture));
      candidates.push({
        alternativeId: uuidv4(),
        journeyId,
        connectionId: connection.connectionId,
        alternativeType: 'ALTERNATIVE_TRAIN',
        title: `Train ${tr.trainNumber} — ${tr.trainName}`,
        summary: isHistorical
          ? `Historical timetable candidate from ${tr.departureStationCode} to ${tr.destinationStationCode}, nominal departure ${departureIst} IST. Current operation and availability are not verified.`
          : `Unverified alternative rail service from ${tr.departureStationCode} to ${tr.destinationStationCode}, departing ${departureIst} IST.`,
        originStationCode: tr.departureStationCode,
        originName: connection.departureStationName,
        destinationStationCode: tr.destinationStationCode,
        destinationName: nextLeg.destinationStationName,
        estimatedDeparture: tr.scheduledDeparture,
        estimatedArrival: tr.scheduledArrival,
        estimatedDurationMinutes: durationMin,
        transferCount: 0,
        feasibilityStatus: 'UNVERIFIED',
        confidenceScore: isHistorical ? 0 : 0.75,
        rankScore: 0,
        provider: tr.dataSource,
        isMockData: tr.isMockData,
        metadata: {
          trainNumber: tr.trainNumber,
          trainName: tr.trainName,
          seatAvailabilityNote: isHistorical
            ? 'Historical 2017 timetable only. Current schedule, operating days, cancellations, platforms and seat availability are NOT verified. Check IRCTC/NTES before travelling.'
            : 'Seat availability is NOT verified by a live railway booking provider. Check IRCTC/NTES before travelling.',
          bookingUrl: `https://www.irctc.co.in/nget/train-search`,
        },
        createdAt: nowIso,
      });
    }

    for (const candidate of candidates) {
      if (
        candidate.isMockData ||
        candidate.alternativeType !== 'ALTERNATIVE_TRAIN'
      ) {
        candidate.feasibilityStatus = 'UNVERIFIED';
        candidate.confidenceScore = 0;

        candidate.summary +=
          ' Advisory estimate only. Actual transport availability and connection feasibility are not verified.';
      }
    }

    if (candidates.length > 0) {
      const ranked = await mlProvider.rankAlternatives({
        journeyId,
        connectionId: connection.connectionId,
        currentRiskLevel: riskLevel,
        candidates: candidates.map((c) => ({
          alternativeId: c.alternativeId,
          alternativeType: c.alternativeType,
          estimatedDurationMinutes: c.estimatedDurationMinutes,
          estimatedCostInr: c.estimatedCostInr,
          transferCount: c.transferCount,
          feasibilityStatus: c.feasibilityStatus,
          confidenceScore: c.confidenceScore,
        })),
      });

      const scoreMap = new Map(ranked.rankedIds.map((r) => [r.alternativeId, r.rankScore]));
      for (const c of candidates) {
        c.rankScore = scoreMap.get(c.alternativeId) ?? 50;
      }
      candidates.sort((a, b) => b.rankScore - a.rankScore);
    }

    await journeyRepository.saveAlternativesForConnection(
      journeyId,
      connection.connectionId,
      candidates,
    );

    return candidates;
  },
};
