import type { RiskLevel } from '../types';

export const RISK_COPY: Record<
  RiskLevel,
  {
    label: string;
    description: string;
    badgeClass: string;
    borderClass: string;
    dotClass: string;
  }
> = {
  LOW: {
    label: 'LOW RISK',
    description: 'The connection appears safe (estimate).',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    borderClass: 'border-emerald-200',
    dotClass: 'bg-emerald-500',
  },

  MODERATE: {
    label: 'MODERATE RISK',
    description: 'The passenger should monitor the journey (estimate).',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    borderClass: 'border-amber-200',
    dotClass: 'bg-amber-500',
  },

  HIGH: {
    label: 'HIGH RISK',
    description:
      'The passenger may miss the next connecting train. Alternative options should be prepared.',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    borderClass: 'border-orange-300',
    dotClass: 'bg-orange-500',
  },

  CRITICAL: {
    label: 'CRITICAL RISK',
    description:
      'The passenger is at serious risk of missing the connection. Immediate alternative travel recommendations and notifications should be provided.',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
    borderClass: 'border-red-300',
    dotClass: 'bg-red-600',
  },

  UNKNOWN: {
    label: 'UNKNOWN',
    description:
      'Insufficient or stale train data. Cannot verify safe connection margin.',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    borderClass: 'border-slate-300',
    dotClass: 'bg-slate-500',
  },
};

// Indian Standard Time = UTC + 5 hours 30 minutes.
const IST_OFFSET_MS = 330 * 60000;

export function formatIstTime(iso?: string): string {
  if (!iso) return '—';

  const d = new Date(iso);

  if (Number.isNaN(d.getTime())) return iso;

  const ist = new Date(d.getTime() + IST_OFFSET_MS);

  return ist.toISOString().slice(11, 16) + ' IST';
}

// Preserve compatibility with existing frontend imports.
export function formatUtcTime(iso?: string): string {
  return formatIstTime(iso);
}

export function formatShortDateTime(iso?: string): string {
  if (!iso) return '—';

  const d = new Date(iso);

  if (Number.isNaN(d.getTime())) return iso;

  const ist = new Date(d.getTime() + IST_OFFSET_MS);

  const date = ist.toISOString().slice(0, 10);
  const time = ist.toISOString().slice(11, 16);

  return `${date} ${time} IST`;
}