"use client";

import Link from "next/link";
import { type MouseEvent as ReactMouseEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import { fetchApi, getApiBaseUrl } from "@/lib/api";
import { clearAuthSession, getAuthSession, type AuthSession } from "@/lib/auth";
import {
  formatDateShort,
  formatDayName,
  formatDistanceKm,
  formatPace,
  localizeActivityType,
} from "@/lib/activity-presentation";
import {
  buildSessionHeadline,
  getActiveTrainingWeek,
  getSessionTypeClassName,
  localizePhase,
} from "@/lib/training-presentation";

type UserResponse = {
  created_at?: string | null;
  first_name?: string | null;
  id: number;
  last_name?: string | null;
  profile?: {
    fitness_level?: string | null;
    max_heart_rate?: number | null;
    resting_heart_rate?: number | null;
    running_days_per_week?: number | null;
    weekly_target_distance?: number | null;
  } | null;
  strava_athlete_id: number;
  username?: string | null;
};

type ActivityResponse = {
  average_heartrate?: number | null;
  distance: number;
  id: number;
  moving_time: number;
  name?: string | null;
  start_date: string;
  total_elevation_gain?: number | null;
  type?: string | null;
};

type TrainingSessionResponse = {
  id: number;
  goal?: string | null;
  actual_distance_km?: number | null;
  day: string;
  planned_distance_km?: number | null;
  planned_duration_min?: number | null;
  session_type: string;
  status: string;
  target_pace_max?: string | null;
  target_pace_min?: string | null;
};

type TrainingWeekResponse = {
  adaptation_action?: string | null;
  adaptation_reason?: string | null;
  focus?: string | null;
  phase: string;
  sessions: TrainingSessionResponse[];
  target_distance_km: number;
  week_number: number;
};

type TrainingPlanResponse = {
  duration_weeks?: number;
  goal?: string;
  goal_date?: string;
  weeks: TrainingWeekResponse[];
};

type DashboardState = {
  activities: ActivityResponse[];
  currentWeek: TrainingWeekResponse | null;
  plan: TrainingPlanResponse | null;
  session: AuthSession;
  user: UserResponse;
};

type WeekBucket = {
  dailyDistanceKm: number[];
  distanceKm: number;
  key: string;
  label: string;
  runCount: number;
  startDate: Date;
};

type HrZoneAggregate = {
  buckets: Array<{
    activityCount: number;
    label: string;
    lowerBpm: number | null;
    share: number;
    timeMinutes: number;
    upperBpm: number | null;
  }>;
  dominantLabel: string;
  recentActivityCount: number;
  source: "profile" | "personal_distribution";
};

type PersonalBests = {
  bestWeekDistanceKm: number | null;
  fastestPaceSec: number | null;
  longestRunKm: number | null;
};

type PlanProgress = {
  completedCount: number;
  currentWeekCompletedCount: number;
  currentWeekTotalCount: number;
  totalCount: number;
};

const DASHBOARD_ACTIVITY_LIMIT = 120;
const DASHBOARD_WEEKS = 8;

export default function DashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dashboardState, setDashboardState] = useState<DashboardState | null>(null);

  useEffect(() => {
    const session = getAuthSession();
    if (session === null) {
      router.replace("/");
      return;
    }
    const activeSession = session;

    let active = true;

    async function loadDashboard() {
      try {
        const [user, activities, plan] = await Promise.all([
          fetchApi<UserResponse>(`/users/${activeSession.userId}`),
          fetchApi<ActivityResponse[]>(
            `/activities?user_id=${activeSession.userId}&limit=${DASHBOARD_ACTIVITY_LIMIT}`,
          ),
          loadActiveTrainingPlan(activeSession.userId),
        ]);

        if (!active) {
          return;
        }

        setDashboardState({
          activities: sortActivitiesByDate(activities),
          currentWeek: getActiveTrainingWeek(plan),
          plan,
          session: activeSession,
          user,
        });
        setLoading(false);
      } catch (error) {
        if (!active) {
          return;
        }

        setErrorMessage(error instanceof Error ? error.message : "Gagal memuat dasbor.");
        setLoading(false);
      }
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [router]);

  function handleLogout() {
    clearAuthSession();
    router.replace("/");
  }

  const user = dashboardState?.user ?? null;
  const activities = dashboardState?.activities ?? [];
  const runActivities = filterRunActivities(activities);
  const weeklyBuckets = buildWeeklyBuckets(runActivities, DASHBOARD_WEEKS);
  const currentWeekBucket = weeklyBuckets[weeklyBuckets.length - 1] ?? null;
  const recentActivities = activities.slice(0, 6);
  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  const titleName = displayName || user?.username || "Pelari";
  const weeklyBaselineDistance = average(weeklyBuckets.map((bucket) => bucket.distanceKm));
  const weeklyDistanceDelta = calculateDelta(
    currentWeekBucket?.distanceKm ?? 0,
    weeklyBaselineDistance,
  );
  const activeWeekStreak = calculateActiveWeekStreak(weeklyBuckets);
  const activeWeekCount = weeklyBuckets.filter((bucket) => bucket.runCount > 0).length;
  const averageRunsPerWeek = average(weeklyBuckets.map((bucket) => bucket.runCount));
  const longestBreakDays = calculateLongestBreakDays(runActivities);
  const daysSinceLastRun = calculateDaysSinceLastRun(runActivities);
  const hrZoneAggregate = buildHrZoneAggregate(runActivities, user?.profile ?? null);
  const personalBests = buildPersonalBests(runActivities, weeklyBuckets);
  const plan = dashboardState?.plan ?? null;
  const currentWeek = dashboardState?.currentWeek ?? null;
  const planProgress = buildPlanProgress(plan, currentWeek);
  const nextSession = getNextPlannedSession(currentWeek);
  const profileStatus = user?.profile ? "Profil lengkap" : "Profil belum lengkap";
  const targetDistance = user?.profile?.weekly_target_distance ?? null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="dashboard" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-6 py-10">
        <div className="mb-6 max-w-4xl">
          <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Dashboard</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
            {loading ? "Memuat dasbor..." : `Hai, ${titleName}`}
          </h1>
        </div>

        {errorMessage ? (
          <Notice title="Gagal memuat data dasbor.">{errorMessage}</Notice>
        ) : null}

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <MetricCard
            hint={
              loading
                ? "Menyiapkan volume mingguan..."
                : `Baseline 8 minggu Anda: ${formatDistanceKm(weeklyBaselineDistance)} km`
            }
            label="Volume Minggu Ini"
            value={loading ? "..." : `${formatDistanceKm(currentWeekBucket?.distanceKm ?? 0)} km`}
            subvalue={loading ? undefined : formatDeltaLabel(weeklyDistanceDelta, "vs pola mingguan pribadi")}
          />
          <MetricCard
            hint={
              loading
                ? "Membaca ritme latihan..."
                : `${activeWeekCount}/${DASHBOARD_WEEKS} minggu terakhir terisi aktivitas lari`
            }
            label="Ritme Latihan"
            value={loading ? "..." : `${activeWeekStreak} minggu aktif`}
            subvalue={
              loading
                ? undefined
                : `${formatCompactNumber(averageRunsPerWeek)} lari/minggu / jeda terpanjang ${longestBreakDays} hari`
            }
          />
          <MetricCard
            hint={
              loading
                ? "Memuat progres plan..."
                : currentWeek
                  ? `${planProgress.currentWeekCompletedCount}/${planProgress.currentWeekTotalCount} sesi minggu ini selesai`
                  : "Belum ada plan aktif"
            }
            label="Progres Plan"
            progress={planProgress.totalCount > 0 ? Math.round((planProgress.completedCount / planProgress.totalCount) * 100) : undefined}
            value={
              loading
                ? "..."
                : planProgress.totalCount > 0
                  ? `${planProgress.completedCount}/${planProgress.totalCount} sesi`
                  : "Belum ada"
            }
            subvalue={loading ? undefined : currentWeek?.focus || plan?.goal || "Hubungkan plan untuk melihat progres"}
          />
        </section>

        <div className="grid gap-4 xl:grid-cols-3">
          <SectionCard
            className="xl:col-span-2"
            subtitle="Jarak mingguan dibanding pola 8 minggu terakhir Anda sendiri"
            title="Tren Volume Mingguan"
          >
            {runActivities.length > 0 ? (
              <>
                <WeeklyVolumeChart weeks={weeklyBuckets} />
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <InlineStat
                    label="Minggu ini"
                    value={`${formatDistanceKm(currentWeekBucket?.distanceKm ?? 0)} km`}
                  />
                  <InlineStat
                    label="Rata-rata pribadi"
                    value={`${formatDistanceKm(average(weeklyBuckets.map((bucket) => bucket.distanceKm)))} km`}
                  />
                  <InlineStat
                    label="Pekan terbaik"
                    value={`${formatDistanceKm(personalBests.bestWeekDistanceKm ?? 0)} km`}
                  />
                </div>
              </>
            ) : (
              <EmptyPanel
                body="Impor aktivitas lari agar tren mingguan personal Anda mulai terbentuk."
                title="Belum ada tren volume."
              />
            )}
          </SectionCard>

          <SectionCard
              action={
                <Link
                  href="/training"
                  className="rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                >
                Buka rencana latihan
                </Link>
              }
            className="min-h-[22rem]"
            subtitle=""
            title="Rencana Latihan"
          >
            <div className="rounded-[1.35rem] border border-zinc-800 bg-zinc-950/55 px-4 py-3.5">
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Goal latihan</div>
              <div className="mt-2 text-base font-medium text-zinc-100">
                {plan?.goal || "Belum ada goal aktif"}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <InlineStat
                label="Minggu aktif"
                value={currentWeek ? `Minggu ${currentWeek.week_number}` : "-"}
              />
              <InlineStat
                label="Fase plan"
                value={currentWeek ? localizePhase(currentWeek.phase) : "-"}
              />
              <InlineStat
                label="Target minggu"
                value={currentWeek ? `${formatDistanceKm(currentWeek.target_distance_km)} km` : "-"}
              />
              <InlineStat
                label="Sesi selesai"
                value={
                  currentWeek
                    ? `${planProgress.currentWeekCompletedCount}/${planProgress.currentWeekTotalCount}`
                    : "-"
                }
              />
            </div>

            <div className={`mt-3 rounded-[1.5rem] border p-4 ${getNextSessionCardClassName(nextSession?.session_type)}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs uppercase tracking-[0.18em] text-zinc-500">Latihan berikutnya</div>
                  {nextSession ? (
                    <span className={`mt-3 inline-flex rounded-full px-3 py-1 text-[11px] uppercase tracking-[0.16em] ${getSessionTypeClassName(nextSession.session_type)}`}>
                      {localizeActivityType(nextSession.session_type)}
                    </span>
                  ) : null}
                </div>
                {nextSession ? (
                  <div className="text-right text-xs uppercase tracking-[0.16em] text-zinc-500">
                    {formatDayName(nextSession.day)}
                  </div>
                ) : null}
              </div>

              {nextSession ? (
                <>
                  <div className="mt-4 text-lg font-semibold tracking-tight text-zinc-50">
                    {buildSessionHeadline(nextSession)}
                  </div>
                  <p className="mt-2 text-sm leading-6 text-zinc-300">
                    {nextSession.goal || formatSessionSummary(nextSession)}
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <CompactInfoChip
                      label="Durasi"
                      value={
                        nextSession.planned_duration_min != null
                          ? `${Math.round(nextSession.planned_duration_min)} menit`
                          : "-"
                      }
                    />
                    <CompactInfoChip
                      label="Target"
                      value={
                        nextSession.target_pace_min && nextSession.target_pace_max
                          ? `${nextSession.target_pace_min}-${nextSession.target_pace_max}`
                          : nextSession.planned_distance_km != null
                            ? `${formatDistanceKm(nextSession.planned_distance_km)} km`
                            : "-"
                      }
                    />
                  </div>

                  <Link
                    href={`/training/sessions/${nextSession.id}`}
                    className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-zinc-100 px-4 text-sm font-medium text-zinc-950 transition hover:bg-white"
                  >
                    {getSessionAccessLabel(nextSession)}
                  </Link>
                </>
              ) : (
                <p className="mt-3 text-sm leading-7 text-zinc-300">
                  Belum ada sesi berikutnya yang terjadwal.
                </p>
              )}
            </div>
          </SectionCard>

          <SectionCard
            className="min-h-[22rem]"
            subtitle="Warna mengikuti jarak relatif terhadap pola Anda, bukan target global"
            title="Konsistensi 8 Minggu"
          >
            {runActivities.length > 0 ? (
              <>
                <ConsistencyHeatmap weeks={weeklyBuckets} />
                <div className="mt-4 text-sm leading-6 text-zinc-500">
                  {daysSinceLastRun === null
                    ? "Belum ada aktivitas terakhir untuk menghitung jeda."
                    : `Jeda sejak lari terakhir: ${daysSinceLastRun} hari / rata-rata ${formatCompactNumber(averageRunsPerWeek)} lari per minggu.`}
                </div>
              </>
            ) : (
              <EmptyPanel
                body="Heatmap akan muncul otomatis setelah aktivitas lari mulai terisi."
                title="Belum ada ritme latihan."
              />
            )}
          </SectionCard>

          <SectionCard
            className="min-h-[22rem]"
            subtitle=""
            title="Agregat Zona HR"
          >
            {hrZoneAggregate ? (
              <>
                <HrZoneAggregateChart aggregate={hrZoneAggregate} />
                <div className="mt-4 text-sm leading-6 text-zinc-500">
                  Zona yang paling sering Anda isi belakangan adalah <span className="text-zinc-300">{hrZoneAggregate.dominantLabel}</span>.{" "}
                  Ini dihitung dari durasi lari pada aktivitas terakhir yang punya data heart rate.
                </div>
              </>
            ) : (
              <EmptyPanel
                body="Perlu beberapa aktivitas lari dengan data heart rate agar zona yang paling sering Anda isi bisa terlihat."
                title="Data HR belum cukup."
              />
            )}
          </SectionCard>

          <SectionCard
            action={
              <Link
                href="/activities"
                className="rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              >
                Lihat semua
              </Link>
            }
            className=""
            subtitle=""
            title="Aktivitas Terbaru"
          >
            {recentActivities.length > 0 ? (
              <div className="mt-6 space-y-2">
                {recentActivities.map((activity) => (
                  <button
                    key={activity.id}
                    type="button"
                    onClick={() => router.push(`/activities/${activity.id}`)}
                    className="flex w-full items-center justify-between gap-4 rounded-[1.35rem] border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-left transition hover:border-zinc-700 hover:bg-zinc-950"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-base font-medium text-zinc-100">
                        {activity.name || localizeActivityType(activity.type)}
                      </div>
                      <div className="mt-1 text-sm text-zinc-500">
                        {formatDateShort(activity.start_date)} / {localizeActivityType(activity.type)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-medium text-zinc-100">
                        {formatDistanceKm(activity.distance / 1000)} km
                      </div>
                      <div className="mt-1 text-sm text-zinc-500">
                        {formatPace(activity.distance, activity.moving_time)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyPanel
                body="Impor aktivitas Strava untuk mulai melihat histori terbaru Anda."
                title="Belum ada aktivitas."
              />
            )}
          </SectionCard>

          <SectionCard
            className="xl:col-span-3"
            subtitle=""
            title="Personal Bests"
          >
            {runActivities.length > 0 ? (
              <div className="grid gap-3 xl:grid-cols-4 sm:grid-cols-2">
                <InlineStat
                  label="Pace terbaik"
                  value={formatPaceSeconds(personalBests.fastestPaceSec)}
                />
                <InlineStat
                  label="Long run terjauh"
                  value={
                    personalBests.longestRunKm != null
                      ? `${formatDistanceKm(personalBests.longestRunKm)} km`
                      : "-"
                  }
                />
                <InlineStat
                  label="Volume mingguan tertinggi"
                  value={
                    personalBests.bestWeekDistanceKm != null
                      ? `${formatDistanceKm(personalBests.bestWeekDistanceKm)} km`
                      : "-"
                  }
                />
                <InlineStat
                  label="Target profil"
                  value={
                    targetDistance != null
                      ? `${formatDistanceKm(targetDistance)} km/minggu`
                      : "Belum diisi"
                  }
                />
              </div>
            ) : (
              <EmptyPanel
                body="Rekor personal akan terhitung setelah histori aktivitas mulai tersedia."
                title="Belum ada personal bests."
              />
            )}
          </SectionCard>
        </div>

        <div className="flex flex-col gap-4 border-t border-zinc-900 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-zinc-500">{profileStatus}</span>
          <button
            type="button"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-800 px-5 text-sm font-medium text-zinc-300 transition hover:border-zinc-600 hover:text-white"
            onClick={handleLogout}
          >
            Keluar
          </button>
        </div>
      </main>
    </div>
  );
}

function SectionCard({
  action,
  className = "",
  children,
  subtitle,
  title,
}: {
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  subtitle: string;
  title: string;
}) {
  return (
    <section className={`rounded-[1.6rem] border border-zinc-800 bg-zinc-900/70 p-4.5 shadow-2xl shadow-black/20 sm:p-5 ${className}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold tracking-tight text-zinc-50">{title}</h2>
          <p className="mt-1.5 text-sm leading-6 text-zinc-500">{subtitle}</p>
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function MetricCard({
  hint,
  label,
  progress,
  subvalue,
  value,
}: {
  hint: string;
  label: string;
  progress?: number;
  subvalue?: string;
  value: string;
}) {
  return (
    <article className="flex min-h-[9.5rem] flex-col rounded-[1.5rem] border border-zinc-800 bg-zinc-900/70 p-4.5 shadow-2xl shadow-black/20">
      <div className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">{label}</div>
      <div className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50">{value}</div>
      {subvalue ? <div className="mt-1.5 text-sm text-zinc-300">{subvalue}</div> : <div className="mt-1.5 h-[20px]" />}
      {progress !== undefined ? (
        <div className="mt-3 h-2 rounded-full bg-zinc-800">
          <div className="h-2 rounded-full bg-zinc-100 transition-all" style={{ width: `${Math.max(6, progress)}%` }} />
        </div>
      ) : (
        <div className="mt-3 h-2" />
      )}
      <p className="mt-3 text-sm leading-6 text-zinc-500">{hint}</p>
    </article>
  );
}

function InlineStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.25rem] border border-zinc-800 bg-zinc-950/55 px-4 py-3">
      <div className="text-xs uppercase tracking-[0.16em] text-zinc-600">{label}</div>
      <div className="mt-2 text-base font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function CompactInfoChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.1rem] border border-zinc-800 bg-zinc-950/55 px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-600">{label}</div>
      <div className="mt-1.5 text-sm font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function WeeklyVolumeChart({ weeks }: { weeks: WeekBucket[] }) {
  const [hoveredPoint, setHoveredPoint] = useState<{
    point: (WeekBucket & { x: number; y: number }) | null;
  } | null>(null);
  const averageDistance = average(weeks.map((week) => week.distanceKm));
  const width = 760;
  const height = 280;
  const chart = { bottom: 42, left: 24, right: 56, top: 76 };
  const innerWidth = width - chart.left - chart.right;
  const innerHeight = height - chart.top - chart.bottom;
  const maxDistance = Math.max(...weeks.map((week) => week.distanceKm), averageDistance, 1);
  const chartMaxDistance = Math.max(maxDistance * 1.14, maxDistance + 1);
  const step = weeks.length > 1 ? innerWidth / (weeks.length - 1) : innerWidth;
  const averageY = chart.top + innerHeight - (averageDistance / chartMaxDistance) * innerHeight;
  const points = weeks.map((week, index) => {
    const x = chart.left + step * index;
    const y = chart.top + innerHeight - (week.distanceKm / chartMaxDistance) * innerHeight;

    return {
      ...week,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
    };
  });
  const linePath = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`)
    .join(" ");
  const areaPath = `${linePath} L${points[points.length - 1]?.x ?? chart.left} ${chart.top + innerHeight} L${points[0]?.x ?? chart.left} ${chart.top + innerHeight} Z`;
  const yTicks = Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    const value = chartMaxDistance * (1 - ratio);
    const y = chart.top + innerHeight * ratio;

    return {
      key: `tick-${index}`,
      label: `${formatDistanceKm(value)} km`,
      y: Number(y.toFixed(2)),
    };
  });

  function handleMouseMove(event: ReactMouseEvent<SVGRectElement>) {
    const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!bounds) {
      return;
    }

    const scaleX = width / bounds.width;
    const svgX = (event.clientX - bounds.left) * scaleX;
    const nearestPoint = points.reduce<{
      distance: number;
      point: (WeekBucket & { x: number; y: number }) | null;
    } | null>((best, point) => {
      const distance = Math.abs(point.x - svgX);

      if (best === null || distance < best.distance) {
        return {
          distance,
          point,
        };
      }

      return best;
    }, null);

    if (!nearestPoint?.point) {
      return;
    }

    setHoveredPoint({
      point: nearestPoint.point,
    });
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-[1.4rem] border border-zinc-800 bg-zinc-950/45 px-3 py-4">
        <svg viewBox={`0 0 ${width} ${height}`} className="min-w-[720px]">
          <defs>
            <linearGradient id="weekly-volume-line" x1="0%" x2="100%" y1="0%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#93c5fd" />
            </linearGradient>
            <linearGradient id="weekly-volume-area" x1="0%" x2="0%" y1="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(56,189,248,0.28)" />
              <stop offset="100%" stopColor="rgba(56,189,248,0.04)" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => (
            <g key={tick.key}>
              <line
                x1={chart.left}
                x2={width - chart.right}
                y1={tick.y}
                y2={tick.y}
                stroke="rgb(51 65 85)"
                strokeDasharray="4 6"
                opacity="0.7"
              />
              <text
                x={width - 10}
                y={tick.y + 4}
                fill="rgb(161 161 170)"
                fontSize="12"
                fontWeight="500"
                textAnchor="end"
              >
                {tick.label}
              </text>
            </g>
          ))}

          <line
            x1={chart.left}
            x2={width - chart.right}
            y1={averageY}
            y2={averageY}
            stroke="rgb(148 163 184)"
            strokeDasharray="5 5"
            opacity="0.9"
          />

          <path d={areaPath} fill="url(#weekly-volume-area)" />
          <path
            d={linePath}
            fill="none"
            stroke="url(#weekly-volume-line)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
          />

          <rect
            x={chart.left}
            y={chart.top}
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            onMouseLeave={() => setHoveredPoint(null)}
            onMouseMove={handleMouseMove}
          />

          {hoveredPoint?.point ? (
            <g className="pointer-events-none">
              <line
                x1={hoveredPoint.point.x}
                x2={hoveredPoint.point.x}
                y1={chart.top}
                y2={chart.top + innerHeight}
                stroke="rgba(125,211,252,0.45)"
                strokeDasharray="4 4"
              />
              <circle
                cx={hoveredPoint.point.x}
                cy={hoveredPoint.point.y}
                r="9"
                fill="rgba(125,211,252,0.16)"
              />
              <circle
                cx={hoveredPoint.point.x}
                cy={hoveredPoint.point.y}
                r="5.5"
                fill="#0f172a"
                stroke="#bae6fd"
                strokeWidth="2.5"
              />
              <WeeklyVolumeHoverTooltip
                canvasWidth={width}
                x={hoveredPoint.point.x}
                primary={`Minggu ${hoveredPoint.point.label}`}
                secondary={`${formatDistanceKm(hoveredPoint.point.distanceKm)} km - ${hoveredPoint.point.runCount} lari`}
              />
            </g>
          ) : null}

          {points.map((point) => (
            <g key={point.key}>
              <circle cx={point.x} cy={point.y} r="5.5" fill="#0f172a" stroke="#7dd3fc" strokeWidth="2.5" />
              <text
                x={point.x}
                y={height - 14}
                fill="rgb(113 113 122)"
                fontSize="11"
                textAnchor="middle"
              >
                {point.label}
              </text>
              <text
                x={point.x}
                y={point.y - 14}
                fill="rgb(226 232 240)"
                fontSize="11"
                fontWeight="600"
                textAnchor="middle"
              >
                {point.distanceKm > 0 ? `${formatDistanceKm(point.distanceKm)} km` : "0"}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <p className="mt-4 text-sm text-zinc-500">
        Garis putus-putus menunjukkan rata-rata mingguan pribadi Anda dalam 8 minggu terakhir.
      </p>
    </div>
  );
}

function WeeklyVolumeHoverTooltip({
  canvasWidth,
  primary,
  secondary,
  width = 210,
  x,
}: {
  canvasWidth: number;
  primary: string;
  secondary: string;
  width?: number;
  x: number;
}) {
  const height = 54;
  const unclampedX = x - width / 2;
  const tooltipX = Math.min(Math.max(unclampedX, 8), Math.max(8, canvasWidth - width - 8));
  const tooltipY = 8;
  const textX = tooltipX + width / 2;

  return (
    <g className="pointer-events-none">
      <rect
        x={tooltipX}
        y={tooltipY}
        width={width}
        height={height}
        rx="12"
        fill="rgba(9,9,11,0.96)"
        stroke="rgba(63,63,70,0.95)"
      />
      <text x={textX} y={tooltipY + 21} fill="rgb(244 244 245)" fontSize="13" fontWeight="700" textAnchor="middle">
        {primary}
      </text>
      <text x={textX} y={tooltipY + 38} fill="rgb(161 161 170)" fontSize="12.5" textAnchor="middle">
        {secondary}
      </text>
    </g>
  );
}

function ConsistencyHeatmap({ weeks }: { weeks: WeekBucket[] }) {
  const maxDistance = Math.max(...weeks.flatMap((week) => week.dailyDistanceKm), 0);
  const dayLabels = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

  return (
    <div className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] gap-1.5">
      <div />
      {dayLabels.map((label) => (
        <div key={label} className="text-center text-[10px] uppercase tracking-[0.12em] text-zinc-600">
          {label}
        </div>
      ))}
      {weeks.map((week) => (
        <div key={week.key} className="contents">
          <div className="flex items-center text-[10px] uppercase tracking-[0.12em] text-zinc-600">
            {week.label}
          </div>
          {week.dailyDistanceKm.map((distance, index) => (
            <div
              key={`${week.key}-${index}`}
              className="aspect-square rounded-[0.55rem] border border-zinc-800"
              style={{
                backgroundColor: getHeatmapCellColor(distance, maxDistance),
              }}
              title={`${dayLabels[index]} / ${formatDistanceKm(distance)} km`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function EmptyPanel({ body, title }: { body: string; title: string }) {
  return (
    <div className="rounded-[1.4rem] border border-dashed border-zinc-800 bg-zinc-950/40 p-5">
      <strong className="block text-base font-medium text-zinc-100">{title}</strong>
      <p className="mt-2 text-sm leading-6 text-zinc-500">{body}</p>
    </div>
  );
}

function HrZoneAggregateChart({ aggregate }: { aggregate: HrZoneAggregate }) {
  return (
    <div className="space-y-4">
      {aggregate.buckets.map((bucket) => (
        <div key={bucket.label}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xl font-medium text-zinc-100">{bucket.label} <span className="text-sm uppercase tracking-[0.14em] text-zinc-600">{formatHrZoneRange(bucket.lowerBpm, bucket.upperBpm)}</span></div>
            </div>
            <div className="text-right text-sm text-zinc-400">
              {bucket.timeMinutes > 0 ? `${bucket.timeMinutes} mnt` : "-"}
            </div>
          </div>
          <div className="mt-3 h-2.5 rounded-full bg-zinc-800">
            <div
              className="h-2.5 rounded-full bg-gradient-to-r from-sky-500 to-sky-300"
              style={{ width: `${Math.max(6, Math.round(bucket.share * 100))}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            {bucket.activityCount} aktivitas / {Math.round(bucket.share * 100)}%
          </div>
        </div>
      ))}
    </div>
  );
}

function Notice({ children, title }: { children: string; title: string }) {
  return (
    <div className="rounded-2xl border border-red-950 bg-red-950/50 px-5 py-4 text-sm text-red-200">
      <strong className="block font-medium text-red-100">{title}</strong>
      <p className="mt-1 text-red-200/80">{children}</p>
    </div>
  );
}

async function loadActiveTrainingPlan(userId: number): Promise<TrainingPlanResponse | null> {
  const response = await fetch(`${getApiBaseUrl()}/training-plans/active?user_id=${userId}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Gagal memuat rencana latihan aktif.");
  }

  return (await response.json()) as TrainingPlanResponse;
}

function sortActivitiesByDate(activities: ActivityResponse[]): ActivityResponse[] {
  return [...activities].sort(
    (left, right) => new Date(right.start_date).getTime() - new Date(left.start_date).getTime(),
  );
}

function filterRunActivities(activities: ActivityResponse[]): ActivityResponse[] {
  return activities.filter((activity) => (activity.type || "").toLowerCase() === "run");
}

function buildWeeklyBuckets(activities: ActivityResponse[], weekCount: number): WeekBucket[] {
  const currentWeekStart = startOfWeek(new Date());
  const buckets: WeekBucket[] = [];
  const bucketMap = new Map<string, WeekBucket>();

  for (let index = weekCount - 1; index >= 0; index -= 1) {
    const startDate = addDays(currentWeekStart, index * -7);
    const key = toDateKey(startDate);
    const bucket: WeekBucket = {
      dailyDistanceKm: Array.from({ length: 7 }, () => 0),
      distanceKm: 0,
      key,
      label: formatWeekLabel(startDate),
      runCount: 0,
      startDate,
    };
    buckets.push(bucket);
    bucketMap.set(key, bucket);
  }

  for (const activity of activities) {
    const activityDate = new Date(activity.start_date);
    const key = toDateKey(startOfWeek(activityDate));
    const bucket = bucketMap.get(key);
    if (!bucket) {
      continue;
    }

    const distanceKm = activity.distance / 1000;
    const dayIndex = getWeekdayIndex(activityDate);
    bucket.distanceKm += distanceKm;
    bucket.runCount += 1;
    bucket.dailyDistanceKm[dayIndex] += distanceKm;
  }

  return buckets.map((bucket) => ({
    ...bucket,
    dailyDistanceKm: bucket.dailyDistanceKm.map((distance) => roundTo(distance, 1)),
    distanceKm: roundTo(bucket.distanceKm, 1),
  }));
}

function buildHrZoneAggregate(
  activities: ActivityResponse[],
  profile: UserResponse["profile"],
): HrZoneAggregate | null {
  const recentActivities = activities
    .filter((activity) => activity.average_heartrate != null && activity.average_heartrate > 0 && activity.moving_time > 0)
    .slice(0, 12);

  if (recentActivities.length < 3) {
    return null;
  }

  const zoneSpecs = buildHrZoneSpecs(recentActivities, profile);
  const buckets = zoneSpecs.map((zone) => ({
    activityCount: 0,
    label: zone.label,
    lowerBpm: zone.lowerBpm,
    share: 0,
    timeMinutes: 0,
    upperBpm: zone.upperBpm,
  }));

  let totalMinutes = 0;

  for (const activity of recentActivities) {
    const hr = activity.average_heartrate ?? 0;
    const minutes = Math.max(1, Math.round(activity.moving_time / 60));
    const bucketIndex = buckets.findIndex((bucket) => isHeartRateWithinRange(hr, bucket.lowerBpm, bucket.upperBpm));
    const resolvedIndex = bucketIndex >= 0 ? bucketIndex : buckets.length - 1;

    buckets[resolvedIndex].activityCount += 1;
    buckets[resolvedIndex].timeMinutes += minutes;
    totalMinutes += minutes;
  }

  const normalizedBuckets = buckets.map((bucket) => ({
    ...bucket,
    share: totalMinutes > 0 ? bucket.timeMinutes / totalMinutes : 0,
  }));
  const dominantBucket =
    normalizedBuckets.reduce<(typeof normalizedBuckets)[number] | null>((best, bucket) => {
      if (best === null || bucket.timeMinutes > best.timeMinutes) {
        return bucket;
      }
      return best;
    }, null) ?? normalizedBuckets[0];

  return {
    buckets: normalizedBuckets,
    dominantLabel: dominantBucket.label,
    recentActivityCount: recentActivities.length,
    source:
      profile?.max_heart_rate != null || profile?.resting_heart_rate != null
        ? "profile"
        : "personal_distribution",
  };
}

function buildPersonalBests(activities: ActivityResponse[], weeks: WeekBucket[]): PersonalBests {
  const paceValues = activities
    .filter((activity) => activity.distance > 0 && activity.moving_time > 0)
    .map((activity) => activity.moving_time / (activity.distance / 1000));
  const longestRunKm =
    activities.length > 0 ? Math.max(...activities.map((activity) => activity.distance / 1000)) : null;
  const bestWeekDistanceKm =
    weeks.length > 0 ? Math.max(...weeks.map((week) => week.distanceKm)) : null;

  return {
    bestWeekDistanceKm: bestWeekDistanceKm && bestWeekDistanceKm > 0 ? roundTo(bestWeekDistanceKm, 1) : null,
    fastestPaceSec: paceValues.length > 0 ? Math.round(Math.min(...paceValues)) : null,
    longestRunKm: longestRunKm && longestRunKm > 0 ? roundTo(longestRunKm, 1) : null,
  };
}

function buildPlanProgress(
  plan: TrainingPlanResponse | null,
  currentWeek: TrainingWeekResponse | null,
): PlanProgress {
  if (!plan) {
    return {
      completedCount: 0,
      currentWeekCompletedCount: 0,
      currentWeekTotalCount: 0,
      totalCount: 0,
    };
  }

  const sessions = plan.weeks.flatMap((week) => week.sessions).filter((session) => session.session_type !== "rest");
  const completedCount = sessions.filter((session) =>
    ["completed", "partial"].includes(session.status),
  ).length;
  const currentWeekSessions =
    currentWeek?.sessions.filter((session) => session.session_type !== "rest") ?? [];
  const currentWeekCompletedCount = currentWeekSessions.filter((session) =>
    ["completed", "partial"].includes(session.status),
  ).length;

  return {
    completedCount,
    currentWeekCompletedCount,
    currentWeekTotalCount: currentWeekSessions.length,
    totalCount: sessions.length,
  };
}

function getNextPlannedSession(week: TrainingWeekResponse | null): TrainingSessionResponse | null {
  if (!week) {
    return null;
  }

  return (
    week.sessions.find((session) => session.status === "planned" && session.session_type !== "rest") ||
    week.sessions.find((session) => session.session_type !== "rest") ||
    null
  );
}

function getNextSessionCardClassName(sessionType?: string | null): string {
  switch ((sessionType || "").toLowerCase()) {
    case "easy_run":
    case "recovery_run":
      return "border-emerald-900/50 bg-[linear-gradient(180deg,rgba(6,78,59,0.28),rgba(9,9,11,0.78))]";
    case "tempo_run":
    case "progression_run":
      return "border-amber-900/50 bg-[linear-gradient(180deg,rgba(120,53,15,0.28),rgba(9,9,11,0.78))]";
    case "interval":
    case "hill_repeats":
    case "fartlek":
      return "border-rose-900/50 bg-[linear-gradient(180deg,rgba(127,29,29,0.28),rgba(9,9,11,0.78))]";
    case "long_run":
      return "border-sky-900/50 bg-[linear-gradient(180deg,rgba(12,74,110,0.3),rgba(9,9,11,0.78))]";
    default:
      return "border-zinc-800 bg-zinc-950/60";
  }
}

function getSessionAccessLabel(session: TrainingSessionResponse): string {
  switch ((session.session_type || "").toLowerCase()) {
    case "easy_run":
    case "recovery_run":
      return "Buka sesi easy run";
    case "tempo_run":
    case "progression_run":
      return "Buka sesi tempo";
    case "interval":
    case "hill_repeats":
    case "fartlek":
      return "Buka sesi intensitas";
    case "long_run":
      return "Buka sesi long run";
    default:
      return "Buka detail sesi";
  }
}

function formatSessionSummary(session: TrainingSessionResponse): string {
  const type = localizeActivityType(session.session_type);
  const distance = session.planned_distance_km != null ? `${formatDistanceKm(session.planned_distance_km)} km` : null;
  const duration = session.planned_duration_min != null ? `${Math.round(session.planned_duration_min)} menit` : null;
  const pace =
    session.target_pace_min && session.target_pace_max
      ? `${session.target_pace_min}-${session.target_pace_max} /km`
      : null;

  return [distance, duration, type, pace].filter(Boolean).join(" / ");
}

function calculateActiveWeekStreak(weeks: WeekBucket[]): number {
  let streak = 0;

  for (let index = weeks.length - 1; index >= 0; index -= 1) {
    if (weeks[index].runCount > 0) {
      streak += 1;
    } else {
      break;
    }
  }

  return streak;
}

function calculateLongestBreakDays(activities: ActivityResponse[]): number {
  if (activities.length < 2) {
    return 0;
  }

  const ordered = [...activities]
    .map((activity) => new Date(activity.start_date))
    .sort((left, right) => left.getTime() - right.getTime());
  let longest = 0;

  for (let index = 1; index < ordered.length; index += 1) {
    const gap = diffDays(ordered[index], ordered[index - 1]) - 1;
    longest = Math.max(longest, Math.max(0, gap));
  }

  return longest;
}

function calculateDaysSinceLastRun(activities: ActivityResponse[]): number | null {
  if (activities.length === 0) {
    return null;
  }

  return Math.max(0, diffDays(new Date(), new Date(activities[0].start_date)));
}

function calculateDelta(current: number, baseline: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(baseline) || baseline <= 0) {
    return null;
  }

  return ((current - baseline) / baseline) * 100;
}

function formatDeltaLabel(value: number | null, suffix: string): string {
  if (value === null) {
    return suffix;
  }

  const formatted = `${Math.abs(value).toFixed(0)}%`;
  if (value > 0) {
    return `+${formatted} ${suffix}`;
  }
  if (value < 0) {
    return `-${formatted} ${suffix}`;
  }
  return `Stabil ${suffix}`;
}

function getHeatmapCellColor(distance: number, maxDistance: number): string {
  if (distance <= 0 || maxDistance <= 0) {
    return "rgba(39, 39, 42, 0.55)";
  }

  const ratio = Math.max(0.16, distance / maxDistance);
  return `rgba(56, 189, 248, ${ratio.toFixed(2)})`;
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function quantile(values: number[], q: number): number {
  if (values.length === 1) {
    return values[0];
  }

  const position = (values.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.min(lower + 1, values.length - 1);
  const fraction = position - lower;

  return values[lower] + (values[upper] - values[lower]) * fraction;
}

function buildHrZoneSpecs(
  activities: ActivityResponse[],
  profile: UserResponse["profile"],
): Array<{
  label: string;
  lowerBpm: number | null;
  upperBpm: number | null;
}> {
  const maxHeartRate = profile?.max_heart_rate ?? null;
  const restingHeartRate = profile?.resting_heart_rate ?? null;

  if (maxHeartRate != null && maxHeartRate > 0) {
    const reserve = restingHeartRate != null && restingHeartRate > 0 ? maxHeartRate - restingHeartRate : null;
    const thresholds = [
      [0.5, 0.6],
      [0.6, 0.7],
      [0.7, 0.8],
      [0.8, 0.9],
      [0.9, 1.0],
    ];

    return thresholds.map(([lower, upper], index) => {
      if (reserve != null && reserve > 0 && restingHeartRate != null) {
        return {
          label: `Z${index + 1}`,
          lowerBpm: Math.round(restingHeartRate + reserve * lower),
          upperBpm: index === thresholds.length - 1 ? null : Math.round(restingHeartRate + reserve * upper),
        };
      }

      return {
        label: `Z${index + 1}`,
        lowerBpm: Math.round(maxHeartRate * lower),
        upperBpm: index === thresholds.length - 1 ? null : Math.round(maxHeartRate * upper),
      };
    });
  }

  const values = activities
    .map((activity) => activity.average_heartrate ?? 0)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((left, right) => left - right);
  const q1 = quantile(values, 0.2);
  const q2 = quantile(values, 0.4);
  const q3 = quantile(values, 0.6);
  const q4 = quantile(values, 0.8);

  return [
    { label: "Z1", lowerBpm: Math.floor(values[0]), upperBpm: Math.round(q1) },
    { label: "Z2", lowerBpm: Math.round(q1), upperBpm: Math.round(q2) },
    { label: "Z3", lowerBpm: Math.round(q2), upperBpm: Math.round(q3) },
    { label: "Z4", lowerBpm: Math.round(q3), upperBpm: Math.round(q4) },
    { label: "Z5", lowerBpm: Math.round(q4), upperBpm: null },
  ];
}

function isHeartRateWithinRange(value: number, lower: number | null, upper: number | null): boolean {
  if (lower != null && value < lower) {
    return false;
  }
  if (upper != null && value >= upper) {
    return false;
  }
  return true;
}

function formatHrZoneRange(lower: number | null, upper: number | null): string {
  if (lower == null && upper == null) {
    return "HR";
  }
  if (lower != null && upper == null) {
    return `>= ${lower} bpm`;
  }
  if (lower == null && upper != null) {
    return `<= ${upper} bpm`;
  }
  return `${lower}-${upper} bpm`;
}

function formatPaceSeconds(value?: number | null): string {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return "-";
  }

  const totalSeconds = Math.round(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")} /km`;
}

function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
  }).format(value);
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - day);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatWeekLabel(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
  }).format(date);
}

function getWeekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

function diffDays(later: Date, earlier: Date): number {
  const end = new Date(later);
  const start = new Date(earlier);
  end.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}
