
import { Clock, Info, ShieldCheck } from 'lucide-react';
import type { PredictionRecord } from '../types';

interface PredictionProvenanceProps {
  prediction?: PredictionRecord;
}

function formatArrival(value?: string): string {
  if (!value) return 'Unavailable';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Unavailable';
  }

  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date) + ' IST'
  );
}

export function PredictionProvenance({
  prediction,
}: PredictionProvenanceProps) {
  if (!prediction) {
    return (
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        Prediction details are unavailable.
        Refresh the assessment to obtain the latest results.
      </div>
    );
  }

  const trainedArrival =
    prediction.etaIsTrainedModelPrediction === true &&
    prediction.etaIsMockPrediction === false &&
    prediction.etaPredictionMethod ===
      'station_quantile_model';

  const timetableBaseline =
    prediction.etaPredictionMethod ===
    'timetable_baseline';

  const mockArrival =
    prediction.etaIsMockPrediction === true;

  const ruleBasedRisk =
    prediction.riskPredictionMethod ===
    'rule_based_connection_assessment';

  const liveVerified =
    prediction.isLiveDataVerified === true;

  const quantileTimes = [
    prediction.arrivalP10,
    prediction.arrivalP50,
    prediction.arrivalP90,
  ].map((value) =>
    value ? Date.parse(value) : Number.NaN,
  );

  const hasQuantiles =
    trainedArrival &&
    quantileTimes.every(Number.isFinite) &&
    quantileTimes[0] <= quantileTimes[1] &&
    quantileTimes[1] <= quantileTimes[2];

  const arrivalMethod = trainedArrival
    ? 'Trained LightGBM arrival model'
    : timetableBaseline
      ? 'Timetable-based estimate'
      : mockArrival
        ? 'Simulated arrival estimate'
        : 'Arrival method unverified';

  const riskMethod = ruleBasedRisk
    ? 'Rule-based connection assessment'
    : prediction.isMockPrediction
      ? 'Legacy mock assessment'
      : 'Assessment method unverified';

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold text-slate-800">
          Prediction Details
        </div>

        <span
          className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
            liveVerified
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-amber-100 text-amber-800'
          }`}
        >
          {liveVerified
            ? 'Live data verified'
            : 'Live data not verified'}
        </span>
      </div>

      <div className="space-y-2 text-xs">

        <div className="flex items-start gap-2">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />

          <div>
            <div className="font-semibold text-slate-800">
              Arrival prediction
            </div>

            <div className="text-slate-600">
              {arrivalMethod}
            </div>

            <div className="mt-0.5 font-medium text-slate-800">
              {formatArrival(
                prediction.predictedArrival,
              )}
            </div>

            {prediction.etaModelVersion && (
              <div className="mt-0.5 text-[10px] text-slate-500">
                Model: {prediction.etaModelVersion}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />

          <div>
            <div className="font-semibold text-slate-800">
              Connection risk
            </div>

            <div className="text-slate-600">
              {riskMethod}
            </div>

            <div className="mt-0.5 text-[10px] text-slate-500">
              Model: {prediction.modelVersion}
            </div>

            {prediction.riskProbabilityIsCalibrated !== true && (
              <div className="mt-1 text-[11px] text-slate-600">
                Risk classifications are not calibrated
                missed-connection probabilities.
              </div>
            )}
          </div>
        </div>

      </div>

      {hasQuantiles && (
        <div className="space-y-2 border-t border-slate-200 pt-3">

          <div className="text-xs font-semibold text-slate-800">
            Arrival uncertainty
          </div>

          <div className="grid grid-cols-3 gap-2">

            <div className="rounded-lg border border-slate-200 bg-white p-2">
              <div className="text-[10px] text-slate-500">
                P10
              </div>
              <div className="text-xs font-semibold text-slate-800">
                {formatArrival(prediction.arrivalP10)}
              </div>
            </div>

            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2">
              <div className="text-[10px] text-indigo-600">
                P50 (Median)
              </div>
              <div className="text-xs font-semibold text-indigo-900">
                {formatArrival(prediction.arrivalP50)}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-2">
              <div className="text-[10px] text-slate-500">
                P90
              </div>
              <div className="text-xs font-semibold text-slate-800">
                {formatArrival(prediction.arrivalP90)}
              </div>
            </div>

          </div>

          <p className="text-[10px] text-slate-500">
            Nominal 80% prediction interval.
            Actual coverage may differ under current
            railway conditions.
          </p>

        </div>
      )}

      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">

        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />

        <div className="space-y-1 text-[11px] leading-relaxed text-amber-900">

          {!liveVerified && (
            <p>
              Railway observations are not live-verified.
              This assessment must not be treated as
              confirmed train running information.
            </p>
          )}

          {prediction.etaWarning && (
            <p>{prediction.etaWarning}</p>
          )}

          {!trainedArrival && !prediction.etaWarning && (
            <p>
              Trained arrival inference has not been
              verified for this assessment.
            </p>
          )}

          <p>
            Estimates are advisory, not guarantees.
            Confirm train status and platform details
            through official railway sources.
          </p>

        </div>
      </div>

      <div className="text-[10px] text-slate-500">
        Assessed: {formatArrival(prediction.createdAt)}
      </div>

    </div>
  );
}

export default PredictionProvenance;
