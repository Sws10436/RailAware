import { formatAlternativeStatus, alternativeVerificationNotice } from '../utils/alternativePresentation';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  Compass,
  FlaskConical,
  MapPin,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  TrainFront,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { JourneyMap } from '../components/JourneyMap';
import { RiskBadge } from '../components/RiskBadge';
import { PredictionProvenance } from '../components/PredictionProvenance';
import {
  extractApiError,
  journeyApi,
  locationApi,
  monitoringApi,
  notificationsApi,
  trainApi,
} from '../services/api';
import type {
  AlternativeOption,
  AppNotification,
  JourneyAggregate,
  Station,
} from '../types';
import { formatUtcTime, RISK_COPY } from '../utils/risk';

export function JourneyMonitorPage() {
  const { journeyId } = useParams<{ journeyId: string }>();
  const [agg, setAgg] = useState<JourneyAggregate | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [selectedAlt, setSelectedAlt] = useState<AlternativeOption | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // GPS tracking states
  const [gpsTracking, setGpsTracking] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [manualLat, setManualLat] = useState('15.5057');
  const [manualLng, setManualLng] = useState('80.0499');

  // Dev simulation state
  const [simLegIdx, setSimLegIdx] = useState(0);
  const [simDelay, setSimDelay] = useState(55);
  const [simPlatform, setSimPlatform] = useState('');

  const loadData = useCallback(async () => {
    if (!journeyId) return;
    try {
      const [data, stList, notifList] = await Promise.all([
        journeyApi.get(journeyId),
        trainApi.searchStations(''),
        notificationsApi.list(),
      ]);
      setAgg(data);
      setStations(stList);
      setNotifications(notifList.filter((n) => n.journeyId === journeyId));
      if (data.alternatives.length > 0 && !selectedAlt) {
        setSelectedAlt(data.alternatives[0]);
      }
      setError(null);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [journeyId, selectedAlt]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Browser Geolocation tracking (strictly opt-in with explicit user action)
  useEffect(() => {
    if (import.meta.env.VITE_DEMO_MODE === 'true' || !gpsTracking || !journeyId) return;
    if (!('geolocation' in navigator)) {
      setGpsError('Browser Geolocation API is unavailable. Use manual fallback coordinates.');
      setGpsTracking(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        setGpsError(null);
        try {
          const savedLoc = await locationApi.update({
            journeyId,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            source: 'BROWSER_GPS',
          });
          setAgg((prev) => (prev ? { ...prev, passengerLocation: savedLoc } : prev));
        } catch (err) {
          setGpsError(extractApiError(err));
        }
      },
      (geoErr) => {
        setGpsError(`GPS permission/signal error: ${geoErr.message}. You can enter manual coordinates below.`);
        setGpsTracking(false);
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [gpsTracking, journeyId]);

  const handleRefresh = async () => {
    if (!journeyId) return;
    setBusy(true);
    try {
      const updated = await monitoringApi.refresh(journeyId);
      setAgg(updated);
      const notifList = await notificationsApi.list();
      setNotifications(notifList.filter((n) => n.journeyId === journeyId));
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMonitoring = async () => {
    if (!journeyId || !agg) return;
    setBusy(true);
    try {
      const updated = agg.journey.monitoringEnabled
        ? await monitoringApi.stop(journeyId)
        : await monitoringApi.start(journeyId);
      setAgg(updated);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleManualLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (import.meta.env.VITE_DEMO_MODE === 'true') return;
    if (!journeyId) return;
    setBusy(true);
    setGpsError(null);
    try {
      const saved = await locationApi.update({
        journeyId,
        latitude: Number(manualLat),
        longitude: Number(manualLng),
        source: 'MANUAL_FALLBACK',
      });
      setAgg((prev) => (prev ? { ...prev, passengerLocation: saved } : prev));
    } catch (err) {
      setGpsError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const runSimulation = async (payload: {
    clear?: boolean;
    delayMinutes?: number;
    status?: string;
    platform?: string;
    isStale?: boolean;
  }) => {
    if (!journeyId || !agg) return;
    const targetLeg = agg.legs[simLegIdx] || agg.legs[0];
    setBusy(true);
    try {
      const updated = await monitoringApi.simulate(journeyId, {
        trainNumber: targetLeg.trainNumber,
        boardingDate: targetLeg.boardingDate,
        ...payload,
      });
      setAgg(updated);
      setSelectedAlt(updated.alternatives[0] ?? null);
      const notifList = await notificationsApi.list();
      setNotifications(notifList.filter((n) => n.journeyId === journeyId));
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading journey monitor...</div>;
  }

  if (error || !agg) {
    return (
      <div className="p-6 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">
        {error || 'Journey not found.'}
      </div>
    );
  }

  const { journey, legs, connections, alternatives, passengerLocation } = agg;
  const riskMeta = RISK_COPY[journey.overallRisk] || RISK_COPY.UNKNOWN;

  return (
    <div className="space-y-6">
      {/* Top Status Banner */}
      <div className={`bg-white rounded-2xl border-2 ${riskMeta.borderClass} p-5 shadow-sm`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <RiskBadge risk={journey.overallRisk} />
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  journey.monitoringEnabled
                    ? 'bg-[#EEF2FF] text-[#4338CA]'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Monitoring: {journey.monitoringEnabled ? 'ACTIVE' : 'PAUSED'}
              </span>
              {journey.lastMonitoredAt && (
                <span className="text-xs text-slate-500">
                  Last assessed: {formatUtcTime(journey.lastMonitoredAt)}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-[#0F172A]">{journey.title}</h1>
            <p className="text-xs text-slate-600">
              {riskMeta.description}{' '}
              <span className="text-slate-400">(Classifications are estimates, not guarantees.)</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRefresh}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4338CA] text-white text-xs font-semibold hover:bg-[#3730A3] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Refresh Assessment
            </button>
            <button
              onClick={handleToggleMonitoring}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2FF]"
            >
              {journey.monitoringEnabled ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5" /> Pause Monitoring
                </>
              ) : (
                <>
                  <PlayCircle className="w-3.5 h-3.5" /> Start Monitoring
                </>
              )}
            </button>
            <Link
              to={`/journeys/${journey.journeyId}/alternatives`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-indigo-200 bg-[#EEF2FF] text-[#4338CA] text-xs font-semibold hover:bg-indigo-100"
            >
              Alternatives ({alternatives.length}) <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Main Grid: Timeline Left, Map + GPS + Dev Controls Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chronological Journey & Connection Timeline */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#0B1D39]">
                Chronological Journey Timeline
              </h2>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                {legs[0]?.dataSource === 'MOCK_PROVIDER'
                  ? 'Simulated Railway Data'
                  : legs[0]?.dataSource}
              </span>
            </div>

            <div className="space-y-4">
              {legs.map((leg, idx) => {
                const conn = connections.find(
                  (connection) =>
                    connection.previousLegId === leg.legId,
                );

                const latestPrediction = conn
                  ? agg.predictions
                      .filter(
                        (prediction) =>
                          prediction.connectionId === conn.connectionId,
                      )
                      .sort(
                        (a, b) =>
                          b.createdAt.localeCompare(a.createdAt),
                      )[0]
                  : undefined;
                const isFinal = idx === legs.length - 1;

                return (
                  <div key={leg.legId} className="space-y-3">
                    {/* Train Leg Card */}
                    <div className="rounded-2xl border border-slate-200 p-4 bg-slate-50/60">
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-[#4338CA] text-white flex items-center justify-center">
                            <TrainFront className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-sm font-bold text-[#0F172A]">
                              TRAIN {idx + 1}: {leg.trainNumber} — {leg.trainName}
                            </div>
                            <div className="text-xs font-semibold text-[#0F172A]/80">
                              {leg.boardingStationName} ({leg.boardingStationCode}) →{' '}
                              {leg.destinationStationName} ({leg.destinationStationCode})
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                            leg.trainStatus === 'ON_TIME' || leg.trainStatus === 'ARRIVED'
                              ? 'bg-[#10B981]/15 text-[#065F46]'
                              : leg.trainStatus === 'DELAYED'
                                ? 'bg-orange-100 text-orange-800'
                                : leg.trainStatus === 'CANCELLED'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-[#EEF2FF] text-[#4338CA]'
                          }`}
                        >
                          {!leg.isLiveVerified ? 'Simulated / Unverified: ' : ''}
                          {leg.trainStatus}
                          {leg.delayMinutes > 0 ? ` (+${leg.delayMinutes}m)` : ''}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-200/70 text-xs">
                        <div>
                          <div className="text-slate-400">Scheduled Arrival</div>
                          <div className="font-semibold text-[#0B1D39]">
                            {formatUtcTime(leg.scheduledArrival)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Estimated Arrival</div>
                          <div className="font-semibold text-[#0B1D39]">
                            {leg.isStale ? 'Stale / Unknown' : formatUtcTime(leg.predictedArrival)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Platform</div>
                          <div className="font-semibold text-[#0B1D39]">
                            {leg.platform ? `PF ${leg.platform}` : 'TBD'}
                            {leg.previousPlatform && leg.previousPlatform !== leg.platform && (
                              <span className="ml-1 text-[10px] text-orange-600">
                                (was {leg.previousPlatform})
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Last Data Update</div>
                          <div className="font-semibold text-slate-700">
                            {leg.isStale ? 'STALE' : formatUtcTime(leg.lastUpdatedAt)}
                          </div>
                        </div>
                      </div>

                      {isFinal && (
                        <div className="mt-2 text-[11px] text-slate-500">
                          Final destination leg (monitored for arrival/cancellation; no downstream connection).
                        </div>
                      )}
                    </div>

                    {/* Intermediate Connection Card */}
                    {conn && (
                      <div
                        className={`rounded-2xl border-l-4 p-4 bg-white border ${RISK_COPY[conn.riskLevel].borderClass} shadow-sm ml-4`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-slate-500" />
                            <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                              CONNECTION {conn.connectionSequence} · {conn.arrivalStationName} (
                              {conn.arrivalStationCode})
                              {conn.requiresStationChange
                                ? ` → ${conn.departureStationCode} (Station Transfer)`
                                : ''}
                            </span>
                          </div>
                          <RiskBadge risk={conn.riskLevel} />
                        </div>

                        <div className="grid grid-cols-3 gap-3 text-xs my-2">
                          <div>
                            <div className="text-slate-400">Next Train Departs</div>
                            <div className="font-semibold text-[#0B1D39]">
                              {formatUtcTime(legs[idx + 1]?.scheduledDeparture)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Est. Connection Window</div>
                            <div className="font-semibold text-[#0B1D39]">
                              {conn.dataFreshnessStatus !== 'FRESH'
                                ? 'Unavailable'
                                : `${Number(conn.estimatedAvailableMinutes ?? conn.scheduledTransferMinutes).toFixed(1)} min`}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Min Required Buffer</div>
                            <div className="font-semibold text-[#0B1D39]">
                              {conn.minimumRequiredTransferMinutes} min
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                          <span className="font-semibold">Why this status:</span>{' '}
                          {conn.riskReason || RISK_COPY[conn.riskLevel].description}
                        </p>

                        <PredictionProvenance
                          prediction={latestPrediction}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Alternatives Preview Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-[#0B1D39]">
                Recommended Recovery Alternatives
              </h2>
              <Link
                to={`/journeys/${journey.journeyId}/alternatives`}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Full comparison →
              </Link>
            </div>

            {alternatives.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No recovery options required right now (or trigger a delay simulation to preview recovery routes).
              </p>
            ) : (
              <div className="space-y-3">
                {alternatives.slice(0, 3).map((alt) => (
                  <div
                    key={alt.alternativeId}
                    onClick={() => setSelectedAlt(alt)}
                    className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
                      selectedAlt?.alternativeId === alt.alternativeId
                        ? 'border-[#4338CA] bg-[#EEF2FF]/70'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {alt.alternativeType.replace(/_/g, ' ')}
                      </span>
                      <span className={`text-xs font-semibold ${
                        alt.feasibilityStatus === 'UNVERIFIED'
                          ? 'text-amber-700'
                          : alt.feasibilityStatus === 'NOT_FEASIBLE'
                            ? 'text-red-700'
                            : alt.feasibilityStatus === 'TIGHT'
                              ? 'text-orange-700'
                              : 'text-emerald-700'
                      }`}>
                        {formatAlternativeStatus(alt)} · Rule-based rank {Math.round(alt.rankScore)}/100
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[#0B1D39] mt-1">{alt.title}</div>
                    <p className="text-xs text-slate-600 mt-0.5">{alt.summary}</p>
                    {alternativeVerificationNotice(alt) && (
                    <p className="text-[11px] leading-relaxed text-amber-800 bg-amber-50 rounded-lg p-2">
                      {alternativeVerificationNotice(alt)}
                    </p>
                  )}

                  {alt.metadata?.boardingCaveat && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-lg mt-2">
                        {alt.metadata.boardingCaveat}
                      </p>
                    )}
                    {alt.metadata?.seatAvailabilityNote && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        {alt.metadata.seatAvailabilityNote}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Map, Passenger GPS, Dev Simulation, Journey Alerts */}
        <div className="lg:col-span-5 space-y-5">
          <JourneyMap
            legs={legs}
            stations={stations}
            passengerLocation={import.meta.env.VITE_DEMO_MODE === 'true' ? undefined : passengerLocation}
            selectedAlternative={selectedAlt}
          />

          {/* Passenger GPS Tracking Card */}
          {import.meta.env.VITE_DEMO_MODE === 'true' ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2">
              <h3 className="text-sm font-bold text-[#0F172A]">
                Demo Privacy Protection
              </h3>
              <p className="text-xs text-slate-600">
                Passenger GPS and manual coordinates are disabled.
                No real passenger location is required for this demo.
                Railway monitoring uses simulated train conditions.
              </p>
            </div>
          ) : (
<div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#10B981]" />
                <h3 className="text-sm font-bold text-[#0F172A]">Passenger GPS Location</h3>
              </div>
              <button
                type="button"
                onClick={() => setGpsTracking((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  gpsTracking
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-[#10B981] text-white hover:bg-emerald-600'
                }`}
              >
                {gpsTracking ? 'Stop GPS Tracking' : 'Share Live GPS'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Tracked only with explicit consent and stored separately from train running location.
            </p>

            {gpsError && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {gpsError}
              </div>
            )}

            {passengerLocation && (
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
                <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {passengerLocation.latitude.toFixed(4)}, {passengerLocation.longitude.toFixed(4)} (
                  {passengerLocation.source})
                </div>
                <div className="text-emerald-800">
                  Remaining to {passengerLocation.destinationStationCode}:{' '}
                  <strong>{passengerLocation.remainingDistanceKm} km</strong> (~
                  {passengerLocation.estimatedRoadMinutes} min road est.)
                </div>
              </div>
            )}

            <form onSubmit={handleManualLocation} className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-semibold text-slate-600">
                Manual Location Fallback
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.0001"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  placeholder="Lat"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  placeholder="Lng"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900"
                >
                  Set
                </button>
              </div>
            </form>
          </div>
          )}

          {/* Development Simulation Controls */}
          <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-amber-700" />
              <h3 className="text-sm font-bold text-amber-950">
                Demo Scenario Simulator
              </h3>
            </div>
            <p className="text-[11px] text-amber-900">
              Simulate railway delays, platform changes, or stale data to test local monitoring, risk assessment, alternative recommendations and in-app alerts. This is a demonstration, not a live railway feed.
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <select
                value={simLegIdx}
                onChange={(e) => setSimLegIdx(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white"
              >
                {legs.map((l, i) => (
                  <option key={l.legId} value={i}>
                    Leg {i + 1}: {l.trainNumber}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={simDelay}
                onChange={(e) => setSimDelay(Number(e.target.value))}
                placeholder="Delay min"
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runSimulation({ delayMinutes: simDelay, status: 'DELAYED' })}
                className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700"
              >
                Inject +{simDelay}m Delay
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runSimulation({
                    platform: simPlatform || '9',
                    delayMinutes: simDelay,
                    status: 'DELAYED',
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800"
              >
                Change Platform
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => runSimulation({ isStale: true, status: 'STALE' })}
                className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Simulate Stale Feed
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => runSimulation({ clear: true })}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold"
              >
                Reset On-Time
              </button>
            </div>
          </div>

          {/* Journey Notification History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#4338CA]" />
              <h3 className="text-sm font-bold text-[#0F172A]">Journey Alert History</h3>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">No alerts triggered for this journey. Alerts appear when a connection becomes risky or a platform changes.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {notifications.map((n) => (
                  <div key={n.notificationId} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <RiskBadge risk={n.riskLevel} />
                      <span className="text-[10px] text-slate-400">
                        {n.channelsDispatched.map((channel) =>
                          channel === 'SNS_SMS'
                            ? n.snsMessageId?.startsWith('local-sns-')
                              ? 'SMS simulated'
                              : 'SNS event (delivery unverified)'
                            : 'In-app'
                        ).join(' + ')}
                      </span>
                    </div>
                    <div className="font-bold text-[#0F172A] flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                      {n.title}
                    </div>
                    <p className="text-slate-600 mt-1">{n.message}</p>
                    <p className="text-[#4338CA] font-medium mt-1">Action: {n.recommendedAction}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
