"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import { fetchApi } from "@/lib/api";
import { getAuthSession, type AuthSession } from "@/lib/auth";
import {
  formatDateShort,
  formatDistanceKm,
  formatDuration,
  formatElevation,
  formatHeartRate,
  formatPace,
  resolveActivityBadge,
} from "@/lib/activity-presentation";

type ActivityResponse = {
  average_heartrate?: number | null;
  distance: number;
  id: number;
  map_polyline?: string | null;
  moving_time: number;
  name?: string | null;
  start_date: string;
  total_elevation_gain?: number | null;
  type?: string | null;
};

type ActivitiesPageState = {
  activities: ActivityResponse[];
  session: AuthSession;
};

type ImportResponse = {
  created_count: number;
  fetched_count: number;
  pages_processed: number;
  updated_count: number;
};

const ACTIVITIES_PER_PAGE = 10;
const ActivityMap = dynamic(
  () => import("@/components/activity-map").then((module) => module.ActivityMap),
  {
    loading: () => (
      <div className="h-16 w-16 rounded-2xl border border-zinc-800 bg-zinc-900/80" aria-hidden="true" />
    ),
    ssr: false,
  },
);

export default function ActivitiesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [state, setState] = useState<ActivitiesPageState | null>(null);

  useEffect(() => {
    const session = getAuthSession();
    if (session === null) {
      router.replace("/");
      return;
    }
    const activeSession = session;

    let active = true;

    async function loadActivities() {
      try {
        const activities = await loadActivitiesForUser(activeSession.userId);

        if (!active) {
          return;
        }

        setState({
          activities,
          session: activeSession,
        });
        setCurrentPage(1);
        setLoading(false);
      } catch (error) {
        if (!active) {
          return;
        }
        setErrorMessage(error instanceof Error ? error.message : "Gagal memuat aktivitas.");
        setLoading(false);
      }
    }

    loadActivities();

    return () => {
      active = false;
    };
  }, [router]);

  async function handleImportFromStrava() {
    if (state === null) {
      return;
    }

    setImporting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const result = await fetchApi<ImportResponse>("/activities/import-strava", {
        method: "POST",
        body: JSON.stringify({
          include_splits: true,
          include_stream: true,
          max_pages: 1,
          page: 1,
          per_page: 20,
          user_id: state.session.userId,
        }),
      });

      const refreshedActivities = await loadActivitiesForUser(state.session.userId);
      const processedCount = result.created_count + result.updated_count;

      setState({
        ...state,
        activities: refreshedActivities,
      });
      setCurrentPage(1);
      setSuccessMessage(
        processedCount > 0
          ? `${processedCount} aktivitas berhasil diproses dari Strava.`
          : "Tidak ada aktivitas baru yang perlu diproses dari Strava.",
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal mengimpor aktivitas.");
    } finally {
      setImporting(false);
    }
  }

  const activities = state?.activities ?? [];
  const totalPages = Math.max(1, Math.ceil(activities.length / ACTIVITIES_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedActivities = activities.slice(
    (safeCurrentPage - 1) * ACTIVITIES_PER_PAGE,
    safeCurrentPage * ACTIVITIES_PER_PAGE,
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="activities" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-6 py-10">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Activities</p>
            <p className="mt-3 text-base leading-7 text-zinc-300 sm:text-lg">
              Aktivitas terbaru dari Strava dalam tampilan yang lebih padat dan mudah dipindai.
            </p>
          </div>

          <button
            type="button"
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-zinc-100 px-5 text-sm font-medium text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            onClick={handleImportFromStrava}
            disabled={importing || loading}
          >
            {importing ? "Mengimpor..." : "Impor dari Strava"}
          </button>
        </div>

        {errorMessage ? (
          <Notice tone="error" title="Terjadi masalah.">
            {errorMessage}
          </Notice>
        ) : null}

        {successMessage ? (
          <Notice tone="success" title="Impor berhasil.">
            {successMessage}
          </Notice>
        ) : null}

        <section className="rounded-[2rem] border border-zinc-800 bg-zinc-900/70 p-4 shadow-2xl shadow-black/20 sm:p-6">
          {loading ? (
            <EmptyState
              body="Mohon tunggu, kami sedang mengambil data aktivitas Anda."
              title="Memuat aktivitas..."
            />
          ) : activities.length === 0 ? (
            <EmptyState
              body="Hubungkan Strava dan impor aktivitas untuk mulai melihat daftar lari Anda."
              title="Belum ada aktivitas."
            />
          ) : (
            <div>
              <div className="overflow-x-auto">
                <table className="min-w-full border-separate border-spacing-0 text-left text-[17px]">
                <thead>
                  <tr className="text-zinc-500">
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium"></th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Tanggal</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Jenis</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Jarak</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Waktu</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Pace</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">HR</th>
                    <th className="border-b border-zinc-800 px-4 py-4 font-medium text-center text-[13px] uppercase tracking-[0.14em]">Elevasi</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedActivities.map((activity) => (
                    <tr
                      key={activity.id}
                      className="cursor-pointer text-zinc-200 transition hover:bg-zinc-900/40"
                      onClick={() => router.push(`/activities/${activity.id}`)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          router.push(`/activities/${activity.id}`);
                        }
                      }}
                      role="link"
                      tabIndex={0}
                    >
                      <td className="border-b border-zinc-900 py-3 font-medium text-zinc-100">
                        {activity.map_polyline ? (
                          <ActivityMap
                            polyline={activity.map_polyline}
                            containerClassName="relative z-0 isolate h-[72px] w-[72px] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/80"
                            mapClassName="z-0 [&_.leaflet-tile]:brightness-[0.1] [&_.leaflet-tile]:contrast-[3.0] [&_.leaflet-tile]:grayscale [&_.leaflet-tile]:saturate-[0.55]"
                            overlayClassName="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,11,0.46),rgba(9,9,11,0.68))]"
                            routeWeight={2.5}
                            fitPadding={[2, 2]}
                          />
                        ) : (
                          <RoutePlaceholder />
                        )}
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px] font-medium text-zinc-100">
                          <span>{formatDateShort(activity.start_date)}</span>
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-xl border px-3.5 py-1.5 text-[13px] uppercase tracking-[0.12em] ${getActivityBadgeClassName(activity.type)}`}
                        >
                          {resolveActivityBadge(activity.name, activity.type)}
                        </span>
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px]">
                        {formatDistanceKm(activity.distance / 1000)} km
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px]">
                        {formatDuration(activity.moving_time)}
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px]">
                        {formatPace(activity.distance, activity.moving_time)}
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px]">
                        {formatHeartRate(activity.average_heartrate)}
                      </td>
                      <td className="border-b border-zinc-900 px-4 py-3 text-center text-[16px]">
                        {formatElevation(activity.total_elevation_gain)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>

              {activities.length > ACTIVITIES_PER_PAGE ? (
                <div className="mt-5 flex flex-col gap-3 border-t border-zinc-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-zinc-400">
                    Menampilkan {(safeCurrentPage - 1) * ACTIVITIES_PER_PAGE + 1}-
                    {Math.min(safeCurrentPage * ACTIVITIES_PER_PAGE, activities.length)} dari {activities.length} aktivitas
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                      disabled={safeCurrentPage === 1}
                      className="rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600"
                    >
                      Sebelumnya
                    </button>
                    <span className="min-w-20 text-center text-sm font-medium text-zinc-200">
                      {safeCurrentPage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                      disabled={safeCurrentPage === totalPages}
                      className="rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function Notice({
  children,
  title,
  tone,
}: {
  children: string;
  title: string;
  tone: "error" | "success";
}) {
  const className =
    tone === "error"
      ? "border-red-950 bg-red-950/50 text-red-200"
      : "border-emerald-950 bg-emerald-950/40 text-emerald-200";

  const titleClassName = tone === "error" ? "text-red-100" : "text-emerald-100";
  const bodyClassName = tone === "error" ? "text-red-200/80" : "text-emerald-200/80";

  return (
    <div className={`rounded-2xl border px-5 py-4 text-sm ${className}`}>
      <strong className={`block font-medium ${titleClassName}`}>{title}</strong>
      <p className={`mt-1 ${bodyClassName}`}>{children}</p>
    </div>
  );
}

function EmptyState({ body, title }: { body: string; title: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-950/40 p-6">
      <strong className="block text-base font-medium text-zinc-100">{title}</strong>
      <p className="mt-2 text-sm leading-6 text-zinc-500">{body}</p>
    </div>
  );
}

function RoutePlaceholder() {
  return (
    <div
      className="flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800/90"
      aria-hidden="true"
    >
      <div className="h-8 w-8 rounded-full border-[6px] border-zinc-500 bg-transparent" />
    </div>
  );
}

async function loadActivitiesForUser(userId: number): Promise<ActivityResponse[]> {
  const activities = await fetchApi<ActivityResponse[]>(`/activities?user_id=${userId}&limit=50`);

  return [...activities].sort(
    (left, right) => new Date(right.start_date).getTime() - new Date(left.start_date).getTime(),
  );
}

function getActivityBadgeClassName(type?: string | null): string {
  switch ((type || "").toLowerCase()) {
    case "run":
    case "easy_run":
    case "recovery_run":
    case "interval":
    case "long_run":
    case "tempo_run":
    case "progression_run":
    case "hill_repeats":
    case "fartlek":
      return "border-sky-800/70 bg-sky-500/10 text-sky-200";
    case "walk":
      return "border-emerald-800/70 bg-emerald-500/10 text-emerald-200";
    case "ride":
      return "border-amber-800/70 bg-amber-500/10 text-amber-200";
    default:
      return "border-zinc-800 text-zinc-300";
  }
}
