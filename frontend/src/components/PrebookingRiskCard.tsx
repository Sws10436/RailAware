
import { useEffect, useState } from 'react';
import {
  predictionApi,
  extractApiError,
} from '../services/api';

import type {
  PrebookingRiskResponse,
} from '../services/api';

interface PrebookingRiskCardProps {
  firstTrainNumber: string;
  secondTrainNumber: string;
  arrivalStationCode: string;
  departureStationCode: string;
  scheduledArrival: string;
  scheduledDeparture: string;
}

interface PredictionState {
  requestKey: string;
  result: PrebookingRiskResponse | null;
  error: string | null;
  loading: boolean;
}

const CAUTION_MESSAGES: Record<string, string> = {
  historical_dataset_not_current:
    'The journey date is beyond the historical dataset. This estimate does not reflect current railway conditions.',

  limited_history:
    'Limited historical observations are available for this connection.',

  unseen_category:
    'One or more train or station categories were not seen during model training.',
};

export function PrebookingRiskCard({
  firstTrainNumber,
  secondTrainNumber,
  arrivalStationCode,
  departureStationCode,
  scheduledArrival,
  scheduledDeparture,
}: PrebookingRiskCardProps) {
  const firstTrain = firstTrainNumber.trim();
  const secondTrain = secondTrainNumber.trim();

  const arrivalStation =
    arrivalStationCode.trim().toUpperCase();

  const departureStation =
    departureStationCode.trim().toUpperCase();

  const arrivalMs =
    new Date(scheduledArrival).getTime();

  const departureMs =
    new Date(scheduledDeparture).getTime();

  const validTimestamps =
    Number.isFinite(arrivalMs) &&
    Number.isFinite(departureMs);

  const gapMinutes = validTimestamps
    ? (departureMs - arrivalMs) / 60000
    : 0;

  const requestKey = JSON.stringify([
    firstTrain,
    secondTrain,
    arrivalStation,
    departureStation,
    scheduledArrival,
    scheduledDeparture,
  ]);

  const [attempt, setAttempt] = useState(0);

  const [state, setState] =
    useState<PredictionState>({
      requestKey: '',
      result: null,
      error: null,
      loading: false,
    });

  let unavailableReason: string | null = null;

  if (
    !firstTrain ||
    !secondTrain ||
    !arrivalStation ||
    !departureStation
  ) {
    unavailableReason =
      'Select both trains and their connection station.';
  } else if (!validTimestamps) {
    unavailableReason =
      'Valid scheduled arrival and departure times are required.';
  } else if (firstTrain === secondTrain) {
    unavailableReason =
      'Historical connection risk requires two different trains.';
  } else if (
    arrivalStation !== departureStation
  ) {
    unavailableReason =
      'The historical ML model currently supports same-station connections only.';
  } else if (
    gapMinutes < 15 ||
    gapMinutes > 180
  ) {
    unavailableReason =
      'The historical model supports scheduled connection gaps between 15 and 180 minutes.';
  }

  const canPredict = unavailableReason === null;

  useEffect(() => {
    if (!canPredict || attempt === 0) {
      return;
    }

    const controller = new AbortController();

    let active = true;

    setState({
      requestKey,
      result: null,
      error: null,
      loading: true,
    });

    async function loadPrediction() {
      try {
        const prediction =
          await predictionApi.getPrebookingRisk(
            {
              first_train_number: firstTrain,
              second_train_number: secondTrain,
              station_code: arrivalStation,
              scheduled_arrival:
                new Date(arrivalMs).toISOString(),
              scheduled_departure:
                new Date(departureMs).toISOString(),
            },
            controller.signal,
          );

        if (!active) return;

        setState({
          requestKey,
          result: prediction,
          error: null,
          loading: false,
        });
      } catch (err) {
        if (
          !active ||
          controller.signal.aborted
        ) {
          return;
        }

        setState({
          requestKey,
          result: null,
          error: extractApiError(err),
          loading: false,
        });
      }
    }

    void loadPrediction();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    attempt,
    canPredict,
    requestKey,
    firstTrain,
    secondTrain,
    arrivalStation,
    arrivalMs,
    departureMs,
  ]);

  const currentState =
    state.requestKey === requestKey
      ? state
      : null;

  const result = currentState?.result ?? null;
  const loading = currentState?.loading ?? false;
  const error = currentState?.error ?? null;

  const riskPercentage =
    result?.missed_connection_risk_pct ?? 0;

  const riskColor = result?.risk_flag
    ? 'text-orange-700'
    : 'text-emerald-700';

  const progressColor = result?.risk_flag
    ? 'bg-orange-500'
    : 'bg-emerald-500';

  const cautionMessages = result
    ? Array.from(
        new Set([
          ...result.caution_reasons.map(
            (reason) =>
              CAUTION_MESSAGES[reason] ||
              reason.replace(/_/g, ' '),
          ),

          ...(result.history_beyond_dataset
            ? [
                CAUTION_MESSAGES
                  .historical_dataset_not_current,
              ]
            : []),

          ...(result.limited_history
            ? [
                CAUTION_MESSAGES.limited_history,
              ]
            : []),

          ...(result.has_unseen_category
            ? [
                CAUTION_MESSAGES.unseen_category,
              ]
            : []),
        ]),
      )
    : [];

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      aria-label="Historical connection risk"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#0B1D39]">
            Historical Connection Risk
          </h3>

          <p className="mt-1 text-xs text-slate-500">
            Pre-booking assessment using LightGBM
          </p>
        </div>

        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
          HISTORICAL ML
        </span>
      </div>

      <div className="mt-3 text-xs font-medium text-slate-600">
        {firstTrain || 'First train'}
        {' → '}
        {secondTrain || 'Connecting train'}

        {arrivalStation
          ? ` · ${arrivalStation}`
          : ''}
      </div>

      {validTimestamps && (
        <div className="mt-2 text-xs text-slate-500">
          Scheduled connection gap:{' '}
          <span className="font-semibold text-slate-700">
            {Math.round(gapMinutes)} minutes
          </span>
        </div>
      )}

      {!canPredict && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          {unavailableReason}
        </div>
      )}

      {canPredict && !result && !loading && (
        <button
          type="button"
          onClick={() =>
            setAttempt((value) => value + 1)
          }
          className="mt-4 w-full rounded-xl bg-[#0B1D39] px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-90"
        >
          {error
            ? 'Retry Historical Risk Prediction'
            : 'Check Historical Connection Risk'}
        </button>
      )}

      {canPredict && loading && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600"
        >
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-[#0B1D39]" />

          Calculating historical connection risk...
        </div>
      )}

      {canPredict && error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
        >
          <p className="font-semibold">
            Prediction unavailable
          </p>

          <p className="mt-1">
            {error}
          </p>

          <p className="mt-1">
            No substitute or fabricated risk
            percentage has been displayed.
          </p>
        </div>
      )}

      {canPredict && result && (
        <div
          className="mt-4"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <div
                className={`text-3xl font-bold ${riskColor}`}
              >
                {riskPercentage.toFixed(2)}%
              </div>

              <p className="mt-1 text-xs text-slate-500">
                Estimated transfer-infeasibility
                probability
              </p>
            </div>

            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                result.risk_flag
                  ? 'bg-orange-50 text-orange-700'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {result.risk_flag
                ? 'MODEL RISK FLAG'
                : 'BELOW MODEL THRESHOLD'}
            </span>
          </div>

          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-label="Estimated historical risk"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={riskPercentage}
          >
            <div
              className={`h-full rounded-full transition-all ${progressColor}`}
              style={{
                width: `${riskPercentage}%`,
              }}
            />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] text-slate-500">
                Incoming train history
              </p>

              <p className="mt-1 text-lg font-bold text-[#0B1D39]">
                {result.first_history_count}
              </p>

              <p className="text-[10px] text-slate-500">
                Observations
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] text-slate-500">
                Connecting train history
              </p>

              <p className="mt-1 text-lg font-bold text-[#0B1D39]">
                {result.second_history_count}
              </p>

              <p className="text-[10px] text-slate-500">
                Observations
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] text-slate-500">
                Scheduled transfer
              </p>

              <p className="mt-1 text-sm font-bold text-[#0B1D39]">
                {Math.round(gapMinutes)} min
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] text-slate-500">
                Model transfer requirement
              </p>

              <p className="mt-1 text-sm font-bold text-[#0B1D39]">
                {result.required_transfer_min} min
              </p>
            </div>
          </div>

          {(result.requires_caution ||
            cautionMessages.length > 0) && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-semibold text-amber-800">
                Prediction Reliability Warning
              </p>

              {cautionMessages.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-800">
                  {cautionMessages.map(
                    (message) => (
                      <li key={message}>
                        {message}
                      </li>
                    ),
                  )}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-amber-800">
                  Interpret this prediction with
                  additional caution.
                </p>
              )}
            </div>
          )}

          <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <p>
              Model: {result.modelVersion}
            </p>

            <p>
              Railway zone: {result.railway_zone}
            </p>

            <p>
              Calibration: {result.calibration_method}
            </p>

            <p>
              Source: Trained historical ML model
            </p>

            <p>
              Classification threshold:{' '}
              {(
                result.classification_threshold * 100
              ).toFixed(2)}
              %
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              setAttempt((value) => value + 1)
            }
            className="mt-3 text-xs font-semibold text-[#0B1D39] hover:underline"
          >
            Recalculate prediction
          </button>
        </div>
      )}

      <div className="mt-4 rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
        Based on September 2024 historical railway
        observations. The model estimates whether
        the actual transfer gap may fall below its
        required transfer time. It does not directly
        measure passenger boarding outcomes, current
        fog conditions, live train delays or ticket
        availability. A low estimate does not
        guarantee a successful connection.
      </div>
    </section>
  );
}

export default PrebookingRiskCard;
