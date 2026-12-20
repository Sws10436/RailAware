import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  Route,
  Search,
  Trash2,
  TrainFront,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { extractApiError, journeyApi, trainApi } from '../services/api';
import PrebookingRiskCard from './PrebookingRiskCard';
import type {
  ConnectionValidationResult,
  TrainDetailsResponse,
  TrainSchedule,
} from '../types';

export interface SelectedPlannedTrain {
  id: string;
  trainNumber: string;
  trainName: string;
  boardingStationCode: string;
  boardingStationName: string;
  destinationStationCode: string;
  destinationStationName: string;
  boardingDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  scheduledDepartureTime: string;
  scheduledArrivalTime: string;
  delayMinutes: number;
  estimatedArrival: string;
  newArrivalTime: string;
  scheduledDurationMinutes: number;
  estimatedDurationMinutes: number;
  distanceKm: number;
  dataSource: string;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

const todayIso = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export function TrainSearchPlanner() {
  const navigate = useNavigate();

  // Search bar state
  const [searchOpen, setSearchOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TrainSchedule[]>([]);
  const [searching, setSearching] = useState(false);

  // Selected train preview & stop customization state
  const [activeTrain, setActiveTrain] = useState<TrainSchedule | null>(null);
  const [boardingCode, setBoardingCode] = useState('');
  const [destCode, setDestCode] = useState('');
  const [boardingDate, setBoardingDate] = useState(todayIso);
  const [delayMinutes, setDelayMinutes] = useState(0);
  const [details, setDetails] = useState<TrainDetailsResponse | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Selected trains list & connecting prompt state
  const [plannedTrains, setPlannedTrains] = useState<SelectedPlannedTrain[]>([]);
  const [savedJourneyId, setSavedJourneyId] = useState<string | null>(null);
  const [connectingChoice, setConnectingChoice] = useState<'UNDECIDED' | 'YES' | 'NO'>('UNDECIDED');
  const [validation, setValidation] = useState<ConnectionValidationResult | null>(null);
  const [validating, setValidating] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounced live search on query change
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const list = await trainApi.searchTrains(trimmed);
        if (!cancelled) setResults(list);
      } catch (err) {
        if (!cancelled) setError(extractApiError(err));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchOpen]);

  // Fetch detailed timing/distance/delay calculation whenever selected train/stops/date/delay change
  useEffect(() => {
    if (!activeTrain || !boardingCode || !destCode) return;
    let cancelled = false;
    async function loadDetails() {
      setLoadingDetails(true);
      setDetails(null);
      setError(null);
      try {
        const d = await trainApi.getDetails(activeTrain!.trainNumber, {
          boarding: boardingCode,
          destination: destCode,
          date: boardingDate,
          delayMinutes,
        });
        if (!cancelled) setDetails(d);
      } catch (err) {
        if (!cancelled) {
          setDetails(null);
          setError(extractApiError(err));
        }
      } finally {
        if (!cancelled) setLoadingDetails(false);
      }
    }
    void loadDetails();
    return () => {
      cancelled = true;
    };
  }, [activeTrain, boardingCode, destCode, boardingDate, delayMinutes]);

  // Validate connections on the backend whenever plannedTrains has 2+ items
  useEffect(() => {
    if (plannedTrains.length < 2) {
      setValidation(null);
      return;
    }
    let cancelled = false;
    async function validate() {
      setValidating(true);
      try {
        const res = await trainApi.validateConnections({
          legs: plannedTrains.map((t) => ({
            trainNumber: t.trainNumber,
            boardingStationCode: t.boardingStationCode,
            boardingStationName: t.boardingStationName,
            destinationStationCode: t.destinationStationCode,
            destinationStationName: t.destinationStationName,
            scheduledDeparture: t.scheduledDeparture,
            scheduledArrival: t.scheduledArrival,
            delayMinutes: t.delayMinutes,
          })),
        });
        if (!cancelled) setValidation(res);
      } catch (err) {
        if (!cancelled) setError(extractApiError(err));
      } finally {
        if (!cancelled) setValidating(false);
      }
    }
    void validate();
    return () => {
      cancelled = true;
    };
  }, [plannedTrains]);

  const handleSelectSearchResult = (train: TrainSchedule) => {
    const seq = train.stationSequence;
    if (seq.length < 2) return;

    // Smart default: if user already added a train, preselect its destination stop if present on this train
    const prevEnd = plannedTrains[plannedTrains.length - 1]?.destinationStationCode;
    const matchPrevIdx = prevEnd
      ? seq.findIndex((s) => s.stationCode.toUpperCase() === prevEnd.toUpperCase())
      : -1;

    const startIdx = matchPrevIdx >= 0 && matchPrevIdx < seq.length - 1 ? matchPrevIdx : 0;
    const endIdx = seq.length - 1;

    const prevTrain = plannedTrains[plannedTrains.length - 1];
    const startStop = seq[startIdx];
    const startDepHhmm = startStop.scheduledDeparture || startStop.scheduledArrival || '06:00';
    let nextDate = prevTrain ? new Date(new Date(prevTrain.estimatedArrival).getTime() + 330 * 60000).toISOString().slice(0, 10) : todayIso;

    // Auto-advance boardingDate to next day if previous train arrives later on the clock than next train departs
    if (prevTrain) {
      const prevArrHhmm = new Date(new Date(prevTrain.estimatedArrival).getTime() + 330 * 60000).toISOString().slice(11, 16);
      if (startDepHhmm <= prevArrHhmm) {
        const d = new Date(`${nextDate}T00:00:00.000Z`);
        d.setUTCDate(d.getUTCDate() + 1);
        nextDate = d.toISOString().slice(0, 10);
      }
    }

    setActiveTrain(train);
    setBoardingCode(seq[startIdx].stationCode);
    setDestCode(seq[endIdx].stationCode);
    setBoardingDate(nextDate);
    setDelayMinutes(0);
    setError(null);
  };

  const syncJourneyToBackend = async (list: SelectedPlannedTrain[]): Promise<string | null> => {
    if (list.length === 0) {
      if (savedJourneyId) {
        try {
          await journeyApi.remove(savedJourneyId);
        } catch {
          // ignore
        }
        setSavedJourneyId(null);
      }
      return null;
    }

    setSaving(true);
    try {
      const first = list[0];
      const last = list[list.length - 1];
      const created = await journeyApi.create({
        title:
          list.length === 1
            ? `${first.trainNumber} · ${first.boardingStationCode} → ${first.destinationStationCode}`
            : `${first.boardingStationCode} → ${last.destinationStationCode} (${list.length} Trains)`,
        journeyDate: first.boardingDate,
        activateImmediately: true,
        allowSingleLeg: list.length === 1,
        legs: list.map((t) => ({
          trainNumber: t.trainNumber,
          trainName: t.trainName,
          boardingStationCode: t.boardingStationCode,
          boardingStationName: t.boardingStationName,
          destinationStationCode: t.destinationStationCode,
          destinationStationName: t.destinationStationName,
          boardingDate: t.boardingDate,
          scheduledDeparture: t.scheduledDeparture,
          scheduledArrival: t.scheduledArrival,
          bookingStatus: undefined,
          initialDelayMinutes: t.delayMinutes,
          distanceKm: t.distanceKm,
        })),
      });

      const oldId = savedJourneyId;
      const newId = created.journey.journeyId;
      setSavedJourneyId(newId);
      if (oldId && oldId !== newId) {
        try {
          await journeyApi.remove(oldId);
        } catch {
          // ignore cleanup failure
        }
      }
      return newId;
    } finally {
      setSaving(false);
    }
  };

  const handleAddTrainToList = async () => {
    if (!details) return;
    const entry: SelectedPlannedTrain = {
      id: `${details.trainNumber}-${Date.now()}`,
      trainNumber: details.trainNumber,
      trainName: details.trainName,
      boardingStationCode: details.boardingStop.stationCode,
      boardingStationName: details.boardingStop.stationName,
      destinationStationCode: details.destinationStop.stationCode,
      destinationStationName: details.destinationStop.stationName,
      boardingDate: details.boardingDate,
      scheduledDeparture: details.scheduledDeparture,
      scheduledArrival: details.scheduledArrival,
      scheduledDepartureTime: details.scheduledDepartureTime,
      scheduledArrivalTime: details.scheduledArrivalTime,
      delayMinutes: details.delayMinutes,
      estimatedArrival: details.estimatedArrival,
      newArrivalTime: details.newArrivalTime,
      scheduledDurationMinutes: details.scheduledDurationMinutes,
      estimatedDurationMinutes: details.estimatedDurationMinutes,
      distanceKm: details.distanceKm,
      dataSource: details.dataSource,
    };

    const nextList = [...plannedTrains, entry];

    // If connecting train, validate connection on the backend first
    if (nextList.length >= 2) {
      setValidating(true);
      try {
        const res = await trainApi.validateConnections({
          legs: nextList.map((t) => ({
            trainNumber: t.trainNumber,
            boardingStationCode: t.boardingStationCode,
            boardingStationName: t.boardingStationName,
            destinationStationCode: t.destinationStationCode,
            destinationStationName: t.destinationStationName,
            scheduledDeparture: t.scheduledDeparture,
            scheduledArrival: t.scheduledArrival,
            delayMinutes: t.delayMinutes,
          })),
        });
        setValidation(res);
        if (!res.valid) {
          setError(res.message);
          return;
        }
      } catch (err) {
        setError(extractApiError(err));
        return;
      } finally {
        setValidating(false);
      }
    }

    setError(null);
    setPlannedTrains(nextList);
    setActiveTrain(null);
    setDetails(null);
    setQuery('');
    setResults([]);
    setSearchOpen(false);
    setConnectingChoice('UNDECIDED');

    try {
      await syncJourneyToBackend(nextList);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleRemoveTrain = async (id: string) => {
    const next = plannedTrains.filter((t) => t.id !== id);
    setPlannedTrains(next);
    if (next.length === 0) {
      setSearchOpen(true);
      setConnectingChoice('UNDECIDED');
    }
    try {
      await syncJourneyToBackend(next);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleConnectingYes = () => {
    setConnectingChoice('YES');
    setSearchOpen(true);
    setActiveTrain(null);
    setDetails(null);
    setQuery('');
    setResults([]);
  };

  const handleConnectingNo = () => {
    setConnectingChoice('NO');
    setSearchOpen(false);
    setActiveTrain(null);
    setDetails(null);
  };

  const handleSaveProtectedJourney = async () => {
    if (plannedTrains.length === 0) {
      setError('Add at least 1 train first.');
      return;
    }
    if (validation && !validation.valid) {
      setError(validation.message);
      return;
    }
    setError(null);
    try {
      const id = savedJourneyId || (await syncJourneyToBackend(plannedTrains));
      if (id) {
        navigate(`/journeys/${id}`);
      }
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const lastTrain = plannedTrains[plannedTrains.length - 1];

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Selected Trains Timeline / List */}
      {plannedTrains.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">
                Your Selected Trains ({plannedTrains.length})
              </h2>
              <p className="text-xs text-slate-500">
                Total distance:{' '}
                <strong>
                  {plannedTrains.reduce((sum, t) => sum + t.distanceKm, 0)} km
                </strong>{' '}
                · Total travel time:{' '}
                <strong>
                  {formatDuration(
                    plannedTrains.reduce((sum, t) => sum + t.estimatedDurationMinutes, 0),
                  )}
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {validating && (
                <span className="text-xs text-[#4338CA] font-medium">
                  Validating connection...
                </span>
              )}
              {saving && (
                <span className="text-xs text-[#10B981] font-semibold">
                  Saving to Dashboard...
                </span>
              )}
              {savedJourneyId && !saving && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#10B981]/15 text-[#065F46] text-xs font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Added to Dashboard
                </span>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {plannedTrains.map((t, idx) => {
              const connCheck = validation?.connections[idx];
              return (
                <div key={t.id} className="space-y-2.5">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-lg bg-[#4338CA] text-white text-xs font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="text-sm font-bold text-[#0F172A]">
                            {t.trainNumber} — {t.trainName}
                          </div>
                          <div className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 text-[#10B981]" />
                            <span>
                              {t.boardingStationName} ({t.boardingStationCode}) →{' '}
                              {t.destinationStationName} ({t.destinationStationCode})
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveTrain(t.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-3 pt-3 border-t border-slate-200/70 text-xs">
                      <div>
                        <div className="text-slate-400">Scheduled Dep</div>
                        <div className="font-semibold text-[#0B1D39]">
                          {t.scheduledDepartureTime} IST
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Scheduled Arr</div>
                        <div className="font-semibold text-[#0B1D39]">
                          {t.scheduledArrivalTime} IST
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Scenario Delay</div>
                        <div
                          className={`font-bold ${
                            t.delayMinutes > 0 ? 'text-orange-600' : 'text-emerald-700'
                          }`}
                        >
                          {t.delayMinutes > 0 ? `+${t.delayMinutes} min` : 'Assumed delay: 0 min'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Estimated Arrival</div>
                        <div
                          className={`font-bold ${
                            t.delayMinutes > 0 ? 'text-orange-700' : 'text-[#0B1D39]'
                          }`}
                        >
                          {t.newArrivalTime} IST
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Travel Time</div>
                        <div className="font-semibold text-[#0B1D39]">
                          {formatDuration(t.estimatedDurationMinutes)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Arrival Distance</div>
                        <div className="font-semibold text-[#0B1D39]">{t.distanceKm} km</div>
                      </div>
                    </div>
                  </div>

                  {/* Backend Connection Check Banner */}
                  {connCheck && (
                    <div
                      className={`ml-4 p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                        connCheck.valid
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-300 text-red-800'
                      }`}
                    >
                      {connCheck.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold">
                          {connCheck.valid
                            ? `Valid Connection (${connCheck.fromStationCode} → ${connCheck.toStationCode})`
                            : 'Invalid Connection — Stations Do Not Connect'}
                        </div>
                        <div className="mt-0.5">{connCheck.message}</div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* "Any connecting trains?" Prompt */}
          {!searchOpen && (
            <div className="rounded-2xl bg-[#EEF2FF] border border-indigo-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#0F172A]">Any connecting trains?</div>
                <div className="text-xs text-slate-600">
                  {lastTrain
                    ? `If yes, search for your next train departing from ${lastTrain.destinationStationName} (${lastTrain.destinationStationCode}).`
                    : 'Choose Yes to add another train to your journey.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConnectingYes}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Yes, Add Connecting Train
                </button>
                <button
                  type="button"
                  onClick={handleConnectingNo}
                  className={`px-4 py-2 rounded-xl border text-xs font-semibold ${
                    connectingChoice === 'NO'
                      ? 'bg-[#10B981] text-white border-[#10B981]'
                      : 'bg-white text-[#0F172A] border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  No
                </button>
              </div>
            </div>
          )}

          {/* Always-visible Navigation / Action Bar once 1+ train is saved */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              {savedJourneyId
                ? 'Your journey is saved to your Dashboard. Monitoring uses demo data unless live verification is available.'
                : 'Click below to save and view your journey.'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="px-4 py-2 rounded-xl border border-indigo-200 bg-[#EEF2FF] text-[#4338CA] hover:bg-indigo-100 text-xs font-semibold"
              >
                View on Dashboard
              </button>
              <button
                type="button"
                disabled={saving || (plannedTrains.length >= 2 && validation !== null && !validation.valid)}
                onClick={handleSaveProtectedJourney}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Open Journey Monitor'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search Bar & Live Results (shown initially, or when user answered Yes to "Any connecting trains?") */}
      {searchOpen && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0B1D39]">
                {plannedTrains.length === 0
                  ? 'Search Train by Number or Name'
                  : `Add Connecting Train #${plannedTrains.length + 1}`}
              </h2>
              <p className="text-xs text-slate-500">
                {plannedTrains.length === 0
                  ? 'Type a train number (e.g. 12621, 12728, 11126) or train name (e.g. TAM, EXP, RAJDHANI).'
                  : `Next train should start from ${lastTrain.destinationStationName} (${lastTrain.destinationStationCode}).`}
              </p>
            </div>
            {plannedTrains.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs text-slate-500 hover:text-[#0B1D39] inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Cancel add
              </button>
            )}
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search train number or name (e.g. 12621, 12728, GWL-IND, RAJDHANI)..."
              className="w-full pl-10 pr-10 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setActiveTrain(null);
                  setDetails(null);
                }}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Live Search Matches */}
          {searching && (
            <div className="text-xs text-slate-500 px-1">Searching train catalog...</div>
          )}

          {!searching && query.trim() && results.length === 0 && !activeTrain && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              No matching trains found for "{query}". Try another train number or name.
            </div>
          )}

          {results.length > 0 && !activeTrain && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
              {results.map((tr) => (
                <button
                  key={tr.trainNumber}
                  type="button"
                  onClick={() => handleSelectSearchResult(tr)}
                  className="w-full text-left px-4 py-3 hover:bg-[#EEF2FF]/70 transition-colors flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#4338CA] text-white">
                        {tr.trainNumber}
                      </span>
                      <span className="text-sm font-bold text-[#0F172A]">{tr.trainName}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA] font-medium">
                        {String(tr.dataSource) === 'HISTORICAL_TIMETABLE'
                          ? 'Historical timetable - not live'
                          : tr.dataSource === 'SUPABASE_CATALOG'
                            ? 'Supabase catalog'
                            : 'Sample catalog'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      {tr.summary?.boardingStationName || tr.sourceStation} (
                      {tr.summary?.boardingStationCode || tr.sourceStation}) →{' '}
                      {tr.summary?.destinationStationName || tr.destinationStation} (
                      {tr.summary?.destinationStationCode || tr.destinationStation}) ·{' '}
                      {tr.stationSequence.length} stops
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-[#0B1D39]">
                      {tr.summary ? formatDuration(tr.summary.durationMinutes) : '—'} ·{' '}
                      {tr.summary?.distanceKm ?? 0} km
                    </div>
                    <div className="text-slate-500">
                      {tr.summary?.scheduledDepartureTime} → {tr.summary?.scheduledArrivalTime} IST
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Selected Train Full Details & Stop Selector */}
          {activeTrain && (
            <div className="rounded-2xl border-2 border-[#4338CA]/30 bg-[#EEF2FF]/70 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#4338CA] text-white flex items-center justify-center">
                    <TrainFront className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-base font-bold text-[#0F172A]">
                      {activeTrain.trainNumber} — {activeTrain.trainName}
                    </div>
                    <div className="text-xs text-slate-600">
                      Select your boarding station, destination station, and check timing/delays
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTrain(null);
                    setDetails(null);
                  }}
                  className="text-xs font-semibold text-slate-600 hover:text-[#0B1D39]"
                >
                  Change Train
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Boarding Station
                  </label>
                  <select
                    value={boardingCode}
                    onChange={(e) => setBoardingCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {activeTrain.stationSequence.slice(0, -1).map((s) => (
                      <option key={`${s.stationCode}-${s.scheduledDeparture}`} value={s.stationCode}>
                        {s.stationName} ({s.stationCode}) — {s.scheduledDeparture || s.scheduledArrival}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Destination (Where you are going)
                  </label>
                  <select
                    value={destCode}
                    onChange={(e) => setDestCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {activeTrain.stationSequence.map((s, idx) => {
                      const bIdx = activeTrain.stationSequence.findIndex(
                        (b) => b.stationCode === boardingCode,
                      );
                      if (idx <= bIdx) return null;
                      return (
                        <option key={`${s.stationCode}-${s.scheduledArrival}`} value={s.stationCode}>
                          {s.stationName} ({s.stationCode}) — {s.scheduledArrival || s.scheduledDeparture}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Boarding Date
                  </label>
                  <input
                    type="date"
                    value={boardingDate}
                    onChange={(e) => setBoardingDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Train Delay (min, for late train check)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={delayMinutes}
                    onChange={(e) => setDelayMinutes(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
              </div>

              {loadingDetails && (
                <div className="text-xs text-slate-500">Calculating travel duration and distance...</div>
              )}

              {details && !loadingDetails && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 bg-white p-4 rounded-xl border border-slate-200 text-xs">
                    <div>
                      <div className="text-slate-400">Scheduled Departure</div>
                      <div className="font-bold text-[#0B1D39] mt-0.5">
                        {details.scheduledDepartureTime} IST
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {details.boardingStop.stationCode}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Scheduled Arrival</div>
                      <div className="font-bold text-[#0B1D39] mt-0.5">
                        {details.scheduledArrivalTime} IST
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {details.destinationStop.stationCode}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Scenario Delay</div>
                      <div
                        className={`font-bold mt-0.5 ${
                          details.delayMinutes > 0 ? 'text-orange-600' : 'text-emerald-700'
                        }`}
                      >
                        {details.delayMinutes > 0
                          ? `+${details.delayMinutes} min`
                          : 'Assumed delay: 0 min'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Estimated Arrival</div>
                      <div
                        className={`font-bold mt-0.5 ${
                          details.delayMinutes > 0 ? 'text-orange-700' : 'text-[#0B1D39]'
                        }`}
                      >
                        {details.newArrivalTime} IST
                      </div>
                      {details.delayMinutes > 0 && (
                        <div className="text-[10px] text-orange-600">
                          Includes +{details.delayMinutes}m delay
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Travel Time
                      </div>
                      <div className="font-bold text-[#0B1D39] mt-0.5">
                        {formatDuration(details.estimatedDurationMinutes)}
                      </div>
                      {details.delayMinutes > 0 && (
                        <div className="text-[10px] text-slate-500">
                          Sched: {formatDuration(details.scheduledDurationMinutes)}
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-slate-400 flex items-center gap-1">
                        <Route className="w-3 h-3" /> Arrival Distance
                      </div>
                      <div className="font-bold text-[#0B1D39] mt-0.5">{details.distanceKm} km</div>
                    </div>
                  </div>

                  {lastTrain && (
                    <PrebookingRiskCard
                      key={JSON.stringify([
                        lastTrain.id,
                        details.trainNumber,
                        details.boardingStop.stationCode,
                        lastTrain.scheduledArrival,
                        details.scheduledDeparture,
                      ])}
                      firstTrainNumber={lastTrain.trainNumber}
                      secondTrainNumber={details.trainNumber}
                      arrivalStationCode={lastTrain.destinationStationCode}
                      departureStationCode={details.boardingStop.stationCode}
                      scheduledArrival={lastTrain.scheduledArrival}
                      scheduledDeparture={details.scheduledDeparture}
                    />
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving || validating || loadingDetails}
                      onClick={handleAddTrainToList}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs sm:text-sm font-semibold"
                    >
                      <Plus className="w-4 h-4" /> Add Train to My Journey
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
