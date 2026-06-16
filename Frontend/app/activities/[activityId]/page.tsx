"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useParams, useRouter } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import {
  buildDetectorTimelineEvents,
  buildCadenceSeries,
  buildElevationSeries,
  buildElevationStats,
  buildHeartRateSeries,
  buildPaceBreakdown,
  buildPaceSeries,
  type ActivityAnalysisContextLike,
  type ActivityDetailLike,
  getDetectorDefinition,
  type DetectorTimelineEvent,
  type HeartRateZoneChartLike,
  extractStreamSeries,
  formatDetectorEvidenceLabel,
  formatDetectorRange,
  formatLongActivityDate,
  getZoneColor,
} from "@/lib/activity-detail";
import { fetchApi } from "@/lib/api";
import { getAuthSession } from "@/lib/auth";
import {
  formatDistanceKm,
  formatDuration,
  formatHeartRate,
  formatPace,
  localizeActivityType,
} from "@/lib/activity-presentation";

type ActivityDetailResponse = ActivityDetailLike & {
  average_cadence?: number | null;
  average_heartrate?: number | null;
  average_speed?: number | null;
  elapsed_time?: number | null;
  id: number;
  max_heartrate?: number | null;
  splits: Array<{
    activity_id: number;
    average_heartrate?: number | null;
    average_speed?: number | null;
    distance?: number | null;
    elapsed_time?: number | null;
    elevation_difference?: number | null;
    id: number;
    moving_time?: number | null;
    split_index?: number | null;
  }>;
  stream?: {
    id: number;
    stream_data?: unknown;
  } | null;
  token_usage?: {
    context_tokens: number;
    estimation_method: string;
    prompt_tokens: number;
    total_tokens: number;
  } | null;
  user_id: number;
};

type ActivityInsight = {
  coach_note?: string;
  effort_comment?: string;
  evaluation?: string;
  events?: Array<{
    so_what?: string;
    type?: string;
    what?: string;
    when?: string;
    why?: string;
  }>;
  next_run_focus?: string;
  summary?: string;
};

type ActivityAnalyzeResponse = {
  model: string;
  parsed_output?: ActivityInsight | null;
  raw_output: string;
};

type ActivityInsightEvent = NonNullable<ActivityInsight["events"]>[number];

type DetailPageState = {
  activity: ActivityDetailResponse;
  analysisContext: ActivityAnalysisContextLike | null;
  heartRateZones: HeartRateZoneChartLike | null;
};

type StatPillTone = "green" | "yellow";
type DetailTabKey = "data" | "insight";

const ActivityMap = dynamic(
  () => import("@/components/activity-map").then((module) => module.ActivityMap),
  {
    loading: () => (
      <div className="flex h-[260px] items-center justify-center rounded-[1.75rem] border border-zinc-800 bg-zinc-900/80 text-sm text-zinc-500">
        Menyiapkan peta...
      </div>
    ),
    ssr: false,
  },
);

export default function ActivityDetailPage() {
  const params = useParams<{ activityId: string }>();
  const router = useRouter();
  const activityIdParam = Array.isArray(params.activityId) ? params.activityId[0] : params.activityId;
  const activityId = Number(activityIdParam);
  const [loading, setLoading] = useState(true);
  const [loadingInsight, setLoadingInsight] = useState(false);
  const [hasRequestedInsight, setHasRequestedInsight] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [state, setState] = useState<DetailPageState | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTabKey>("data");
  const [aiInsight, setAiInsight] = useState<ActivityInsight | null>(null);
  const [selectedDetectorEventId, setSelectedDetectorEventId] = useState<string | null>(null);

  useEffect(() => {
    const session = getAuthSession();
    if (session === null) {
      router.replace("/");
      return;
    }

    if (!Number.isFinite(activityId) || activityId <= 0) {
      router.replace("/activities");
      return;
    }

    let active = true;

    async function loadActivityDetail() {
      setLoading(true);
      setErrorMessage(null);
      setState(null);
      setAiInsight(null);
      setActiveTab("data");
      setHasRequestedInsight(false);
      setLoadingInsight(false);
      setSelectedDetectorEventId(null);

      try {
        const [activity, heartRateZones, analysisContext] = await Promise.all([
          fetchApi<ActivityDetailResponse>(`/activities/${activityId}`),
          fetchApi<HeartRateZoneChartLike>(`/activities/${activityId}/heart-rate-zones`).catch(() => null),
          fetchApi<ActivityAnalysisContextLike>(`/activities/${activityId}/analysis-context`).catch(() => null),
        ]);

        if (!active) {
          return;
        }

        setState({
          activity,
          analysisContext,
          heartRateZones,
        });
        setLoading(false);
      } catch (error) {
        if (!active) {
          return;
        }

        setErrorMessage(error instanceof Error ? error.message : "Gagal memuat detail aktivitas.");
        setLoading(false);
      }
    }

    loadActivityDetail();

    return () => {
      active = false;
    };
  }, [activityId, router]);

  useEffect(() => {
    if (!hasRequestedInsight || !loadingInsight) {
      return;
    }

    if (!Number.isFinite(activityId) || activityId <= 0) {
      return;
    }

    let active = true;

    async function loadAiInsight() {
      const analyzeResponse = await fetchApi<ActivityAnalyzeResponse>(`/activities/${activityId}/analyze`, {
        method: "POST",
        body: JSON.stringify({
          include_context: false,
        }),
      }).catch(() => null);

      if (!active) {
        return;
      }

      setAiInsight(analyzeResponse?.parsed_output ?? null);
      setLoadingInsight(false);
    }

    loadAiInsight();

    return () => {
      active = false;
    };
  }, [activityId, hasRequestedInsight, loadingInsight]);

  const activity = state?.activity ?? null;
  const paceBreakdown = activity ? buildPaceBreakdown(activity, state?.analysisContext ?? null) : null;
  const pacePerLapValues = (paceBreakdown?.rows ?? [])
    .filter((row) => row.paceSecondsPerKm !== null)
    .map((row) => ({
      label: row.chartLabel,
      tooltipLabel: row.label,
      value: row.paceSecondsPerKm as number,
    }));
  const streamSeries = activity ? extractStreamSeries(activity.stream?.stream_data) : null;
  const paceSeries = streamSeries ? buildPaceSeries(streamSeries) : [];
  const heartRateSeries = streamSeries ? buildHeartRateSeries(streamSeries) : [];
  const cadenceSeries = streamSeries ? buildCadenceSeries(streamSeries) : [];
  const elevationSeries = streamSeries ? buildElevationSeries(streamSeries) : [];
  const elevationStats = buildElevationStats(elevationSeries);
  const detectorTimelineEvents = buildDetectorTimelineEvents(state?.analysisContext ?? null, streamSeries);
  const fallbackInsight = createFallbackInsight(state?.analysisContext ?? null, state?.heartRateZones ?? null);
  const insight = aiInsight ?? (hasRequestedInsight && !loadingInsight ? fallbackInsight : null);

  const averagePaceSeconds =
    activity && activity.distance > 0 ? activity.moving_time / (activity.distance / 1000) : null;
  const averageCadence = activity?.average_cadence ? activity.average_cadence * 2 : null;
  const maxCadence =
    cadenceSeries.length > 0 ? Math.round(Math.max(...cadenceSeries.map((point) => point.y))) : null;
  const averageElevation =
    elevationSeries.length > 0
      ? elevationSeries.reduce((sum, point) => sum + point.y, 0) / elevationSeries.length
      : null;
  const selectedDetectorEvent =
    detectorTimelineEvents.find((event) => event.id === selectedDetectorEventId) ??
    detectorTimelineEvents[0] ??
    null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="activities" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-6 py-10">
        <div className="flex flex-col gap-4">
          <Link
            href="/activities"
            className="inline-flex w-fit items-center gap-2 text-sm text-zinc-500 transition hover:text-zinc-200"
          >
            <span aria-hidden="true">&larr;</span>
            Kembali ke aktivitas
          </Link>

          <div className="max-w-4xl">
            <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Activity Detail</p>
          </div>
        </div>

        {errorMessage ? <DetailNotice>{errorMessage}</DetailNotice> : null}

        <div className="grid gap-4 xl:grid-cols-[348px_minmax(0,1fr)]">
          <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
            <ActivitySummaryPanel
              activity={activity}
              averageCadence={averageCadence}
              loading={loading}
            />
          </aside>

          <div className="space-y-4">
            <ActivityTabs
              activeTab={activeTab}
              hasRequestedInsight={hasRequestedInsight}
              insightLoading={loadingInsight}
              onChange={(nextTab) => {
                setActiveTab(nextTab);
                if (nextTab === "insight" && !hasRequestedInsight) {
                  setHasRequestedInsight(true);
                  setLoadingInsight(true);
                }
              }}
            />

            {activeTab === "data" ? (
              loading && activity === null ? (
                <ChartCard title="Activity Data">
                  <ChartEmptyState body="Menyiapkan data aktivitas dan grafik utama..." />
                </ChartCard>
              ) : (
                <div className="space-y-4">
                  <ChartCard
                    title={
                      <ChartTitle
                        description={paceBreakdown?.description ?? "Menyiapkan data pace aktivitas."}
                        title={paceBreakdown?.title ?? "Pace per Lap"}
                      />
                    }
                  >
                    <BarChart
                      data={pacePerLapValues}
                      invert
                      tooltipPrefix={paceBreakdown?.tooltipPrefix ?? "Lap"}
                      valueFormatter={formatPaceAxisTick}
                      valueLabel="Pace"
                    />

                    {paceBreakdown && paceBreakdown.rows.length > 0 ? (
                      <div className="mt-5 overflow-x-auto rounded-3xl border border-zinc-800 bg-zinc-950/40">
                        <table className="min-w-full border-separate border-spacing-0 text-sm">
                          <thead className="bg-zinc-900/80 text-zinc-400">
                            <tr>
                              <TableHeading>{paceBreakdown.firstColumnHeading}</TableHeading>
                              <TableHeading>JARAK</TableHeading>
                              <TableHeading>WAKTU</TableHeading>
                              <TableHeading>TOTAL</TableHeading>
                              <TableHeading>PACE</TableHeading>
                              <TableHeading>HR</TableHeading>
                              <TableHeading>ELEVASI</TableHeading>
                            </tr>
                          </thead>
                          <tbody>
                            {paceBreakdown.rows.map((row) => (
                              <tr key={`${row.phaseType}-${row.label}`} className="text-zinc-200">
                                <TableCell>{row.label}</TableCell>
                                <TableCell>{row.distanceLabel}</TableCell>
                                <TableCell className="font-mono tabular-nums">{row.movingTimeLabel}</TableCell>
                                <TableCell className="font-mono tabular-nums">{row.cumulativeTimeLabel}</TableCell>
                                <TableCell className="font-mono tabular-nums">{row.paceLabel}</TableCell>
                                <TableCell>{row.avgHeartrateLabel}</TableCell>
                                <TableCell>{row.elevationLabel}</TableCell>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <ChartEmptyState body={paceBreakdown?.emptyMessage ?? "Data pace belum tersedia."} />
                    )}
                  </ChartCard>
                  
                  <ChartCard
                    title={
                      <ChartTitle
                        description="Menampilkan event yang terdeteksi oleh rule-based detector selama aktivitas. Event divisualisasikan pada timeline untuk memudahkan melihat kapan perubahan pace dan effort terjadi."
                        title="Timeline"
                      />
                    }
                  >
                    <DetectorTimelineCard
                      events={detectorTimelineEvents}
                      selectedEventId={selectedDetectorEvent?.id ?? null}
                      onSelectEvent={setSelectedDetectorEventId}
                    />
                  </ChartCard>

                  <ChartCard
                    title={
                      <ChartTitle
                        description="Grafik pace per kilometer untuk melihat bagian lari yang melambat, stabil, atau semakin cepat."
                        title="Pace (menit/km)"
                      />
                    }
                  >
                    <LineChart
                      averageValue={averagePaceSeconds}
                      color="#4f8cff"
                      data={paceSeries}
                      domainMode="pace"
                      eventMarkers={detectorTimelineEvents}
                      invert
                      onSelectEvent={setSelectedDetectorEventId}
                      selectedEvent={selectedDetectorEvent}
                      valueLabel="Pace"
                      valueFormatter={formatPaceAxisTick}
                      xLabel="km"
                    />
                  </ChartCard>

                  <ChartCard
                    title={
                      <ChartTitle
                        description="Detak jantung sepanjang aktivitas untuk melihat bagaimana effort tubuh Anda berubah selama lari."
                        title="Heart Rate (bpm)"
                      />
                    }
                    headerRight={
                      <StatPills
                        items={[
                          {
                            label: "Avg",
                            value: activity ? formatHeartRate(activity.average_heartrate) : "-",
                          },
                          {
                            label: "Max",
                            value: activity?.max_heartrate ? `${Math.round(activity.max_heartrate)} bpm` : "-",
                          },
                        ]}
                      />
                    }
                  >
                    <LineChart
                      averageValue={activity?.average_heartrate ?? null}
                      color="#ff4d4f"
                      data={heartRateSeries}
                      eventMarkers={detectorTimelineEvents}
                      onSelectEvent={setSelectedDetectorEventId}
                      selectedEvent={selectedDetectorEvent}
                      valueFormatter={(value) => `${Math.round(value)} bpm`}
                      valueLabel="Heart Rate"
                      xLabel="km"
                    />
                  </ChartCard>

                  <ChartCard
                    title={
                      <ChartTitle
                        description="Zona heart rate menunjukkan distribusi effort Anda berdasarkan persentase waktu pada tiap rentang detak jantung."
                        title="Heart Rate Zones"
                      />
                    }
                  >
                    <HeartRateZoneBars heartRateZones={state?.heartRateZones ?? null} />
                  </ChartCard>

                  <ChartCard
                    title={
                      <ChartTitle
                        description="Cadence adalah jumlah langkah per menit. Grafik ini membantu membaca ritme langkah sepanjang aktivitas."
                        title="Cadence (spm)"
                      />
                    }
                    headerRight={
                      <StatPills
                        items={[
                          {
                            label: "Avg",
                            tone: "yellow",
                            value: averageCadence ? `${Math.round(averageCadence)} spm` : "-",
                          },
                          {
                            label: "Max",
                            tone: "yellow",
                            value: maxCadence ? `${maxCadence} spm` : "-",
                          },
                        ]}
                      />
                    }
                  >
                    <LineChart
                      averageValue={averageCadence}
                      color="#ffd400"
                      data={cadenceSeries}
                      eventMarkers={detectorTimelineEvents}
                      onSelectEvent={setSelectedDetectorEventId}
                      selectedEvent={selectedDetectorEvent}
                      valueFormatter={(value) => `${Math.round(value)} spm`}
                      valueLabel="Cadence"
                      xLabel="km"
                    />
                  </ChartCard>

                  <ChartCard
                    title={
                      <ChartTitle
                        description="Profil elevasi untuk melihat bagian rute yang menanjak, menurun, dan perubahan kontur selama aktivitas."
                        title="Elevasi (m)"
                      />
                    }
                    headerRight={
                      elevationStats ? (
                        <StatPills
                          items={[
                            { label: "Gain", tone: "green", value: `${elevationStats.gain} m` },
                            { label: "Loss", tone: "green", value: `${elevationStats.loss} m` },
                            { label: "Max", tone: "green", value: `${elevationStats.max} m` },
                            { label: "Min", tone: "green", value: `${elevationStats.min} m` },
                          ]}
                        />
                      ) : null
                    }
                  >
                    <LineChart
                      averageValue={averageElevation}
                      color="#22c55e"
                      data={elevationSeries}
                      eventMarkers={detectorTimelineEvents}
                      onSelectEvent={setSelectedDetectorEventId}
                      selectedEvent={selectedDetectorEvent}
                      valueFormatter={(value) => `${value.toFixed(1)} m`}
                      valueLabel="Elevasi"
                      xLabel="km"
                    />
                  </ChartCard>
                </div>
              )
            ) : (
              <AIInsightCard insight={insight} loading={loadingInsight} />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function ActivityTabs({
  activeTab,
  hasRequestedInsight,
  insightLoading,
  onChange,
}: {
  activeTab: DetailTabKey;
  hasRequestedInsight: boolean;
  insightLoading: boolean;
  onChange: (nextTab: DetailTabKey) => void;
}) {
  return (
    <div className="rounded-[1.75rem] border border-zinc-800 bg-zinc-900/70 p-2 shadow-2xl shadow-black/20">
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onChange("data")}
          className={
            activeTab === "data"
              ? "rounded-[1.2rem] bg-zinc-100 px-5 py-3 text-base font-semibold text-zinc-950"
              : "rounded-[1.2rem] px-5 py-3 text-base font-medium text-zinc-300 transition hover:bg-zinc-800/80 hover:text-white"
          }
        >
          Activity Data
        </button>
        <button
          type="button"
          onClick={() => onChange("insight")}
          className={
            activeTab === "insight"
              ? "rounded-[1.2rem] bg-zinc-100 px-5 py-3 text-base font-semibold text-zinc-950"
              : "rounded-[1.2rem] px-5 py-3 text-base font-medium text-zinc-300 transition hover:bg-zinc-800/80 hover:text-white"
          }
        >
          {insightLoading ? "AI Insight..." : hasRequestedInsight ? "AI Insight" : "Muat AI Insight"}
        </button>
      </div>
    </div>
  );
}

function ActivitySummaryPanel({
  activity,
  averageCadence,
  loading,
}: {
  activity: ActivityDetailResponse | null;
  averageCadence: number | null;
  loading: boolean;
}) {
  const stats = [
    {
      label: "Jarak",
      value: activity ? `${formatDistanceKm(activity.distance / 1000)} km` : "...",
    },
    {
      label: "Durasi",
      value: activity ? formatDuration(activity.moving_time) : "...",
    },
    {
      label: "Rerata Pace",
      value: activity ? formatPace(activity.distance, activity.moving_time) : "...",
    },
    {
      label: "Rerata HR",
      value: activity ? formatHeartRate(activity.average_heartrate) : "...",
    },
    {
      label: "Cadence",
      value: averageCadence ? `${Math.round(averageCadence)} spm` : "-",
    },
    {
      label: "Elev Gain",
      value:
        activity?.total_elevation_gain != null
          ? `${Math.round(activity.total_elevation_gain)} m`
          : "-",
    },
  ];

  return (
    <section className="rounded-[2rem] border border-zinc-800 bg-zinc-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
            Ringkasan aktivitas
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50">
            {loading
              ? "Memuat..."
              : activity?.name || localizeActivityType(activity?.type)}
          </h2>
        </div>
        {activity ? (
          <div className="text-right text-xs uppercase tracking-[0.18em] text-zinc-500">
            {formatLongActivityDate(activity.start_date)}
          </div>
        ) : null}
      </div>

      <div className="mt-5">
        {activity?.map_polyline ? (
          <ActivityMap polyline={activity.map_polyline} />
        ) : (
          <ActivityMapPlaceholder />
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {stats.map((item) => (
          <div
            key={item.label}
            className="rounded-[1rem] border border-zinc-800 bg-zinc-950/40 px-3 py-2.5"
          >
            <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-600">
              {item.label}
            </div>
            <div className="mt-1.5 text-sm font-medium text-zinc-100 sm:text-[15px]">
              {item.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ChartCard({
  children,
  headerRight,
  title,
}: {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
  title: React.ReactNode;
}) {
  return (
    <section className="rounded-[2rem] border border-zinc-800 bg-zinc-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-[1.45rem] font-semibold tracking-tight text-zinc-50">{title}</div>
        {headerRight}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function ActivityMapPlaceholder() {
  return (
    <div className="flex h-[260px] w-full items-center justify-center overflow-hidden rounded-[1.75rem] border border-zinc-800 bg-zinc-900/80">
      <div className="h-14 w-14 rounded-full border-[10px] border-zinc-500 bg-transparent" />
    </div>
  );
}

function ChartTitle({
  description,
  title,
}: {
  description: string;
  title: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span>{title}</span>
      <InfoHint text={description} />
    </div>
  );
}

function InfoHint({ text }: { text: string }) {
  return (
    <div className="group relative inline-flex">
      <button
        type="button"
        aria-label="Informasi tambahan"
        className="flex h-6 w-6 items-center justify-center rounded-full border border-zinc-700 bg-zinc-950/80 text-xs font-medium text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200"
      >
        i
      </button>
      <div className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 hidden w-72 -translate-x-1/2 rounded-2xl border border-zinc-800 bg-zinc-950/95 px-4 py-3.5 text-sm font-normal leading-6 text-zinc-300 shadow-2xl shadow-black/40 group-hover:block">
        {text}
      </div>
    </div>
  );
}

function SvgHoverTooltip({
  canvasWidth,
  primary,
  secondary,
  width = 164,
  x,
  y,
}: {
  canvasWidth?: number;
  primary: string;
  secondary: string;
  width?: number;
  x: number;
  y: number;
}) {
  const height = 54;
  const unclampedX = x - width / 2;
  const tooltipX =
    canvasWidth == null ? unclampedX : clamp(unclampedX, 8, Math.max(8, canvasWidth - width - 8));
  const tooltipY = Math.max(6, y - height - 14);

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
      <text x={x} y={tooltipY + 21} fill="rgb(244 244 245)" fontSize="13" fontWeight="700" textAnchor="middle">
        {primary}
      </text>
      <text x={x} y={tooltipY + 39} fill="rgb(161 161 170)" fontSize="12.5" textAnchor="middle">
        {secondary}
      </text>
    </g>
  );
}

function AIInsightCard({
  insight,
  loading,
}: {
  insight: ActivityInsight | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <section className="rounded-[2rem] border border-amber-900/40 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20 sm:p-7">
        <div className="text-sm text-zinc-500">Menyiapkan AI insight...</div>
      </section>
    );
  }

  if (insight === null) {
    return (
      <section className="rounded-[2rem] border border-sky-800/70 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20 sm:p-7">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-50">AI Insight</h2>
        <p className="mt-4 text-sm leading-7 text-zinc-500">
          Insight backend belum tersedia untuk aktivitas ini.
        </p>
      </section>
    );
  }

  const events = Array.isArray(insight.events) ? insight.events.filter(hasMeaningfulInsightEvent).slice(0, 3) : [];

  return (
    <section className="rounded-[2rem] border border-sky-800/70 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20 sm:p-7">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/15 text-sm font-semibold text-amber-300">
          AI
        </span>
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-50">AI Insight</h2>
          <p className="text-xs uppercase tracking-[0.18em] text-amber-300">Sense Analysis</p>
        </div>
      </div>

      <InsightSection title="Summary" body={insight.summary} />

      {events.length > 0 ? (
        <div className="mt-6">
          <div className="text-sm font-semibold text-zinc-100">Detected Events</div>
          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            {events.map((event, index) => (
              <div key={`${event.type}-${event.when}-${index}`} className="rounded-2xl border border-zinc-800 bg-zinc-950/50 px-4 py-3">
                <div className="text-sm font-medium text-zinc-100">
                  {[event.type, event.when].filter(Boolean).join(" / ")}
                </div>
                {event.what ? <p className="mt-2 text-sm leading-6 text-zinc-300">{event.what}</p> : null}
                {event.why ? <p className="mt-2 text-sm leading-6 text-zinc-500">{event.why}</p> : null}
                {event.so_what ? <p className="mt-2 text-sm leading-6 text-zinc-400">{event.so_what}</p> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <InsightSection title="Effort Comment" body={insight.effort_comment} />
      <InsightSection title="Evaluation" body={insight.evaluation} />
      <InsightSection title="Next Run Focus" body={insight.next_run_focus} />

      {insight.coach_note ? (
        <div className="mt-6 rounded-2xl border border-amber-900/40 bg-amber-500/8 px-4 py-4">
          <div className="text-sm font-semibold text-amber-200">Coach Note</div>
          <p className="mt-2 text-sm leading-7 text-zinc-200">{insight.coach_note}</p>
        </div>
      ) : null}
    </section>
  );
}


function InsightSection({
  body,
  title,
}: {
  body?: string;
  title: string;
}) {
  if (!body) {
    return null;
  }

  return (
    <div className="mt-6">
      <div className="text-sm font-semibold text-zinc-100">{title}</div>
      <p className="mt-3 text-sm leading-7 text-zinc-400">{body}</p>
    </div>
  );
}

function StatPills({
  items,
}: {
  items: Array<{
    label: string;
    tone?: StatPillTone;
    value: string;
  }>;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {items.map((item) => (
        <div
          key={`${item.label}-${item.value}`}
          className="rounded-2xl border border-zinc-800 bg-zinc-950/60 px-4 py-2 text-sm"
        >
          <span className="text-zinc-400">{item.label}: </span>
          <span className={`font-medium ${getStatValueClassName(item.tone)}`}>{item.value}</span>
        </div>
      ))}
    </div>
  );
}

function TableHeading({ children }: { children: React.ReactNode }) {
  return (
    <th className="border-b border-zinc-800 px-5 py-4 text-center text-sm font-semibold tracking-[0.18em] text-zinc-500">
      {children}
    </th>
  );
}

function TableCell({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <td className={`border-b border-zinc-900 px-5 py-4 text-center ${className}`}>{children}</td>;
}

function DetailNotice({ children }: { children: string }) {
  return (
    <div className="rounded-2xl border border-red-950 bg-red-950/50 px-5 py-4 text-sm text-red-200">
      <strong className="block font-medium text-red-100">Gagal memuat detail aktivitas.</strong>
      <p className="mt-1 text-red-200/80">{children}</p>
    </div>
  );
}

function ChartEmptyState({ body }: { body: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-950/40 p-5">
      <p className="text-sm leading-6 text-zinc-500">{body}</p>
    </div>
  );
}

function DetectorTimelineCard({
  events,
  onSelectEvent,
  selectedEventId,
}: {
  events: DetectorTimelineEvent[];
  onSelectEvent: (eventId: string) => void;
  selectedEventId: string | null;
}) {
  if (events.length === 0) {
    return <ChartEmptyState body="Detector belum menemukan event yang cukup kuat untuk ditampilkan di timeline." />;
  }

  const maxKm = Math.max(...events.map((event) => event.endKm), 1);
  const selectedEvent = events.find((event) => event.id === selectedEventId) ?? events[0];

  return (
    <div className="space-y-4">
        <div className="rounded-[1.5rem] border border-zinc-800 bg-zinc-950/45 px-4 py-4">
          <div className="relative h-16">
            <div className="absolute left-0 right-0 top-8 h-px bg-zinc-700" />
            {events.map((event) => {
              const placement = getTimelineBadgePlacement(event, maxKm);
              const isSelected = event.id === selectedEvent.id;
              const tone = getDetectorToneStyles(event.color, isSelected);

              return (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => onSelectEvent(event.id)}
                  className="absolute top-6 h-4 w-4 -translate-y-1/2 rounded-full border-2 transition hover:scale-110"
                  style={{
                    left: placement.left,
                    transform: placement.transform,
                    backgroundColor: tone.backgroundColor,
                    borderColor: tone.borderColor,
                    boxShadow: "none",
                  }}
                  aria-label={event.label}
                  title={event.label}
                />
              );
            })}
          </div>
        <div className="mt-3 flex items-center justify-between text-xs text-zinc-500">
          <span>Start</span>
          <span>Timeline aktivitas</span>
          <span>{maxKm.toFixed(1)} km</span>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <div className="grid gap-2">
          {events.map((event) => {
            const isSelected = event.id === selectedEvent.id;
            return (
              <button
                key={event.id}
                type="button"
                onClick={() => onSelectEvent(event.id)}
                className={
                  isSelected
                    ? "rounded-2xl border border-zinc-600 bg-zinc-900 px-4 py-3 text-left"
                    : "rounded-2xl border border-zinc-800 bg-zinc-950/45 px-4 py-3 text-left transition hover:border-zinc-700 hover:bg-zinc-950/75"
                }
              >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: event.color }}
                        />
                        <span className="text-sm font-semibold text-zinc-100">{event.label}</span>
                      </div>
                      <div className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500">
                        {formatDetectorRange(event)}
                      </div>
                  </div>
                  <span className="text-xs text-zinc-500">{event.durationMinutes} min</span>
                </div>
                <p className="mt-2 text-sm leading-6 text-zinc-300">{event.explanation}</p>
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/45 px-4 py-4">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: selectedEvent.color }}
            />
            <div className="text-sm font-semibold text-zinc-100">{selectedEvent.label}</div>
            <InfoHint
              text={`${getDetectorDefinition(selectedEvent.detectorType).summary} ${getDetectorDefinition(selectedEvent.detectorType).causes}`}
            />
          </div>
          <div className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500">
            {formatDetectorRange(selectedEvent)}
          </div>
          <p className="mt-3 text-sm leading-6 text-zinc-300">{selectedEvent.explanation}</p>

          {selectedEvent.evidence.length > 0 ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {selectedEvent.evidence.slice(0, 6).map((item) => (
                <div
                  key={`${selectedEvent.id}-${item.key}`}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2.5"
                >
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-600">
                    {formatDetectorEvidenceLabel(item.key)}
                  </div>
                  <div className="mt-1 text-sm font-medium text-zinc-100">{item.value}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function getTimelineBadgePlacement(event: DetectorTimelineEvent, maxKm: number) {
  const startRatio = event.startKm / maxKm;
  const endRatio = event.endKm / maxKm;
  const centerRatio = (event.startKm + event.endKm) / 2 / maxKm;
  const minWidth = `${Math.max(((event.endKm - event.startKm) / maxKm) * 100, 4)}%`;

  if (centerRatio >= 0.82) {
    return {
      left: `${endRatio * 100}%`,
      minWidth,
      transform: "translate(calc(-100% - 2px), -50%)",
    };
  }

  if (centerRatio <= 0.18) {
    return {
      left: `${startRatio * 100}%`,
      minWidth,
      transform: "translate(2px, -50%)",
    };
  }

  return {
    left: `${centerRatio * 100}%`,
    minWidth,
    transform: "translate(-50%, -50%)",
  };
}

function getDetectorToneStyles(color: string, isSelected: boolean) {
  return {
    backgroundColor: isSelected ? color : `${color}22`,
    borderColor: `${color}${isSelected ? "ff" : "9c"}`,
    color: "#fafafa",
  };
}

function HeartRateZoneBars({
  heartRateZones,
}: {
  heartRateZones: HeartRateZoneChartLike | null;
}) {
  if (heartRateZones === null || heartRateZones.zones.length === 0) {
    return <ChartEmptyState body="Distribusi zona heart rate belum tersedia." />;
  }

  const rows = [...heartRateZones.zones].reverse().map((zone, index, reversed) => ({
    color: getZoneColor(zone.zone_key, reversed.length - index - 1),
    key: `Z${reversed.length - index}`,
    zone,
  }));

  return (
    <div className="space-y-4">
      <p className="text-sm leading-7 text-zinc-400">{formatHeartRateZoneReference(heartRateZones)}</p>

      <div className="space-y-2">
        {rows.map((row) => {
          const widthPercentage =
            row.zone.time_percentage > 0 ? Math.max(row.zone.time_percentage, 4) : 0;

          return (
            <div
              key={`${row.key}-${row.zone.zone_key}`}
              className="group relative rounded-[1.1rem] border border-zinc-800 bg-zinc-950/45 px-3.5 py-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="text-base font-semibold tracking-tight text-zinc-100">{row.key}</span>
                  <span className="truncate text-sm text-zinc-500">
                    {formatZoneRangeText(row.zone, row.key, rows.length)}
                  </span>
                </div>
                <div className="shrink-0 text-sm font-medium text-zinc-200">
                  {Math.round(row.zone.time_percentage)}%
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-3">
                <div className="h-7 flex-1 rounded-xl bg-zinc-900/90 p-1">
                  <div
                    className="h-full rounded-xl"
                    style={{
                      backgroundColor: row.color,
                      opacity: row.zone.time_percentage > 0 ? 1 : 0.35,
                      width: `${widthPercentage}%`,
                    }}
                  />
                </div>
                <div className="w-14 text-right text-xs text-zinc-500">
                  {formatZoneMinutes(row.zone.time_minutes)}
                </div>
              </div>

              <div className="pointer-events-none absolute right-3 top-3 z-10 hidden w-56 rounded-2xl border border-zinc-800 bg-zinc-950/95 px-4 py-3 text-sm leading-6 text-zinc-300 shadow-2xl shadow-black/40 group-hover:block">
                <div className="font-semibold text-zinc-100">
                  {row.key} / {formatZoneRangeText(row.zone, row.key, rows.length)}
                </div>
                <div className="mt-1">
                  {Math.round(row.zone.time_percentage)}% waktu / {formatZoneMinutes(row.zone.time_minutes)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BarChart({
  data,
  invert = false,
  tooltipPrefix,
  valueFormatter,
  valueLabel,
}: {
  data: Array<{
    label: string;
    tooltipLabel?: string;
    value: number;
  }>;
  invert?: boolean;
  tooltipPrefix: string;
  valueFormatter: (value: number) => string;
  valueLabel: string;
}) {
  const [hoveredBar, setHoveredBar] = useState<{
    cursorX: number;
    index: number;
  } | null>(null);

  if (data.length === 0) {
    return <ChartEmptyState body="Data lap belum cukup untuk membuat grafik pace per lap." />;
  }

  const width = 980;
  const height = 248;
  const chart = { bottom: 34, left: 62, right: 14, top: 10 };
  const innerWidth = width - chart.left - chart.right;
  const innerHeight = height - chart.top - chart.bottom;
  const values = data.map((item) => item.value);
  const domain = getNumericDomain(values, 0.1);
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  const barWidth = innerWidth / data.length;
  const step = Math.min(barWidth * 0.9, 84);

  function handleMouseMove(event: ReactMouseEvent<SVGRectElement>) {
    const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!bounds) {
      return;
    }

    const scaleX = width / bounds.width;
    const svgX = (event.clientX - bounds.left) * scaleX;
    const relativeX = clamp(svgX - chart.left, 0, innerWidth - 1);
    const index = clamp(Math.floor(relativeX / barWidth), 0, data.length - 1);

    setHoveredBar({
      cursorX: chart.left + relativeX,
      index,
    });
  }

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`}>
        {buildHorizontalGrid(domain, innerHeight, chart.top).map((line) => (
          <g key={line.key}>
            <line
              x1={chart.left}
              x2={width - chart.right}
              y1={scaleY(line.value, domain.min, domain.max, innerHeight, chart.top, invert)}
              y2={scaleY(line.value, domain.min, domain.max, innerHeight, chart.top, invert)}
              stroke="rgb(39 39 42)"
            />
            <text
              x={chart.left - 10}
              y={scaleY(line.value, domain.min, domain.max, innerHeight, chart.top, invert) + 4}
              fill="rgb(191 219 254)"
              fontSize="12"
              textAnchor="end"
            >
              {valueFormatter(line.value)}
            </text>
          </g>
        ))}
        <line
          x1={chart.left}
          x2={width - chart.right}
          y1={scaleY(avg, domain.min, domain.max, innerHeight, chart.top, invert)}
          y2={scaleY(avg, domain.min, domain.max, innerHeight, chart.top, invert)}
          stroke="rgb(113 113 122)"
          strokeDasharray="5 5"
        />
        {data.map((item, index) => {
          const x = chart.left + index * barWidth + (barWidth - step) / 2;
          const y = scaleY(item.value, domain.min, domain.max, innerHeight, chart.top, invert);
          const barHeight = chart.top + innerHeight - y;

          return (
            <g key={item.label}>
              <rect x={x} y={y} width={step} height={barHeight} rx="6" fill="#4f8cff" opacity="0.88" />
              <text x={x + step / 2} y={height - 10} fill="rgb(191 219 254)" fontSize="13" textAnchor="middle">
                {item.label}
              </text>
            </g>
          );
        })}
        <rect
          x={chart.left}
          y={chart.top}
          width={innerWidth}
          height={innerHeight}
          fill="transparent"
          onMouseLeave={() => setHoveredBar(null)}
          onMouseMove={handleMouseMove}
        />
        {hoveredBar ? (
          (() => {
            const item = data[hoveredBar.index];
            const x = chart.left + hoveredBar.index * barWidth + (barWidth - step) / 2;
            const y = scaleY(item.value, domain.min, domain.max, innerHeight, chart.top, invert);

            return (
              <g className="pointer-events-none">
                <line
                  x1={hoveredBar.cursorX}
                  x2={hoveredBar.cursorX}
                  y1={chart.top}
                  y2={chart.top + innerHeight}
                  stroke="rgba(148,163,184,0.55)"
                  strokeDasharray="4 4"
                />
                <rect
                  x={x}
                  y={y}
                  width={step}
                  height={chart.top + innerHeight - y}
                  rx="6"
                  fill="#93c5fd"
                  opacity="0.24"
                />
                <SvgHoverTooltip
                  canvasWidth={width}
                  x={hoveredBar.cursorX}
                  y={y}
                  primary={`${tooltipPrefix} ${item.tooltipLabel ?? item.label}`}
                  secondary={`${valueLabel} ${valueFormatter(item.value)}`}
                />
              </g>
            );
          })()
        ) : null}
      </svg>
    </div>
  );
}

function LineChart({
  averageValue,
  color,
  data,
  domainMode = "default",
  eventMarkers = [],
  invert = false,
  onSelectEvent,
  selectedEvent = null,
  valueLabel,
  valueFormatter,
  xLabel,
}: {
  averageValue?: number | null;
  color: string;
  data: Array<{
    x: number;
    y: number;
  }>;
  domainMode?: "default" | "pace";
  eventMarkers?: DetectorTimelineEvent[];
  invert?: boolean;
  onSelectEvent?: (eventId: string) => void;
  selectedEvent?: DetectorTimelineEvent | null;
  valueLabel: string;
  valueFormatter: (value: number) => string;
  xLabel: string;
}) {
  const [hoveredPoint, setHoveredPoint] = useState<{
    cursorX: number;
    point: {
      x: number;
      y: number;
    };
    pointX: number;
    pointY: number;
  } | null>(null);

  if (data.length < 2) {
    return <ChartEmptyState body="Data stream belum tersedia untuk membuat grafik ini." />;
  }

  const width = 980;
  const height = 252;
  const chart = { bottom: 36, left: 64, right: 16, top: 10 };
  const innerWidth = width - chart.left - chart.right;
  const innerHeight = height - chart.top - chart.bottom;
  const xValues = data.map((point) => point.x);
  const yValues = data.map((point) => point.y);
  const xDomain = getNumericDomain([0, ...xValues], 0);
  const yDomain =
    domainMode === "pace" ? getPaceChartDomain(yValues, averageValue ?? null) : getNumericDomain(yValues, 0.06);
  const xTickCount = 8;
  const selectedRangeLeft =
    selectedEvent != null
      ? chart.left + ((selectedEvent.startKm - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth
      : null;
  const selectedRangeRight =
    selectedEvent != null
      ? chart.left + ((selectedEvent.endKm - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth
      : null;
  const xTicks = Array.from({ length: xTickCount + 1 }, (_, index) => {
    const value = xDomain.min + ((xDomain.max - xDomain.min) / xTickCount) * index;

    return {
      label: formatChartDistanceTick(value),
      value,
      x: chart.left + ((value - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth,
    };
  });
  const path = data
    .map((point, index) => {
      const x = chart.left + ((point.x - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth;
      const y = scaleY(point.y, yDomain.min, yDomain.max, innerHeight, chart.top, invert);
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

  function handleMouseMove(event: ReactMouseEvent<SVGRectElement>) {
    const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!bounds) {
      return;
    }

    const scaleX = width / bounds.width;
    const svgX = (event.clientX - bounds.left) * scaleX;
    const cursorX = clamp(svgX, chart.left, width - chart.right);
    const nearestPoint = data.reduce<{
      distance: number;
      point: {
        x: number;
        y: number;
      };
      pointX: number;
      pointY: number;
    } | null>((best, point) => {
      const pointX = chart.left + ((point.x - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth;
      const distance = Math.abs(pointX - cursorX);
      if (best === null || distance < best.distance) {
        return {
          distance,
          point,
          pointX,
          pointY: scaleY(point.y, yDomain.min, yDomain.max, innerHeight, chart.top, invert),
        };
      }
      return best;
    }, null);

    if (!nearestPoint) {
      return;
    }

    setHoveredPoint({
      cursorX,
      point: nearestPoint.point,
      pointX: nearestPoint.pointX,
      pointY: nearestPoint.pointY,
    });
  }

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`}>
        {buildHorizontalGrid(yDomain, innerHeight, chart.top).map((line) => (
          <g key={line.key}>
            <line
              x1={chart.left}
              x2={width - chart.right}
              y1={line.y}
              y2={line.y}
              stroke="rgb(39 39 42)"
              strokeDasharray="4 4"
            />
            <text x={chart.left - 10} y={line.y + 4} fill="rgb(191 219 254)" fontSize="12" textAnchor="end">
              {valueFormatter(line.value)}
            </text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={`x-${tick.value.toFixed(2)}`}>
            <line
              x1={tick.x}
              x2={tick.x}
              y1={chart.top}
              y2={chart.top + innerHeight}
              stroke="rgb(32 32 36)"
              strokeDasharray="4 4"
            />
            <text x={tick.x} y={height - 10} fill="rgb(191 219 254)" fontSize="13" textAnchor="middle">
              {tick.label}
            </text>
          </g>
        ))}
        {averageValue != null && Number.isFinite(averageValue) ? (
          <line
            x1={chart.left}
            x2={width - chart.right}
            y1={scaleY(averageValue, yDomain.min, yDomain.max, innerHeight, chart.top, invert)}
            y2={scaleY(averageValue, yDomain.min, yDomain.max, innerHeight, chart.top, invert)}
            stroke="rgb(113 113 122)"
            strokeDasharray="5 5"
          />
        ) : null}
        {selectedRangeLeft != null && selectedRangeRight != null ? (
          <>
            <rect
              x={Math.min(selectedRangeLeft, selectedRangeRight)}
              y={chart.top}
              width={Math.max(Math.abs(selectedRangeRight - selectedRangeLeft), 2)}
              height={innerHeight}
              fill="rgba(125,211,252,0.12)"
            />
            <line
              x1={selectedRangeLeft}
              x2={selectedRangeLeft}
              y1={chart.top}
              y2={chart.top + innerHeight}
              stroke="rgba(125,211,252,0.5)"
              strokeDasharray="4 4"
            />
            <line
              x1={selectedRangeRight}
              x2={selectedRangeRight}
              y1={chart.top}
              y2={chart.top + innerHeight}
              stroke="rgba(125,211,252,0.5)"
              strokeDasharray="4 4"
            />
          </>
        ) : null}
        <path d={path} fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {eventMarkers.map((event) => {
          const centerKm = event.startKm + (event.endKm - event.startKm) / 2;
          const markerX = chart.left + ((centerKm - xDomain.min) / (xDomain.max - xDomain.min || 1)) * innerWidth;
          const isSelected = selectedEvent?.id === event.id;

          return (
            <g
              key={event.id}
              className={onSelectEvent ? "cursor-pointer" : ""}
              onClick={() => onSelectEvent?.(event.id)}
            >
              <line
                x1={markerX}
                x2={markerX}
                y1={chart.top}
                y2={chart.top + 10}
                stroke={event.color}
                strokeWidth={isSelected ? 2.5 : 1.5}
                opacity={isSelected ? 1 : 0.8}
              />
              <circle
                cx={markerX}
                cy={chart.top + 4}
                r={isSelected ? 4.5 : 3.5}
                fill={event.color}
                stroke="rgb(9 9 11)"
                strokeWidth="1.5"
              />
            </g>
          );
        })}
        <rect
          x={chart.left}
          y={chart.top}
          width={innerWidth}
          height={innerHeight}
          fill="transparent"
          onMouseLeave={() => setHoveredPoint(null)}
          onMouseMove={handleMouseMove}
        />
        {hoveredPoint ? (
          <g className="pointer-events-none">
            <line
              x1={hoveredPoint.cursorX}
              x2={hoveredPoint.cursorX}
              y1={chart.top}
              y2={chart.top + innerHeight}
              stroke="rgba(148,163,184,0.55)"
              strokeDasharray="4 4"
            />
            <circle
              cx={hoveredPoint.pointX}
              cy={hoveredPoint.pointY}
              r="5"
              fill={color}
              stroke="rgb(9 9 11)"
              strokeWidth="2"
            />
            <SvgHoverTooltip
              canvasWidth={width}
              x={hoveredPoint.cursorX}
              y={hoveredPoint.pointY}
              primary={`Jarak ${formatChartDistanceTick(hoveredPoint.point.x)} ${xLabel}`}
              secondary={
                selectedEvent != null &&
                hoveredPoint.point.x >= selectedEvent.startKm &&
                hoveredPoint.point.x <= selectedEvent.endKm
                  ? `${valueLabel} ${valueFormatter(hoveredPoint.point.y)} / ${selectedEvent.label}`
                  : `${valueLabel} ${valueFormatter(hoveredPoint.point.y)}`
              }
            />
          </g>
        ) : null}
        <text x={width / 2} y={height - 1} fill="rgb(163 163 163)" fontSize="13" textAnchor="middle">
          {xLabel}
        </text>
      </svg>
    </div>
  );
}

function buildHorizontalGrid(
  domain: { max: number; min: number },
  innerHeight: number,
  yTop: number,
) {
  return Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    const value = domain.min + (domain.max - domain.min) * ratio;
    const y = yTop + innerHeight - ratio * innerHeight;

    return {
      key: `grid-${index}`,
      value,
      y,
    };
  });
}

function scaleY(
  value: number,
  min: number,
  max: number,
  innerHeight: number,
  top: number,
  invert: boolean,
) {
  const ratio = clamp((value - min) / (max - min || 1), 0, 1);
  if (invert) {
    return top + ratio * innerHeight;
  }
  return top + innerHeight - ratio * innerHeight;
}

function getNumericDomain(values: number[], paddingRatio: number) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 1);

  return {
    max: max + range * paddingRatio,
    min: Math.max(0, min - range * paddingRatio),
  };
}

function getPaceChartDomain(values: number[], averageValue: number | null) {
  const ordered = [...values].filter(Number.isFinite).sort((left, right) => left - right);
  if (ordered.length === 0) {
    return { max: 0, min: 0 };
  }

  const lower = quantile(ordered, 0.12);
  const upper = quantile(ordered, 0.88);
  const focusMin = Math.min(lower, averageValue ?? lower);
  const focusMax = Math.max(upper, averageValue ?? upper);
  const paddingSeconds = 75;
  const minimumSpan = 180;

  let min = Math.max(0, focusMin - paddingSeconds);
  let max = focusMax + paddingSeconds;

  if (max - min < minimumSpan) {
    const center = (max + min) / 2;
    min = Math.max(0, center - minimumSpan / 2);
    max = center + minimumSpan / 2;
  }

  return { max, min };
}

function quantile(values: number[], q: number) {
  if (values.length === 1) {
    return values[0];
  }

  const position = (values.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.min(lower + 1, values.length - 1);
  const fraction = position - lower;

  return values[lower] + (values[upper] - values[lower]) * fraction;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function formatPaceAxisTick(value: number) {
  if (!Number.isFinite(value)) {
    return "-";
  }

  const totalSeconds = Math.round(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}'${seconds.toString().padStart(2, "0")}"`;
}

function formatChartDistanceTick(value: number) {
  if (!Number.isFinite(value)) {
    return "-";
  }

  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

function formatHeartRateZoneReference(heartRateZones: HeartRateZoneChartLike) {
  if (heartRateZones.method === "max_heart_rate") {
    return "Berdasarkan max heart rate di profil Anda.";
  }

  if (heartRateZones.method === "heart_rate_reserve") {
    return "Berdasarkan heart rate reserve dari max HR dan resting HR di profil Anda.";
  }

  return heartRateZones.reference;
}

function formatZoneRangeText(
  zone: HeartRateZoneChartLike["zones"][number],
  zoneLabel: string,
  totalZones: number,
) {
  const numericZone = Number(zoneLabel.replace("Z", ""));

  if (zone.lower_bpm == null && zone.upper_bpm == null) {
    return zone.range_label;
  }

  if (numericZone === totalZones) {
    return zone.lower_bpm != null ? `>${zone.lower_bpm} bpm` : zone.range_label;
  }

  if (numericZone === 1) {
    return zone.upper_bpm != null ? `0-${zone.upper_bpm} bpm` : zone.range_label;
  }

  if (zone.lower_bpm != null && zone.upper_bpm != null) {
    return `${zone.lower_bpm}-${zone.upper_bpm} bpm`;
  }

  return zone.range_label;
}

function formatZoneMinutes(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "0 mnt";
  }

  if (value < 10) {
    return `${value.toFixed(1)} mnt`;
  }

  return `${Math.round(value)} mnt`;
}

function getStatValueClassName(tone?: StatPillTone) {
  switch (tone) {
    case "green":
      return "text-emerald-400";
    case "yellow":
      return "text-yellow-300";
    default:
      return "text-zinc-100";
  }
}

function createFallbackInsight(
  analysisContext: ActivityAnalysisContextLike | null,
  heartRateZones: HeartRateZoneChartLike | null,
): ActivityInsight | null {
  if (analysisContext === null && heartRateZones === null) {
    return null;
  }

  const dominantZone = heartRateZones?.zones.reduce<HeartRateZoneChartLike["zones"][number] | null>((best, zone) => {
    if (best === null || zone.time_percentage > best.time_percentage) {
      return zone;
    }
    return best;
  }, null);
  const events = (analysisContext?.context.detectors ?? []).flatMap((detector) =>
    detector.occurrences.slice(0, 1).map((occurrence) => ({
      so_what: occurrence.explanation,
      type: detector.type.replace(/_/g, " "),
      what: `Terjadi pada menit ${occurrence.start_minute}-${occurrence.end_minute}.`,
      when: `${occurrence.start_minute}-${occurrence.end_minute} min`,
      why: Object.values(occurrence.evidence).slice(0, 2).join(" / "),
    })),
  );

  return {
    coach_note: analysisContext?.context.run_profile.reason,
    effort_comment: dominantZone
      ? `Sebagian besar sesi berada di ${dominantZone.zone} (${dominantZone.time_percentage}%), jadi effort utamanya terkonsentrasi di zona itu.`
      : undefined,
    evaluation: analysisContext?.context.run_profile.comparison_basis,
    events: events.length > 0 ? events.slice(0, 3) : undefined,
    next_run_focus: analysisContext?.context.run_profile.segmentation_method,
    summary: dominantZone
      ? `Distribusi effort paling besar ada di ${dominantZone.zone}. ${analysisContext?.context.run_profile.reason ?? ""}`.trim()
      : analysisContext?.context.run_profile.reason,
  };
}

function hasMeaningfulInsightEvent(event: ActivityInsightEvent | undefined): event is ActivityInsightEvent {
  if (!event) {
    return false;
  }

  return Boolean(event.type || event.what || event.why || event.so_what || event.when);
}
