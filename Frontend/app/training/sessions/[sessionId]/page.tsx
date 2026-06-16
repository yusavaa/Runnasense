"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import { fetchApi, getApiBaseUrl } from "@/lib/api";
import { getAuthSession } from "@/lib/auth";
import {
  formatDateShort,
  formatDayName,
  formatDistanceKm,
  formatDuration,
  formatHeartRate,
  formatPace,
  localizeActivityType,
} from "@/lib/activity-presentation";
import {
  buildSessionHeadline,
  findTrainingSession,
  formatActualHrRpe,
  formatBlockTarget,
  formatHrRpe,
  formatOptionalDistance,
  formatOptionalMinutes,
  formatPaceRange,
  getSessionStatusClassName,
  getSessionTypeClassName,
  hasActualData,
  localizeBlockType,
  localizeSessionStatus,
  recalculateWeekActualDistance,
  type TrainingPlanResponse,
  type TrainingSessionWeekActivitiesResponse,
  type TrainingSessionResponse,
  type TrainingWeekResponse,
} from "@/lib/training-presentation";

type SessionDetailState = {
  plan: TrainingPlanResponse;
  session: TrainingSessionResponse;
  week: TrainingWeekResponse;
};

export default function TrainingSessionDetailPage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadingWeekActivities, setLoadingWeekActivities] = useState(true);
  const [linkingActivityId, setLinkingActivityId] = useState<number | null>(null);
  const [markingSkipped, setMarkingSkipped] = useState(false);
  const [savingActualNotes, setSavingActualNotes] = useState(false);
  const [selectedActivityId, setSelectedActivityId] = useState<number | null>(null);
  const [actualNotesDraft, setActualNotesDraft] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activitiesErrorMessage, setActivitiesErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [state, setState] = useState<SessionDetailState | null>(null);
  const [weekActivities, setWeekActivities] =
    useState<TrainingSessionWeekActivitiesResponse | null>(null);

  useEffect(() => {
    const authSession = getAuthSession();
    if (authSession === null) {
      router.replace("/");
      return;
    }
    const activeSession = authSession;

    const sessionIdParam = Array.isArray(params.sessionId)
      ? params.sessionId[0]
      : params.sessionId;
    const sessionId = Number(sessionIdParam);
    if (!Number.isFinite(sessionId) || sessionId <= 0) {
      router.replace("/training");
      return;
    }

    let active = true;

    async function loadSessionDetail() {
      try {
        const plan = await fetchActiveTrainingPlan(activeSession.userId);
        if (!active) {
          return;
        }

        if (plan === null) {
          setErrorMessage("Plan aktif tidak ditemukan.");
          setLoading(false);
          setLoadingWeekActivities(false);
          return;
        }

        const result = findTrainingSession(plan, sessionId);
        if (!result) {
          setErrorMessage("Sesi tidak ditemukan di plan aktif.");
          setLoading(false);
          setLoadingWeekActivities(false);
          return;
        }

        setState({
          plan,
          session: result.session,
          week: result.week,
        });
        setActualNotesDraft(result.session.actual_notes ?? "");
        setSelectedActivityId(result.session.linked_activity_id ?? null);
        setLoading(false);

        try {
          const activities = await fetchWeekActivities(result.session.id);
          if (!active) {
            return;
          }

          setWeekActivities(activities);
          setSelectedActivityId(
            result.session.linked_activity_id ??
              activities.activities[0]?.id ??
              null,
          );
        } catch (error) {
          if (!active) {
            return;
          }

          setActivitiesErrorMessage(
            error instanceof Error
              ? error.message
              : "Gagal memuat aktivitas minggu ini.",
          );
        } finally {
          if (active) {
            setLoadingWeekActivities(false);
          }
        }
      } catch (error) {
        if (!active) {
          return;
        }

        setErrorMessage(
          error instanceof Error ? error.message : "Gagal memuat detail sesi.",
        );
        setLoading(false);
        setLoadingWeekActivities(false);
      }
    }

    loadSessionDetail();

    return () => {
      active = false;
    };
  }, [params.sessionId, router]);

  async function handleAttachActivity() {
    if (state === null || selectedActivityId == null) {
      return;
    }

    setLinkingActivityId(selectedActivityId);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedSession = await fetchApi<TrainingSessionResponse>(
        `/training-plans/sessions/${state.session.id}/attach-activity/${selectedActivityId}`,
        {
          method: "POST",
          body: JSON.stringify({
            actual_notes: normalizeActualNotes(actualNotesDraft),
          }),
        },
      );

      applyUpdatedSession(updatedSession);
      setSuccessMessage("Aktivitas berhasil di-link ke sesi latihan.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Gagal me-link aktivitas.",
      );
    } finally {
      setLinkingActivityId(null);
    }
  }

  async function handleMarkSkipped() {
    if (state === null) {
      return;
    }

    setMarkingSkipped(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedSession = await fetchApi<TrainingSessionResponse>(
        `/training-plans/sessions/${state.session.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            actual_completed: false,
            actual_notes: normalizeActualNotes(actualNotesDraft),
            status: "skipped",
          }),
        },
      );

      applyUpdatedSession(updatedSession);
      setSuccessMessage("Sesi ditandai skip dan catatan aktual tersimpan.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Gagal menandai sesi sebagai skip.",
      );
    } finally {
      setMarkingSkipped(false);
    }
  }

  async function handleSaveActualNotes() {
    if (state === null) {
      return;
    }

    setSavingActualNotes(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedSession = await fetchApi<TrainingSessionResponse>(
        `/training-plans/sessions/${state.session.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            actual_notes: normalizeActualNotes(actualNotesDraft),
          }),
        },
      );

      applyUpdatedSession(updatedSession);
      setSuccessMessage("Catatan aktual berhasil diperbarui.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Gagal menyimpan catatan aktual.",
      );
    } finally {
      setSavingActualNotes(false);
    }
  }

  const detail = state?.session ?? null;
  const week = state?.week ?? null;
  const isRestSession = detail?.session_type?.toLowerCase() === "rest";
  const canSaveActualNotes =
    detail !== null &&
    (detail.linked_activity_id != null ||
      ["completed", "partial", "skipped"].includes(detail.status));
  const canMarkSkipped =
    detail !== null &&
    detail.linked_activity_id == null &&
    detail.status === "planned";

  function applyUpdatedSession(updatedSession: TrainingSessionResponse) {
    setState((current) => {
      if (current === null) {
        return current;
      }

      const nextWeeks = current.plan.weeks.map((planWeek) => {
        if (planWeek.week_number !== current.week.week_number) {
          return planWeek;
        }

        const nextSessions = planWeek.sessions.map((session) =>
          session.id === updatedSession.id ? updatedSession : session,
        );

        return {
          ...planWeek,
          actual_distance_km: recalculateWeekActualDistance(nextSessions),
          sessions: nextSessions,
        };
      });

      const nextPlan = { ...current.plan, weeks: nextWeeks };
      const nextMatch = findTrainingSession(nextPlan, updatedSession.id);

      if (!nextMatch) {
        return current;
      }

      return {
        plan: nextPlan,
        session: nextMatch.session,
        week: nextMatch.week,
      };
    });

    setActualNotesDraft(updatedSession.actual_notes ?? "");
    setSelectedActivityId((current) => updatedSession.linked_activity_id ?? current);
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="training" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
              Detail sesi
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">
              Informasi sesi latihan
            </h1>
          </div>
          <Link
            href="/training"
            className="rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-300 transition hover:border-zinc-600 hover:text-white"
          >
            Kembali ke rencana
          </Link>
        </div>

        {errorMessage ? (
          <Notice tone="error" title="Terjadi masalah.">
            {errorMessage}
          </Notice>
        ) : null}

        {successMessage ? (
          <Notice tone="success" title="Perubahan tersimpan.">
            {successMessage}
          </Notice>
        ) : null}

        {loading ? (
          <Panel>
            <EmptyState
              title="Memuat detail sesi..."
              body="Mohon tunggu, kami sedang mengambil sesi dari plan aktif Anda."
            />
          </Panel>
        ) : detail === null || week === null ? (
          <Panel>
            <EmptyState
              title="Sesi tidak tersedia."
              body="Kembali ke halaman training untuk memilih sesi lain."
            />
          </Panel>
        ) : (
          <>
            <Panel>
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-zinc-800 px-3 py-1 text-xs uppercase tracking-[0.16em] text-zinc-400">
                      Minggu {week.week_number}
                    </span>
                    <span className="rounded-full border border-zinc-800 px-3 py-1 text-xs uppercase tracking-[0.16em] text-zinc-400">
                      {formatDayName(detail.day)}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs uppercase tracking-[0.16em] ${getSessionTypeClassName(detail.session_type)}`}
                    >
                      {localizeActivityType(detail.session_type)}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs ${getSessionStatusClassName(detail.status)}`}
                    >
                      {localizeSessionStatus(detail.status)}
                    </span>
                  </div>

                  <h2 className="mt-4 text-3xl font-semibold tracking-tight text-zinc-50">
                    {buildSessionHeadline(detail)}
                  </h2>

                  {detail.goal ? (
                    <p className="mt-3 text-base text-zinc-300">{detail.goal}</p>
                  ) : null}

                  {detail.guidance ? (
                    <p className="mt-3 text-sm leading-7 text-zinc-400">
                      {detail.guidance}
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:w-[390px] xl:w-[430px]">
                  <DetailStat
                    label="Target jarak"
                    value={formatOptionalDistance(detail.planned_distance_km)}
                  />
                  <DetailStat
                    label="Durasi"
                    value={formatOptionalMinutes(detail.planned_duration_min)}
                  />
                  <DetailStat
                    label="Pace"
                    value={formatPaceRange(
                      detail.target_pace_min,
                      detail.target_pace_max,
                    )}
                  />
                  <DetailStat
                    label="HR / RPE"
                    value={formatHrRpe(
                      detail.target_hr_min,
                      detail.target_hr_max,
                      detail.target_rpe_min,
                      detail.target_rpe_max,
                    )}
                  />
                </div>
              </div>
            </Panel>

            <div className={`grid gap-6 ${isRestSession ? "" : "xl:grid-cols-[minmax(0,1fr)_320px]"}`}>
              <div className="space-y-6">
                {detail.blocks.length > 0 ? (
                  <Panel>
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
                      Workout blocks
                    </p>
                    <div className="mt-4 space-y-3">
                      {detail.blocks.map((block) => (
                        <div
                          key={block.id}
                          className="rounded-[1.4rem] border border-zinc-800 bg-zinc-950/45 px-4 py-4"
                        >
                          <div className="font-medium text-zinc-100">
                            {localizeBlockType(block.block_type)}
                            {block.repeat_count ? ` x${block.repeat_count}` : ""}
                          </div>
                          <div className="mt-2 text-sm text-zinc-400">
                            {formatBlockTarget(block)}
                          </div>
                          {block.notes ? (
                            <div className="mt-2 text-sm leading-6 text-zinc-500">
                              {block.notes}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </Panel>
                ) : null}

                {hasActualData(detail) ? (
                  <Panel>
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
                      Data aktual
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <DetailStat
                        label="Aktual jarak"
                        value={formatOptionalDistance(detail.actual_distance_km)}
                      />
                      <DetailStat
                        label="Aktual durasi"
                        value={formatOptionalMinutes(detail.actual_duration_min)}
                      />
                      <DetailStat
                        label="Aktual pace"
                        value={detail.actual_avg_pace || "-"}
                      />
                      <DetailStat
                        label="Aktual HR / RPE"
                        value={formatActualHrRpe(
                          detail.actual_avg_hr,
                          detail.actual_rpe,
                        )}
                      />
                    </div>
                  </Panel>
                ) : null}

                {detail.success_hint ? (
                  <Panel>
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
                      Success hint
                    </p>
                    <p className="mt-4 text-sm leading-7 text-zinc-400">
                      {detail.success_hint}
                    </p>
                  </Panel>
                ) : null}

              </div>

              {!isRestSession ? (
                <div className="space-y-4">
                  <Panel>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
                          Hubungkan aktivitas
                        </p>
                        <p className="mt-3 text-sm leading-6 text-zinc-500">
                          Hubungkan untuk menyelesaikan sesi.
                        </p>
                      </div>
                      {detail.linked_activity ? (
                        <span className="rounded-full border border-emerald-800/70 bg-emerald-950/30 px-3 py-1 text-[11px] uppercase tracking-[0.16em] text-emerald-200">
                          Terhubung
                        </span>
                      ) : null}
                    </div>

                    {weekActivities ? (
                      <p className="mt-2 text-xs uppercase tracking-[0.16em] text-zinc-600">
                        {formatDateShort(weekActivities.week_start_date)} -{" "}
                        {formatDateShort(weekActivities.week_end_date)}
                      </p>
                    ) : null}

                    {detail.linked_activity ? (
                      <div className="mt-4 rounded-[1.35rem] border border-emerald-900/60 bg-emerald-950/20 px-4 py-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-zinc-100">
                              {detail.linked_activity.name || "Aktivitas terhubung"}
                            </div>
                            <div className="mt-1 text-xs text-zinc-500">
                              {formatDateShort(detail.linked_activity.start_date)} /{" "}
                              {localizeActivityType(detail.linked_activity.type)}
                            </div>
                          </div>
                          <Link
                            href={`/activities/${detail.linked_activity.id}`}
                            className="shrink-0 rounded-full border border-emerald-800/70 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:border-emerald-700 hover:text-emerald-100"
                          >
                            Buka aktivitas
                          </Link>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-300">
                          <span className="rounded-full border border-zinc-800 px-2.5 py-1">
                            {formatDistanceKm(detail.linked_activity.distance / 1000)} km
                          </span>
                          <span className="rounded-full border border-zinc-800 px-2.5 py-1">
                            {formatDuration(detail.linked_activity.moving_time)}
                          </span>
                          <span className="rounded-full border border-zinc-800 px-2.5 py-1">
                            {formatPace(
                              detail.linked_activity.distance,
                              detail.linked_activity.moving_time,
                            )}
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {activitiesErrorMessage ? (
                      <p className="mt-4 text-sm text-red-300">{activitiesErrorMessage}</p>
                    ) : loadingWeekActivities ? (
                      <p className="mt-4 text-sm text-zinc-500">
                        Memuat aktivitas minggu ini...
                      </p>
                    ) : weekActivities && weekActivities.activities.length > 0 ? (
                      <>
                        <div className="mt-4 rounded-[1.25rem] border border-zinc-800 bg-zinc-950/45 px-4 py-3">
                          <div className="mb-2 text-[11px] uppercase tracking-[0.16em] text-zinc-600">
                            Pilih aktivitas
                          </div>
                          <select
                            value={selectedActivityId ?? ""}
                            onChange={(event) =>
                              setSelectedActivityId(Number(event.target.value) || null)
                            }
                            className="w-full bg-transparent text-sm text-zinc-100 outline-none"
                          >
                            {weekActivities.activities.map((activity) => (
                              <option
                                key={activity.id}
                                value={activity.id}
                                className="bg-zinc-950 text-zinc-100"
                              >
                                {buildActivityOptionLabel(activity)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <SelectedActivityPreview
                          activity={
                            weekActivities.activities.find(
                              (activity) => activity.id === selectedActivityId,
                            ) ?? null
                          }
                        />

                        <button
                          type="button"
                          disabled={linkingActivityId !== null || selectedActivityId == null}
                          onClick={handleAttachActivity}
                          className="mt-4 w-full rounded-full bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                        >
                          {linkingActivityId !== null ? "Menghubungkan aktivitas..." : "Hubungkan ke sesi"}
                        </button>
                      </>
                    ) : (
                      <p className="mt-4 text-sm text-zinc-500">
                        Belum ada aktivitas lari pada minggu sesi ini.
                      </p>
                    )}
                  </Panel>

                  <Panel>
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">
                      Catatan
                    </p>
                    <p className="mt-2 text-sm leading-6 text-zinc-500">
                      Bagaimana perasaan dan kondisi anda setelah menyelesaikan sesi ini?
                    </p>
                      <textarea
                        id="actual-notes"
                        value={actualNotesDraft}
                        onChange={(event) => setActualNotesDraft(event.target.value)}
                        placeholder="Contoh: betis kiri terasa kencang, easy run terasa lebih berat dari biasanya, atau lutut kanan mulai nyeri ringan."
                        className="mt-2 min-h-32 w-full resize-y rounded-[1rem] border border-zinc-800 bg-zinc-950 px-3 py-3 text-sm leading-6 text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-zinc-700"
                      />
                    <div className="mt-3 flex flex-col gap-2.5">
                      {canMarkSkipped ? (
                        <button
                          type="button"
                          disabled={markingSkipped || savingActualNotes}
                          onClick={handleMarkSkipped}
                          className="w-full rounded-full border border-amber-800/70 bg-amber-950/30 px-4 py-2.5 text-sm font-medium text-amber-100 transition hover:border-amber-700 hover:bg-amber-950/40 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-500"
                        >
                          {markingSkipped ? "Menyimpan skip..." : "Tandai sesi ini skip"}
                        </button>
                      ) : null}

                      {canSaveActualNotes ? (
                        <button
                          type="button"
                          disabled={savingActualNotes || markingSkipped}
                          onClick={handleSaveActualNotes}
                          className="w-full rounded-full bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                        >
                          {savingActualNotes ? "Menyimpan catatan..." : "Simpan"}
                        </button>
                      ) : (
                        <p className="text-sm leading-6 text-zinc-500">
                          Link aktivitas atau tandai sesi sebagai skip terlebih dulu sebelum menyimpan catatan aktual.
                        </p>
                      )}
                    </div>
                  </Panel>
                </div>
              ) : null}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <section className="rounded-[1.75rem] border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl shadow-black/20">
      {children}
    </section>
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

function EmptyState({
  body,
  title,
}: {
  body: string;
  title: string;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-950/40 p-6">
      <strong className="block text-base font-medium text-zinc-100">{title}</strong>
      <p className="mt-2 text-sm leading-6 text-zinc-500">{body}</p>
    </div>
  );
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.25rem] border border-zinc-800 bg-zinc-950/45 px-4 py-3">
      <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">{label}</div>
      <div className="mt-2 whitespace-nowrap text-sm font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function SelectedActivityPreview({
  activity,
}: {
  activity: TrainingSessionWeekActivitiesResponse["activities"][number] | null;
}) {
  if (activity === null) {
    return null;
  }

  return (
    <div className="mt-4 rounded-[1.25rem] border border-zinc-800 bg-zinc-950/45 px-4 py-3">
      <div className="text-sm font-medium text-zinc-100">
        {activity.name || "Aktivitas lari"}
      </div>
      <div className="mt-1 text-xs text-zinc-500">
        {formatDateShort(activity.start_date)} / {localizeActivityType(activity.type)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-300">
        <div className="rounded-xl border border-zinc-800 px-3 py-2">
          {formatDistanceKm(activity.distance / 1000)} km
        </div>
        <div className="rounded-xl border border-zinc-800 px-3 py-2">
          {formatDuration(activity.moving_time)}
        </div>
        <div className="rounded-xl border border-zinc-800 px-3 py-2">
          {formatPace(activity.distance, activity.moving_time)}
        </div>
        <div className="rounded-xl border border-zinc-800 px-3 py-2">
          {formatHeartRate(activity.average_heartrate)}
        </div>
      </div>
    </div>
  );
}

async function fetchActiveTrainingPlan(userId: number): Promise<TrainingPlanResponse | null> {
  const response = await fetch(
    `${getApiBaseUrl()}/training-plans/active?user_id=${userId}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    },
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Gagal memuat plan aktif.");
  }

  return (await response.json()) as TrainingPlanResponse;
}

async function fetchWeekActivities(
  sessionId: number,
): Promise<TrainingSessionWeekActivitiesResponse> {
  return fetchApi<TrainingSessionWeekActivitiesResponse>(
    `/training-plans/sessions/${sessionId}/week-activities`,
  );
}

function buildActivityOptionLabel(
  activity: TrainingSessionWeekActivitiesResponse["activities"][number],
) {
  return `${formatDateShort(activity.start_date)} - ${formatDistanceKm(activity.distance / 1000)} km - ${activity.name || localizeActivityType(activity.type)}`;
}

function normalizeActualNotes(value: string): string | null {
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}
