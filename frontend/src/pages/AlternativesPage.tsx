import { formatAlternativeStatus, alternativeVerificationNotice } from '../utils/alternativePresentation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Bus, Car, ExternalLink, Info, TrainFront } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { RiskBadge } from '../components/RiskBadge';
import { alternativesApi, extractApiError, journeyApi } from '../services/api';
import type { AlternativeOption, JourneyAggregate } from '../types';
import { formatUtcTime } from '../utils/risk';

export function AlternativesPage() {
  const { journeyId } = useParams<{ journeyId: string }>();
  const [agg, setAgg] = useState<JourneyAggregate | null>(null);
  const [alternatives, setAlternatives] = useState<AlternativeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!journeyId) return;
    async function load() {
      try {
        const [j, alts] = await Promise.all([
          journeyApi.get(journeyId!),
          alternativesApi.getForJourney(journeyId!),
        ]);
        setAgg(j);
        setAlternatives(alts);
      } catch (err) {
        setError(extractApiError(err));
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [journeyId]);

  const handleLoadForConnection = async (connectionId: string) => {
    setLoading(true);
    try {
      const alts = await alternativesApi.getForConnection(connectionId);
      setAlternatives(alts);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading recovery options...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={`/journeys/${journeyId}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4338CA] hover:underline mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Live Journey Monitor
          </Link>
          <h1 className="text-2xl font-bold text-[#0F172A]">Alternative Travel Recommendations</h1>
          <p className="text-sm text-slate-500">
            Ranked recovery strategies for {agg?.journey.title || 'your journey'}.
          </p>
        </div>
        {agg && <RiskBadge risk={agg.journey.overallRisk} />}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {agg && agg.connections.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {agg.connections.map((c) => (
            <button
              key={c.connectionId}
              onClick={() => handleLoadForConnection(c.connectionId)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:border-blue-400 text-xs font-semibold text-[#0B1D39]"
            >
              Find Options for Connection {c.connectionSequence}: {c.arrivalStationCode} →{' '}
              {c.departureStationCode}
            </button>
          ))}
        </div>
      )}

      {alternatives.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Click a connection button above to compute on-demand recovery options, or simulate a delay on the Live Monitor page.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {alternatives.map((alt) => {
            const Icon =
              alt.alternativeType === 'TAXI'
                ? Car
                : alt.alternativeType === 'PUBLIC_TRANSIT'
                  ? Bus
                  : TrainFront;

            return (
              <div
                key={alt.alternativeId}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4338CA] text-[11px] font-bold">
                      <Icon className="w-3.5 h-3.5" />
                      {alt.alternativeType.replace(/_/g, ' ')}
                    </span>
                    <span className={`text-xs font-bold ${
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

                  <h3 className="text-base font-bold text-[#0B1D39]">{alt.title}</h3>
                  <p className="text-xs text-slate-600">{alt.summary}</p>

                  <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                    <div className="p-2 rounded-lg bg-slate-50">
                      <div className="text-slate-400">Est. Departure</div>
                      <div className="font-semibold">{formatUtcTime(alt.estimatedDeparture)}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50">
                      <div className="text-slate-400">Est. Arrival</div>
                      <div className="font-semibold">{formatUtcTime(alt.estimatedArrival)}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50">
                      <div className="text-slate-400">Duration</div>
                      <div className="font-semibold">{alt.estimatedDurationMinutes} min</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50">
                      <div className="text-slate-400">Est. Cost / Transfers</div>
                      <div className="font-semibold">
                        {alt.estimatedCostInr ? `₹${alt.estimatedCostInr}` : 'Check fare'} ·{' '}
                        {alt.transferCount} transfer(s)
                      </div>
                    </div>
                  </div>

                  {alternativeVerificationNotice(alt) && (
                    <p className="text-[11px] leading-relaxed text-amber-800 bg-amber-50 rounded-lg p-2">
                      {alternativeVerificationNotice(alt)}
                    </p>
                  )}

                  {alt.metadata?.boardingCaveat && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex gap-2">
                      <Info className="w-4 h-4 shrink-0 text-amber-700" />
                      <span>{alt.metadata.boardingCaveat}</span>
                    </div>
                  )}

                  {alt.metadata?.seatAvailabilityNote && (
                    <div className="p-2.5 rounded-xl bg-slate-100 text-[11px] text-slate-700">
                      {alt.metadata.seatAvailabilityNote}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                  <span>
                    Provider: {alt.provider} {alt.isMockData ? '(Dev/Mock)' : ''}
                  </span>
                  {alt.metadata?.bookingUrl && (
                    <a
                      href={alt.metadata.bookingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                    >
                      Verify on IRCTC <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
