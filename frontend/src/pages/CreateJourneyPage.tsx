import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrainFront,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { TrainSearchPlanner } from '../components/TrainSearchPlanner';
import PrebookingRiskCard from '../components/PrebookingRiskCard';
import { extractApiError, journeyApi, trainApi, type CreateLegPayload } from '../services/api';
import type { Station, TrainSchedule } from '../types';

interface DraftLeg {
  trainNumber: string;
  trainName: string;
  boardingStationCode: string;
  boardingStationName: string;
  destinationStationCode: string;
  destinationStationName: string;
  boardingDate: string;
  departureTime: string;
  arrivalDate: string;
  arrivalTime: string;
  platform: string;
  pnr: string;
  bookingStatus: 'CONFIRMED' | 'RAC' | 'WAITLISTED' | 'NOT_BOOKED';
  distanceKm?: number;
}

interface ConnectionSetting {
  minimumRequiredTransferMinutes: number;
  requiresStationChange: boolean;
}

const todayIso = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

function emptyLeg(date = todayIso): DraftLeg {
  return {
    trainNumber: '',
    trainName: '',
    boardingStationCode: '',
    boardingStationName: '',
    destinationStationCode: '',
    destinationStationName: '',
    boardingDate: date,
    departureTime: '06:00',
    arrivalDate: date,
    arrivalTime: '12:00',
    platform: '',
    pnr: '',
    bookingStatus: 'CONFIRMED',
  };
}

export function CreateJourneyPage() {
  const navigate = useNavigate();
  const [entryMode, setEntryMode] = useState<'SEARCH' | 'MANUAL'>('SEARCH');
  const [step, setStep] = useState<'LEGS' | 'CONFIRM'>('LEGS');
  const [title, setTitle] = useState('');
  const [journeyDate, setJourneyDate] = useState(todayIso);
  const [activateImmediately, setActivateImmediately] = useState(true);
  const [legs, setLegs] = useState<DraftLeg[]>([
    emptyLeg(todayIso),
    emptyLeg(todayIso),
  ]);

  const [connSettings, setConnSettings] = useState<ConnectionSetting[]>([
    { minimumRequiredTransferMinutes: 20, requiresStationChange: false },
  ]);

  const [stations, setStations] = useState<Station[]>([]);
  const [trains, setTrains] = useState<TrainSchedule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void Promise.all([trainApi.searchStations(''), trainApi.searchTrains('')]).then(
      ([st, tr]) => {
        setStations(st);
        setTrains(tr);
      },
    );
  }, []);

  const syncConnectionArray = (nextLegs: DraftLeg[]) => {
    setConnSettings((prev) =>
      nextLegs.slice(0, -1).map((leg, i) => {
        const next = nextLegs[i + 1];
        const sameCode =
          leg.destinationStationCode.trim().toUpperCase() ===
          next.boardingStationCode.trim().toUpperCase();
        return (
          prev[i] ?? {
            minimumRequiredTransferMinutes: sameCode ? 15 : 45,
            requiresStationChange: !sameCode,
          }
        );
      }),
    );
  };

  const updateLeg = (idx: number, patch: Partial<DraftLeg>) => {
    const next = legs.map((l, i) => (i === idx ? { ...l, ...patch } : l));
    setLegs(next);
    syncConnectionArray(next);
  };

  const handleTrainAutofill = async (idx: number, trainNumber: string) => {
    updateLeg(idx, { trainNumber });
    let found = trains.find((t) => t.trainNumber === trainNumber.trim());
    if (!found && trainNumber.trim().length >= 4) {
      try {
        found = await trainApi.getByNumber(trainNumber.trim());
      } catch {
        // ignore unknown train while typing
      }
    }
    if (!found || found.stationSequence.length < 2) return;

    const first = found.stationSequence[0];
    const last = found.stationSequence[found.stationSequence.length - 1];
    const dist = Math.max(0, (last.distanceKm ?? 0) - (first.distanceKm ?? 0));
    updateLeg(idx, {
      trainNumber: found.trainNumber,
      trainName: found.trainName,
      boardingStationCode: first.stationCode,
      boardingStationName: first.stationName,
      destinationStationCode: last.stationCode,
      destinationStationName: last.stationName,
      departureTime: first.scheduledDeparture || '06:00',
      arrivalTime: last.scheduledArrival || '14:00',
      platform: first.platform || '',
      distanceKm: dist,
    });
  };

  const addLeg = () => {
    const last = legs[legs.length - 1];
    const next = [
      ...legs,
      {
        ...emptyLeg(last.arrivalDate),
        boardingStationCode: last.destinationStationCode,
        boardingStationName: last.destinationStationName,
      },
    ];
    setLegs(next);
    syncConnectionArray(next);
  };

  const removeLeg = (idx: number) => {
    if (legs.length <= 1) return;
    const next = legs.filter((_, i) => i !== idx);
    setLegs(next);
    syncConnectionArray(next);
  };

  const applyThreeLegPreset = () => {
    const next: DraftLeg[] = [
      {
        trainNumber: '12621',
        trainName: 'Tamil Nadu Express (Mock Sample)',
        boardingStationCode: 'MAS',
        boardingStationName: 'MGR Chennai Central',
        destinationStationCode: 'BZA',
        destinationStationName: 'Vijayawada Junction',
        boardingDate: journeyDate,
        departureTime: '04:00',
        arrivalDate: journeyDate,
        arrivalTime: '10:30',
        platform: '4',
        pnr: '',
        bookingStatus: 'CONFIRMED',
      },
      {
        trainNumber: '12728',
        trainName: 'Godavari Express (Mock Sample)',
        boardingStationCode: 'BZA',
        boardingStationName: 'Vijayawada Junction',
        destinationStationCode: 'RJY',
        destinationStationName: 'Rajahmundry',
        boardingDate: journeyDate,
        departureTime: '11:35',
        arrivalDate: journeyDate,
        arrivalTime: '13:45',
        platform: '3',
        pnr: '',
        bookingStatus: 'CONFIRMED',
      },
      {
        trainNumber: '12704',
        trainName: 'Falaknuma Express (Mock Sample)',
        boardingStationCode: 'RJY',
        boardingStationName: 'Rajahmundry',
        destinationStationCode: 'VSKP',
        destinationStationName: 'Visakhapatnam Junction',
        boardingDate: journeyDate,
        departureTime: '15:30',
        arrivalDate: journeyDate,
        arrivalTime: '19:10',
        platform: '2',
        pnr: '',
        bookingStatus: 'CONFIRMED',
      },
    ];
    setTitle('Chennai → Vijayawada → Rajahmundry → Visakhapatnam');
    setLegs(next);
    setConnSettings([
      { minimumRequiredTransferMinutes: 20, requiresStationChange: false },
      { minimumRequiredTransferMinutes: 20, requiresStationChange: false },
    ]);
  };

  const toLegPayload = (l: DraftLeg): CreateLegPayload => ({
    trainNumber: l.trainNumber,
    trainName: l.trainName,
    boardingStationCode: l.boardingStationCode.toUpperCase(),
    boardingStationName: l.boardingStationName,
    destinationStationCode: l.destinationStationCode.toUpperCase(),
    destinationStationName: l.destinationStationName,
    boardingDate: l.boardingDate,
    scheduledDeparture: new Date(`${l.boardingDate}T${l.departureTime}:00+05:30`).toISOString(),
    scheduledArrival: new Date(`${l.arrivalDate}T${l.arrivalTime}:00+05:30`).toISOString(),
    platform: l.platform || undefined,
    pnr: import.meta.env.VITE_DEMO_MODE === 'true' ? undefined : (l.pnr || undefined),
    bookingStatus: l.bookingStatus,
    distanceKm: l.distanceKm,
  });

  const handleProceedConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (legs.length < 1) {
      setError('At least 1 train leg is required.');
      return;
    }
    setStep('CONFIRM');
  };

  const handleCreateJourney = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const created = await journeyApi.create({
        title: title || undefined,
        journeyDate,
        activateImmediately,
        allowDifferentStationTransfer: connSettings.some((c) => c.requiresStationChange),
        allowSingleLeg: legs.length === 1,
        legs: legs.map(toLegPayload),
        connectionOverrides: connSettings.map((c) => ({
          minimumRequiredTransferMinutes: c.minimumRequiredTransferMinutes,
          requiresStationChange: c.requiresStationChange,
        })),
      });
      navigate(`/journeys/${created.journey.journeyId}`);
    } catch (err) {
      setError(extractApiError(err));
      setStep('LEGS');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Create Protected Journey</h1>
          <p className="text-sm text-slate-500">
            Search trains by number/name or enter legs manually so RailAware can monitor every intermediate connection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEntryMode('SEARCH')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
              entryMode === 'SEARCH'
                ? 'bg-[#4338CA] text-white border-[#4338CA]'
                : 'bg-white text-[#0F172A] border-slate-300'
            }`}
          >
            <Search className="w-3.5 h-3.5" /> Search Trains
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('MANUAL')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
              entryMode === 'MANUAL'
                ? 'bg-[#4338CA] text-white border-[#4338CA]'
                : 'bg-white text-[#0F172A] border-slate-300'
            }`}
          >
            Manual Entry
          </button>
          {entryMode === 'MANUAL' && (
            <button
              type="button"
              onClick={applyThreeLegPreset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-[#EEF2FF] text-[#4338CA] text-xs font-semibold hover:bg-indigo-100"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Load 3-Leg Sample Journey
            </button>
          )}
        </div>
      </div>

      {entryMode === 'SEARCH' ? (
        <TrainSearchPlanner />
      ) : (
        <>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {step === 'LEGS' ? (
        <form onSubmit={handleProceedConfirm} className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Journey Title (optional)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chennai to Visakhapatnam via Vijayawada"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Journey Start Date
              </label>
              <input
                type="date"
                value={journeyDate}
                onChange={(e) => setJourneyDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                required
              />
            </div>
          </div>

          <datalist id="fogmode-stations">
            {stations.map((s) => (
              <option key={s.stationCode} value={s.stationCode}>
                {s.stationName} ({s.city})
              </option>
            ))}
          </datalist>

          <datalist id="fogmode-trains">
            {trains.map((t) => (
              <option key={t.trainNumber} value={t.trainNumber}>
                {t.trainName}
              </option>
            ))}
          </datalist>

          <div className="space-y-4">
            {legs.map((leg, idx) => (
              <div key={idx} className="space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-[#0B1D39] text-white text-xs font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <h3 className="text-sm font-bold text-[#0B1D39]">
                        Train Leg {idx + 1}{' '}
                        {idx === legs.length - 1 ? '(Final Destination Leg)' : '(Monitored for Connection)'}
                      </h3>
                    </div>
                    {legs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLeg(idx)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Train Number
                      </label>
                      <input
                        type="text"
                        list="fogmode-trains"
                        value={leg.trainNumber}
                        onChange={(e) => handleTrainAutofill(idx, e.target.value)}
                        placeholder="e.g. 12621"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Train Name
                      </label>
                      <input
                        type="text"
                        value={leg.trainName}
                        onChange={(e) => updateLeg(idx, { trainName: e.target.value })}
                        placeholder="Tamil Nadu Express"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Boarding Code
                      </label>
                      <input
                        type="text"
                        list="fogmode-stations"
                        value={leg.boardingStationCode}
                        onChange={(e) => {
                          const code = e.target.value.toUpperCase();
                          const st = stations.find((s) => s.stationCode === code);
                          updateLeg(idx, {
                            boardingStationCode: code,
                            ...(st ? { boardingStationName: st.stationName } : {}),
                          });
                        }}
                        placeholder="MAS"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm uppercase"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Boarding Station Name
                      </label>
                      <input
                        type="text"
                        value={leg.boardingStationName}
                        onChange={(e) => updateLeg(idx, { boardingStationName: e.target.value })}
                        placeholder="MGR Chennai Central"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Destination Code
                      </label>
                      <input
                        type="text"
                        list="fogmode-stations"
                        value={leg.destinationStationCode}
                        onChange={(e) => {
                          const code = e.target.value.toUpperCase();
                          const st = stations.find((s) => s.stationCode === code);
                          updateLeg(idx, {
                            destinationStationCode: code,
                            ...(st ? { destinationStationName: st.stationName } : {}),
                          });
                        }}
                        placeholder="BZA"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm uppercase"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Destination Station Name
                      </label>
                      <input
                        type="text"
                        value={leg.destinationStationName}
                        onChange={(e) =>
                          updateLeg(idx, { destinationStationName: e.target.value })
                        }
                        placeholder="Vijayawada Junction"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Boarding Date
                      </label>
                      <input
                        type="date"
                        value={leg.boardingDate}
                        onChange={(e) => updateLeg(idx, { boardingDate: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Departure (IST)
                      </label>
                      <input
                        type="time"
                        value={leg.departureTime}
                        onChange={(e) => updateLeg(idx, { departureTime: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Arrival (IST)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="date"
                          value={leg.arrivalDate}
                          onChange={(e) => updateLeg(idx, { arrivalDate: e.target.value })}
                          className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 text-xs"
                          required
                        />
                        <input
                          type="time"
                          value={leg.arrivalTime}
                          onChange={(e) => updateLeg(idx, { arrivalTime: e.target.value })}
                          className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 text-sm"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Platform (optional)
                      </label>
                      <input
                        type="text"
                        value={leg.platform}
                        onChange={(e) => updateLeg(idx, { platform: e.target.value })}
                        placeholder="4"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {import.meta.env.VITE_DEMO_MODE === 'true' ? 'PNR disabled in demo' : 'PNR (optional)'}
                      </label>
                      <input
                        type="text"
                        value={import.meta.env.VITE_DEMO_MODE === 'true' ? '' : leg.pnr}
                        disabled={import.meta.env.VITE_DEMO_MODE === 'true'}
                        onChange={(e) => updateLeg(idx, { pnr: e.target.value })}
                        placeholder={import.meta.env.VITE_DEMO_MODE === 'true' ? 'Do not enter real PNR' : '10-digit PNR'}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Booking Status
                      </label>
                      <select
                        value={leg.bookingStatus}
                        onChange={(e) =>
                          updateLeg(idx, {
                            bookingStatus: e.target.value as DraftLeg['bookingStatus'],
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="CONFIRMED">Confirmed</option>
                        <option value="RAC">RAC</option>
                        <option value="WAITLISTED">Waitlisted</option>
                        <option value="NOT_BOOKED">Not Booked Yet</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Connection Buffer Settings */}
                {idx < legs.length - 1 && (
                  <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-bold text-blue-900">
                        Connection {idx + 1}: {leg.destinationStationCode || '?'} →{' '}
                        {legs[idx + 1]?.boardingStationCode || '?'}
                      </div>
                      <div className="text-[11px] text-blue-700">
                        Configure transfer buffer between Train {leg.trainNumber || '?'} and Train{' '}
                        {legs[idx + 1]?.trainNumber || '?'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={connSettings[idx]?.requiresStationChange ?? false}
                          onChange={(e) => {
                            const next = [...connSettings];
                            next[idx] = {
                              ...next[idx],
                              requiresStationChange: e.target.checked,
                            };
                            setConnSettings(next);
                          }}
                          className="rounded border-slate-300"
                        />
                        Different physical station
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-slate-600">Min buffer (min):</span>
                        <input
                          type="number"
                          min={5}
                          max={360}
                          value={connSettings[idx]?.minimumRequiredTransferMinutes ?? 20}
                          onChange={(e) => {
                            const next = [...connSettings];
                            next[idx] = {
                              ...next[idx],
                              minimumRequiredTransferMinutes: Number(e.target.value),
                            };
                            setConnSettings(next);
                          }}
                          className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={addLeg}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0B1D39] hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" /> Add Another Connecting Train
            </button>

            <button
              type="submit"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-sm font-semibold shadow-sm"
            >
              Review & Confirm Journey
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="w-5 h-5" />
            <h2 className="text-lg font-bold text-[#0B1D39]">Confirm Multi-Leg Journey</h2>
          </div>

          <div className="space-y-3">
            {legs.map((l, i) => (
              <div
                key={i}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <TrainFront className="w-5 h-5 text-blue-600" />
                  <div>
                    <div className="text-sm font-bold text-[#0B1D39]">
                      Leg {i + 1}: {l.trainNumber} — {l.trainName}
                    </div>
                    <div className="text-xs text-slate-600">
                      {l.boardingStationName} ({l.boardingStationCode}) {l.departureTime} IST →{' '}
                      {l.destinationStationName} ({l.destinationStationCode}) {l.arrivalTime} IST
                    </div>
                  </div>
                </div>
                {i < legs.length - 1 ? (
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800">
                    Min buffer: {connSettings[i]?.minimumRequiredTransferMinutes} min
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-200 text-slate-700">
                    Final Destination
                  </span>
                )}
              </div>
            ))}
          </div>

          {legs.length >= 2 && (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <div>
                <h3 className="text-base font-bold text-[#0B1D39]">
                  Historical ML Connection Assessment
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Review historical risk for each connection before confirming your journey.
                </p>
              </div>

              {legs.slice(0, -1).map((incoming, idx) => {
                const outgoing = legs[idx + 1];

                const scheduledArrival =
                  `${incoming.arrivalDate}T${incoming.arrivalTime}:00+05:30`;

                const scheduledDeparture =
                  `${outgoing.boardingDate}T${outgoing.departureTime}:00+05:30`;

                const requiredBuffer =
                  connSettings[idx]?.minimumRequiredTransferMinutes ?? 20;

                return (
                  <div
                    key={JSON.stringify([
                      idx,
                      incoming.trainNumber,
                      outgoing.trainNumber,
                      incoming.destinationStationCode,
                      outgoing.boardingStationCode,
                      scheduledArrival,
                      scheduledDeparture,
                    ])}
                    className="space-y-2"
                  >
                    <div className="text-xs font-bold text-[#0B1D39]">
                      Connection {idx + 1}
                    </div>

                    {connSettings[idx]?.requiresStationChange ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                        Historical ML prediction is unavailable for connections requiring a change of physical station.
                      </div>
                    ) : (
                      <PrebookingRiskCard
                        firstTrainNumber={incoming.trainNumber}
                        secondTrainNumber={outgoing.trainNumber}
                        arrivalStationCode={incoming.destinationStationCode}
                        departureStationCode={outgoing.boardingStationCode}
                        scheduledArrival={scheduledArrival}
                        scheduledDeparture={scheduledDeparture}
                      />
                    )}

                    <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
                      Your configured transfer buffer is {requiredBuffer} minutes.
                      The historical model uses its own fixed 10-minute transfer
                      requirement. Its probability is not adjusted to your
                      personal transfer buffer.
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={activateImmediately}
              onChange={(e) => setActivateImmediately(e.target.checked)}
              className="rounded border-slate-300"
            />
            Start journey connection monitoring immediately after saving (demo data unless live verification is available)
          </label>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep('LEGS')}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
            >
              Back & Edit Legs
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCreateJourney}
              className="px-6 py-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-sm font-semibold disabled:opacity-50"
            >
              {submitting ? 'Creating & Assessing...' : 'Confirm & Protect Journey'}
            </button>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
