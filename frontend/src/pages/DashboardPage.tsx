import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Plus,
  Trash2,
  TrainFront,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { RiskBadge } from '../components/RiskBadge';
import { useAuth } from '../context/AuthContext';
import { extractApiError, journeyApi, notificationsApi } from '../services/api';
import type { AppNotification, JourneyAggregate } from '../types';
import { formatUtcTime } from '../utils/risk';

export function DashboardPage() {
  const { user } = useAuth();
  const [journeys, setJourneys] = useState<JourneyAggregate[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    try {
      const [jList, nList] = await Promise.all([journeyApi.list(), notificationsApi.list()]);
      setJourneys(jList);
      const validJourneyIds = new Set(jList.map((j) => j.journey.journeyId));
      setNotifications(nList.filter((n) => validJourneyIds.has(n.journeyId)).slice(0, 4));
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const handleDeleteJourney = async (e: React.MouseEvent, journeyId: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await journeyApi.remove(journeyId);
      setJourneys((prev) => prev.filter((j) => j.journey.journeyId !== journeyId));
      setNotifications((prev) => prev.filter((n) => n.journeyId !== journeyId));
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const activeJourneys = journeys.filter((j) => j.journey.journeyStatus === 'ACTIVE');
  const upcomingJourneys = journeys.filter((j) => j.journey.journeyStatus === 'UPCOMING');
  const completedJourneys = journeys.filter((j) => j.journey.journeyStatus === 'COMPLETED');

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        Loading your journey protection dashboard...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome & Hero Action */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] px-3 py-1 rounded-full mb-2">
            <Activity className="w-3.5 h-3.5 text-[#10B981]" />
            {activeJourneys.length > 0
              ? `${activeJourneys.length} Active Journey Monitored`
              : 'Ready to Protect Your Connections'}
          </span>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            Welcome back, {user?.fullName || 'Traveller'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor multi-leg connections, evaluate delay risks early, and keep recovery options ready.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/trains"
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-indigo-200 bg-[#EEF2FF] hover:bg-indigo-100 text-[#4338CA] text-sm font-semibold transition-colors"
          >
            Search Trains
          </Link>
          <Link
            to="/journeys/new"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            Protect New Journey
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Status Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Active Journeys</div>
          <div className="text-2xl font-bold text-[#0F172A] mt-1">{activeJourneys.length}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Upcoming Journeys</div>
          <div className="text-2xl font-bold text-[#0F172A] mt-1">{upcomingJourneys.length}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Completed</div>
          <div className="text-2xl font-bold text-[#0F172A] mt-1">{completedJourneys.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Journeys Column */}
        <div className="lg:col-span-2 space-y-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0F172A]">Active & Upcoming Journeys</h2>
            </div>

            {activeJourneys.length === 0 && upcomingJourneys.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center">
                <TrainFront className="w-10 h-10 text-[#4338CA] mx-auto mb-3" />
                <h3 className="text-sm font-semibold text-[#0F172A]">No journeys saved yet</h3>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  Search for your trains and add connecting legs so RailAware can monitor your route and alert you if a connection is at risk.
                </p>
                <Link
                  to="/trains"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4338CA] text-white text-xs font-semibold hover:bg-[#3730A3]"
                >
                  <Plus className="w-4 h-4" /> Search & Add Trains
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {[...activeJourneys, ...upcomingJourneys].map((agg) => (
                  <Link
                    key={agg.journey.journeyId}
                    to={`/journeys/${agg.journey.journeyId}`}
                    className="block bg-white rounded-2xl border border-slate-200 hover:border-[#4338CA] hover:shadow-md transition-all p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                          <span className="px-2 py-0.5 rounded-full bg-[#EEF2FF] font-semibold text-[#4338CA]">
                            {agg.journey.journeyStatus}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" /> {agg.journey.journeyDate}
                          </span>
                          <span>
                            {agg.legs.length} train(s) · {agg.connections.length} connection(s)
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-[#0F172A]">
                          {agg.journey.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2">
                        <RiskBadge risk={agg.journey.overallRisk} />
                        <button
                          type="button"
                          onClick={(e) => handleDeleteJourney(e, agg.journey.journeyId)}
                          title="Delete journey"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Per-Train Details Inside Dashboard Card */}
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      {agg.legs.map((leg) => (
                        <div
                          key={leg.legId}
                          className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-bold text-[#0F172A]">
                              {leg.trainNumber} — {leg.trainName}
                            </div>
                            <div className="text-slate-600 mt-0.5">
                              {leg.boardingStationName} ({leg.boardingStationCode}) →{' '}
                              {leg.destinationStationName} ({leg.destinationStationCode})
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px]">
                            <div>
                              <span className="text-slate-400">Dep:</span>{' '}
                              <strong className="text-[#0F172A]">
                                {formatUtcTime(leg.scheduledDeparture)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-400">Sched Arr:</span>{' '}
                              <strong className="text-[#0F172A]">
                                {formatUtcTime(leg.scheduledArrival)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-400">Delay:</span>{' '}
                              <strong
                                className={
                                  leg.delayMinutes > 0 ? 'text-orange-600' : 'text-[#10B981]'
                                }
                              >
                                {leg.delayMinutes > 0 ? `+${leg.delayMinutes}m` : 'On time'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-400">New Arr:</span>{' '}
                              <strong className="text-[#0F172A]">
                                {formatUtcTime(leg.predictedArrival || leg.estimatedArrival || leg.scheduledArrival)}
                              </strong>
                            </div>
                            {typeof leg.distanceKm === 'number' && leg.distanceKm > 0 && (
                              <div>
                                <span className="text-slate-400">Dist:</span>{' '}
                                <strong className="text-[#0F172A]">{leg.distanceKm} km</strong>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4338CA]">
                        Open Live Monitor <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {completedJourneys.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-[#0F172A]">Completed Journeys</h2>
              <div className="space-y-2">
                {completedJourneys.map((agg) => (
                  <Link
                    key={agg.journey.journeyId}
                    to={`/journeys/${agg.journey.journeyId}`}
                    className="flex items-center justify-between bg-white rounded-xl border border-slate-200 px-4 py-3 hover:border-[#4338CA]"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                      <div>
                        <div className="text-sm font-semibold text-[#0F172A]">
                          {agg.journey.title}
                        </div>
                        <div className="text-xs text-slate-500">{agg.journey.journeyDate}</div>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-[#4338CA]">View Details →</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Recent Notifications Column */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A]">Connection Alerts</h2>
            <Link to="/notifications" className="text-xs font-semibold text-[#4338CA] hover:underline">
              View all
            </Link>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
            {notifications.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                No alerts yet. Alerts appear only when a saved connection becomes at risk or a platform changes.
              </div>
            ) : (
              notifications.map((n) => (
                <Link
                  key={n.notificationId}
                  to={`/journeys/${n.journeyId}`}
                  className={`block p-3 rounded-xl border ${
                    n.readStatus ? 'border-slate-100 bg-[#F8FAFC]' : 'border-indigo-200 bg-[#EEF2FF]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <RiskBadge risk={n.riskLevel} />
                    <span className="text-[10px] text-slate-400">
                      {new Date(n.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#0F172A]">{n.title}</div>
                  <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
