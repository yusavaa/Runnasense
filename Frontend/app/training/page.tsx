"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import { fetchApi, getApiBaseUrl } from "@/lib/api";
import { getAuthSession, type AuthSession } from "@/lib/auth";
import {
  formatDayName,
  formatDistanceKm,
  localizeActivityType,
} from "@/lib/activity-presentation";
import {
  buildSessionHeadline,
  getActiveTrainingWeek,
  getAdaptationToneClassName,
  getSessionStatusClassName,
  getSessionTypeClassName,
  isSessionDone,
  localizeAdaptationAction,
  localizePhase,
  localizeSessionStatus,
  type TrainingPlanResponse,
  type TrainingWeekResponse,
  type WeeklyEvaluationResponse,
} from "@/lib/training-presentation";

type UserResponse = {
  first_name?: string | null;
  id: number;
  last_name?: string | null;
  profile?: {
    fitness_level?: string | null;
    max_heart_rate?: number | null;
    preferred_training_days?: string[] | null;
    running_days_per_week?: number | null;
    weekly_target_distance?: number | null;
  } | null;
  username?: string | null;
};

type TrainingPlanGenerateResponse = {
  model: string;
  plan: TrainingPlanResponse;
};

type TrainingWeekGenerateResponse = {
  model: string;
  week: TrainingWeekResponse;
};

type TrainingWeekReviewGenerateResponse = {
  evaluation: WeeklyEvaluationResponse;
  model: string;
};

type PageState = {
  plan: TrainingPlanResponse | null;
  session: AuthSession;
  user: UserResponse;
};

const goalOptions = ["5K", "10K", "Half Marathon", "Marathon"] as const;
const durationOptions = [6, 8, 12, 16] as const;

export default function TrainingPage() {
  const router = useRouter();
  const weekButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pageState, setPageState] = useState<PageState | null>(null);
  const [selectedWeekNumber, setSelectedWeekNumber] = useState<number | null>(null);
  const [goal, setGoal] = useState<string>(goalOptions[1]);
  const [goalDate, setGoalDate] = useState(getDefaultGoalDate());
  const [durationWeeks, setDurationWeeks] = useState<number>(durationOptions[2]);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [generatingWeekNumber, setGeneratingWeekNumber] = useState<number | null>(null);
  const [generatingReviewWeekId, setGeneratingReviewWeekId] = useState<number | null>(null);

  useEffect(() => {
    const session = getAuthSession();
    if (session === null) {
      router.replace("/");
      return;
    }
    const activeSession = session;

    let active = true;

    async function loadTrainingPage() {
      try {
        const [user, plan] = await Promise.all([
          fetchApi<UserResponse>(`/users/${activeSession.userId}`),
          fetchActiveTrainingPlan(activeSession.userId),
        ]);

        if (!active) {
          return;
        }

        setPageState({
          plan,
          session: activeSession,
          user,
        });
        setSelectedWeekNumber(getActiveTrainingWeek(plan)?.week_number ?? null);
        setLoading(false);
      } catch (error) {
        if (!active) {
          return;
        }

        setErrorMessage(error instanceof Error ? error.message : "Gagal memuat rencana latihan.");
        setLoading(false);
      }
    }

    loadTrainingPage();

    return () => {
      active = false;
    };
  }, [router]);

  const plan = pageState?.plan ?? null;
  const user = pageState?.user ?? null;
  const hasProfile = user?.profile != null;
  const selectedWeek =
    plan?.weeks.find((week) => week.week_number === selectedWeekNumber) ??
    getActiveTrainingWeek(plan) ??
    null;
  const completedSessions = selectedWeek ? selectedWeek.sessions.filter(isSessionDone).length : 0;
  const totalSessions = selectedWeek
    ? selectedWeek.sessions.filter((session) => session.session_type !== "rest").length
    : 0;
  const canRegenerateSelectedWeek =
    selectedWeek != null &&
    selectedWeek.sessions.length > 0 &&
    selectedWeek.sessions.every((session) => session.status === "planned");
  const canGenerateSelectedWeekReview =
    selectedWeek !== null && isWeeklyReviewReady(selectedWeek);

  useEffect(() => {
    if (selectedWeekNumber == null) {
      return;
    }

    const activeButton = weekButtonRefs.current[selectedWeekNumber];
    activeButton?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "start",
    });
  }, [selectedWeekNumber]);

  async function handleGeneratePlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pageState === null) {
      return;
    }

    setGeneratingPlan(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetchApi<TrainingPlanGenerateResponse>("/training-plans/generate", {
        method: "POST",
        body: JSON.stringify({
          analysis_window_days: 28,
          duration_weeks: durationWeeks,
          goal,
          goal_date: goalDate,
          user_id: pageState.session.userId,
        }),
      });

      setPageState({
        ...pageState,
        plan: response.plan,
      });
      setSelectedWeekNumber(getActiveTrainingWeek(response.plan)?.week_number ?? null);
      setSuccessMessage("Rencana latihan baru berhasil dibuat.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal membuat rencana latihan.");
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function handleGenerateWeekSessions(weekNumber: number, forceRegenerate: boolean) {
    if (plan === null) {
      return;
    }

    setGeneratingWeekNumber(weekNumber);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetchApi<TrainingWeekGenerateResponse>(
        `/training-plans/${plan.id}/weeks/${weekNumber}/generate-sessions`,
        {
          method: "POST",
          body: JSON.stringify({
            force_regenerate: forceRegenerate,
          }),
        },
      );

      setPageState((current) => {
        if (current === null || current.plan === null) {
          return current;
        }

        return {
          ...current,
          plan: {
            ...current.plan,
            weeks: current.plan.weeks.map((week) =>
              week.week_number === weekNumber ? response.week : week,
            ),
          },
        };
      });
      setSuccessMessage(
        forceRegenerate
          ? `Sesi minggu ${weekNumber} berhasil digenerate ulang.`
          : `Sesi minggu ${weekNumber} berhasil dibuat.`,
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal membuat sesi mingguan.");
    } finally {
      setGeneratingWeekNumber(null);
    }
  }

  async function handleGenerateWeekReview(week: TrainingWeekResponse, forceRegenerate: boolean) {
    if (plan === null) {
      return;
    }

    setGeneratingReviewWeekId(week.id);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetchApi<TrainingWeekReviewGenerateResponse>(
        `/training-plans/weeks/${week.id}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            force_regenerate: forceRegenerate,
          }),
        },
      );

      setPageState((current) => {
        if (current === null || current.plan === null) {
          return current;
        }

        return {
          ...current,
          plan: {
            ...current.plan,
            weeks: current.plan.weeks.map((item) =>
              item.id === week.id
                ? {
                    ...item,
                    evaluation: response.evaluation,
                  }
                : item,
            ),
          },
        };
      });
      setSuccessMessage(`Review minggu ${week.week_number} berhasil dibuat.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal membuat weekly review.");
    } finally {
      setGeneratingReviewWeekId(null);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="training" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-6 py-10">
        <div className="max-w-4xl">
          <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Rencana Latihan</p>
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
              title="Memuat rencana latihan..."
              body="Mohon tunggu, kami sedang mengambil plan aktif dan profil pelari Anda."
            />
          </Panel>
        ) : plan === null ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Panel>
              {!hasProfile ? (
                <EmptyState
                  title="Profil pelari belum lengkap."
                  body="Isi profil terlebih dahulu agar backend bisa menghasilkan plan yang realistis dan aman."
                  action={
                    <Link
                      href="/profile"
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-700 px-5 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                    >
                      Buka profil
                    </Link>
                  }
                />
              ) : (
                <form className="space-y-6" onSubmit={handleGeneratePlan}>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">Generate plan</p>
                    <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50">Buat rencana latihan baru</h2>
                    <p className="mt-2 text-sm leading-6 text-zinc-400">
                      Goal diset di sini, bukan di halaman profil. Backend akan memakai profil runner dan 28 hari histori aktivitas terbaru.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <label className="block text-sm font-medium text-zinc-200">Goal</label>
                    <div className="flex flex-wrap gap-2">
                      {goalOptions.map((option) => (
                        <button
                          key={option}
                          type="button"
                          className={
                            goal === option
                              ? "rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950"
                              : "rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
                          }
                          onClick={() => setGoal(option)}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={goal}
                      onChange={(event) => setGoal(event.target.value)}
                      className="min-h-12 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-4 text-sm text-zinc-100 outline-none transition focus:border-zinc-600"
                      placeholder="Contoh: 10K, Half Marathon"
                      maxLength={50}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-3 block text-sm font-medium text-zinc-200">Tanggal target</span>
                      <input
                        type="date"
                        value={goalDate}
                        min={getTodayDate()}
                        onChange={(event) => setGoalDate(event.target.value)}
                        className="min-h-12 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-4 text-sm text-zinc-100 outline-none transition focus:border-zinc-600"
                        required
                      />
                    </label>

                    <label className="block">
                      <span className="mb-3 block text-sm font-medium text-zinc-200">Durasi</span>
                      <select
                        value={durationWeeks}
                        onChange={(event) => setDurationWeeks(Number(event.target.value))}
                        className="min-h-12 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-4 text-sm text-zinc-100 outline-none transition focus:border-zinc-600"
                      >
                        {durationOptions.map((option) => (
                          <option key={option} value={option}>
                            {option} minggu
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={generatingPlan || goal.trim().length === 0 || goalDate.length === 0}
                    className="inline-flex min-h-12 items-center justify-center rounded-full bg-zinc-100 px-6 text-sm font-medium text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
                  >
                    {generatingPlan ? "Membuat plan..." : "Buat plan"}
                  </button>
                </form>
              )}
            </Panel>

            <Panel>
              <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">Catatan</p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50">Plan dibuat dari profil dan histori terbaru</h2>
              <p className="mt-4 text-sm leading-7 text-zinc-400">
                Goal diatur di halaman ini. Backend akan memakai profil runner dan 28 hari histori aktivitas terbaru
                untuk menyusun minggu awal dan sesi latihannya.
              </p>
            </Panel>
          </div>
        ) : (
          <>
            <section className="grid gap-4 md:grid-cols-3">
              <MetricCard label="Goal" value={plan.goal} hint={formatDateLong(plan.goal_date)} />
              <MetricCard label="Durasi" value={`${plan.duration_weeks} minggu`} hint={`${plan.weeks.length} minggu tersimpan`} />
              <MetricCard
                label="Progress"
                value={selectedWeek ? `${completedSessions}/${totalSessions}` : "-"}
                hint={selectedWeek ? "Sesi non-rest selesai di minggu terpilih" : "Belum ada minggu"}
              />
            </section>

            <Panel>
              <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">Daftar minggu</p>
              <div className="mt-4 overflow-x-auto pb-2">
                <div className="flex min-w-max gap-3">
                {plan.weeks.map((week) => {
                  const active = selectedWeek?.week_number === week.week_number;
                  const weekCompletedCount = week.sessions.filter(isSessionDone).length;
                  const weekSessionCount = week.sessions.filter((session) => session.session_type !== "rest").length;

                  return (
                    <button
                      key={week.id}
                      ref={(node) => {
                        weekButtonRefs.current[week.week_number] = node;
                      }}
                      type="button"
                      onClick={() => setSelectedWeekNumber(week.week_number)}
                      className={
                        active
                          ? "w-[240px] shrink-0 rounded-[1.5rem] border border-zinc-600 bg-zinc-100/8 px-3.5 py-3.5 text-left"
                          : "w-[240px] shrink-0 rounded-[1.5rem] border border-zinc-800 bg-zinc-950/40 px-3.5 py-3.5 text-left transition hover:border-zinc-700"
                      }
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div>
                          <div className="text-sm font-medium text-zinc-50">Minggu {week.week_number}</div>
                          <div className="mt-1 text-sm text-zinc-500">{localizePhase(week.phase)}</div>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] ${getAdaptationToneClassName(week.adaptation_action)}`}>
                          {localizeAdaptationAction(week.adaptation_action)}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-sm text-zinc-400">
                        <span>{formatDistanceKm(week.target_distance_km)} km</span>
                        <span>{weekCompletedCount}/{weekSessionCount || 0} sesi</span>
                      </div>
                    </button>
                  );
                })}
                </div>
              </div>
            </Panel>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
              <div className="space-y-3">
                {selectedWeek === null ? (
                  <Panel>
                    <EmptyState
                      title="Tidak ada minggu terpilih."
                      body="Pilih salah satu minggu di daftar minggu untuk melihat sesi."
                    />
                  </Panel>
                ) : selectedWeek.sessions.length > 0 ? (
                  <>
                    {selectedWeek.sessions.map((session) => {
                      const cardSummary = getSessionCardSummary(session);

                      return (
                        <Panel
                          key={session.id}
                          className="relative overflow-hidden"
                        >
                          <div
                            aria-hidden="true"
                            className={`absolute bottom-4 left-0 top-4 w-1 rounded-r-full ${getSessionAccentBarClassName(session.session_type)}`}
                          />

                          <div className="flex h-full flex-col pl-2">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full border border-zinc-800 px-2.5 py-1 text-xs uppercase tracking-[0.14em] text-zinc-400">
                                  {formatDayName(session.day)}
                                </span>
                                <span className={`rounded-full px-2.5 py-1 text-xs uppercase tracking-[0.14em] ${getSessionTypeClassName(session.session_type)}`}>
                                  {localizeActivityType(session.session_type)}
                                </span>
                                <span className={`rounded-full px-2.5 py-1 text-xs ${getSessionStatusClassName(session.status)}`}>
                                  {localizeSessionStatus(session.status)}
                                </span>
                              </div>
                              <Link
                                href={`/training/sessions/${session.id}`}
                                className="shrink-0 rounded-full bg-zinc-100 px-3.5 py-2 text-sm font-medium text-zinc-950 transition hover:bg-white"
                              >
                                {getSessionDetailLabel(session.session_type)}
                              </Link>
                            </div>

                            <h3 className="mt-3 text-[1.28rem] font-semibold tracking-tight text-zinc-50 sm:text-[1.42rem]">
                              {buildSessionHeadline(session)}
                            </h3>

                            {cardSummary ? (
                              <p className="mt-1.5 text-[15px] leading-6 text-zinc-300">
                                {cardSummary}
                              </p>
                            ) : null}

                            <div className="mt-3 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-4">
                              <CompactStat
                                label="Hari"
                                value={formatDayName(session.day)}
                              />
                              <CompactStat
                                label="Durasi"
                                value={session.planned_duration_min != null ? `${Math.round(session.planned_duration_min)} menit` : "-"}
                              />
                              <CompactStat
                                label="Target"
                                value={buildSessionTargetValue(session)}
                              />
                              <CompactStat
                                label="Status"
                                value={localizeSessionStatus(session.status)}
                              />
                            </div>
                          </div>
                        </Panel>
                      );
                    })}

                    <WeeklyReviewCard
                      canGenerate={canGenerateSelectedWeekReview}
                      generating={generatingReviewWeekId === selectedWeek.id}
                      onGenerate={(forceRegenerate) => handleGenerateWeekReview(selectedWeek, forceRegenerate)}
                      review={selectedWeek.evaluation ?? null}
                      week={selectedWeek}
                    />
                  </>
                ) : (
                  <Panel>
                    <EmptyState
                      title="Sesi minggu ini belum dibuat."
                      body="Generate sesi untuk minggu ini agar target, guidance, dan struktur workout muncul di sini."
                      action={
                        <WeekActionButton
                          disabled={generatingWeekNumber === selectedWeek.week_number}
                          onClick={() => handleGenerateWeekSessions(selectedWeek.week_number, false)}
                        >
                          {generatingWeekNumber === selectedWeek.week_number ? "Membuat sesi..." : "Generate sesi"}
                        </WeekActionButton>
                      }
                    />
                  </Panel>
                )}
              </div>

              <div className="xl:sticky xl:top-24">
                {selectedWeek === null ? (
                  <Panel>
                    <EmptyState
                      title="Week detail belum tersedia."
                      body="Pilih minggu untuk melihat target dan catatan adaptasinya."
                    />
                  </Panel>
                ) : (
                  <Panel>
                    <div className="flex flex-col gap-5">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">Week detail</p>
                        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50">
                          Minggu {selectedWeek.week_number}
                        </h2>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className="rounded-full border border-zinc-800 px-3 py-1 text-xs uppercase tracking-[0.16em] text-zinc-400">
                            {localizePhase(selectedWeek.phase)}
                          </span>
                          <span className={`rounded-full px-3 py-1 text-xs ${getAdaptationToneClassName(selectedWeek.adaptation_action)}`}>
                            {localizeAdaptationAction(selectedWeek.adaptation_action)}
                          </span>
                        </div>
                      </div>

                      <div className="grid gap-2.5">
                        <WeekStat label="Target jarak" value={`${formatDistanceKm(selectedWeek.target_distance_km)} km`} />
                        <WeekStat
                          label="Aktual"
                          value={
                            selectedWeek.actual_distance_km != null
                              ? `${formatDistanceKm(selectedWeek.actual_distance_km)} km`
                              : "-"
                          }
                        />
                      </div>

                      {selectedWeek.focus ? (
                        <p className="text-sm leading-6 text-zinc-300">{selectedWeek.focus}</p>
                      ) : null}
                      {selectedWeek.notes ? (
                        <p className="text-sm leading-6 text-zinc-500">{selectedWeek.notes}</p>
                      ) : null}
                      {selectedWeek.adaptation_reason ? (
                        <div className="rounded-[1.5rem] border border-zinc-800 bg-zinc-950/50 px-4 py-3.5 text-sm leading-6 text-zinc-400">
                          {selectedWeek.adaptation_reason}
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-2.5">
                        <WeekActionButton
                          disabled={generatingWeekNumber === selectedWeek.week_number}
                          onClick={() => handleGenerateWeekSessions(selectedWeek.week_number, false)}
                        >
                          {selectedWeek.sessions.length === 0
                            ? generatingWeekNumber === selectedWeek.week_number
                              ? "Membuat sesi..."
                              : "Generate sesi minggu ini"
                            : "Regenerate dibawah"}
                        </WeekActionButton>
                        {canRegenerateSelectedWeek ? (
                          <WeekActionButton
                            variant="secondary"
                            disabled={generatingWeekNumber === selectedWeek.week_number}
                            onClick={() => handleGenerateWeekSessions(selectedWeek.week_number, true)}
                          >
                            {generatingWeekNumber === selectedWeek.week_number ? "Memproses..." : "Generate ulang sesi"}
                          </WeekActionButton>
                        ) : null}
                      </div>
                    </div>
                  </Panel>
                )}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[1.75rem] border border-zinc-800 bg-zinc-900/70 p-4 shadow-xl shadow-black/20 sm:p-5 ${className}`}>
      {children}
    </section>
  );
}

function MetricCard({
  hint,
  label,
  value,
}: {
  hint: string;
  label: string;
  value: string;
}) {
  return (
    <article className="rounded-[1.5rem] border border-zinc-800 bg-zinc-900/70 p-4 shadow-xl shadow-black/20">
      <div className="text-xs font-medium uppercase tracking-[0.22em] text-zinc-600">{label}</div>
      <div className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50 sm:text-[2rem]">{value}</div>
      <p className="mt-2 text-sm leading-5 text-zinc-500">{hint}</p>
    </article>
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
  action,
  body,
  title,
}: {
  action?: React.ReactNode;
  body: string;
  title: string;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-950/40 p-6">
      <strong className="block text-base font-medium text-zinc-100">{title}</strong>
      <p className="mt-2 text-sm leading-6 text-zinc-500">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

function WeekStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.5rem] border border-zinc-800 bg-zinc-950/50 px-4 py-3">
      <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">{label}</div>
      <div className="mt-2 text-sm font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function WeekActionButton({
  children,
  disabled,
  onClick,
  variant = "primary",
}: {
  children: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  variant?: "primary" | "secondary";
}) {
  const className =
    variant === "primary"
      ? "bg-zinc-100 text-zinc-950 hover:bg-white disabled:bg-zinc-700 disabled:text-zinc-400"
      : "border border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-white disabled:border-zinc-900 disabled:text-zinc-600";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-10 items-center justify-center rounded-full px-4 text-sm font-medium transition ${className}`}
    >
      {children}
    </button>
  );
}

function WeeklyReviewCard({
  canGenerate,
  generating,
  onGenerate,
  review,
  week,
}: {
  canGenerate: boolean;
  generating: boolean;
  onGenerate: (forceRegenerate: boolean) => void;
  review: WeeklyEvaluationResponse | null;
  week: TrainingWeekResponse;
}) {
  if (review === null) {
    return (
      <Panel>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-sky-300">Weekly review</p>
            <h3 className="mt-2 text-xl font-semibold tracking-tight text-zinc-50">
              Evaluasi minggu {week.week_number}
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              {canGenerate
                ? "Semua sesi utama minggu ini sudah punya status final."
                : "Selesaikan atau tandai semua sesi non-rest minggu ini terlebih dahulu."}
            </p>
          </div>
          <WeekActionButton
            disabled={!canGenerate || generating}
            onClick={() => onGenerate(false)}
          >
            {generating ? "Membuat review..." : "Generate review"}
          </WeekActionButton>
        </div>
      </Panel>
    );
  }

  const findings = review.key_findings ?? [];

  return (
    <Panel>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-sky-300">Weekly review</p>
            <h3 className="mt-2 text-xl font-semibold tracking-tight text-zinc-50">
              Evaluasi minggu {week.week_number}
            </h3>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className={`rounded-full px-3 py-1 text-xs ${getAdaptationToneClassName(review.adaptation_recommendation)}`}>
                {localizeAdaptationAction(review.adaptation_recommendation)}
              </span>
              <span className={`rounded-full px-3 py-1 text-xs ${getReviewRiskClassName(review.risk_level)}`}>
                Risiko {localizeRiskLevel(review.risk_level)}
              </span>
              {review.is_stale ? (
                <span className="rounded-full bg-amber-950/40 px-3 py-1 text-xs text-amber-200">
                  Perlu update
                </span>
              ) : null}
            </div>
          </div>
          <WeekActionButton
            variant="secondary"
            disabled={!canGenerate || generating}
            onClick={() => onGenerate(true)}
          >
            {generating ? "Memproses..." : review.is_stale ? "Generate ulang" : "Refresh review"}
          </WeekActionButton>
        </div>

        {review.is_stale ? (
          <div className="rounded-2xl border border-amber-900/70 bg-amber-950/25 px-4 py-3 text-sm leading-6 text-amber-100/90">
            Data sesi berubah setelah review terakhir dibuat.
          </div>
        ) : null}

        {review.summary ? (
          <p className="text-sm leading-6 text-zinc-300">{review.summary}</p>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <ReviewStat label="Completion" value={formatRatioAsPercent(review.completion_rate)} />
          <ReviewStat
            label="Volume"
            value={formatReviewDistance(review.actual_distance_km, review.planned_distance_km)}
          />
          <ReviewStat
            label="Key skip"
            value={`${review.skipped_key_session_count ?? 0}`}
          />
          <ReviewStat
            label="Pace"
            value={formatPaceSeconds(review.avg_pace)}
          />
        </div>

        {findings.length > 0 ? (
          <ul className="space-y-2 text-sm leading-6 text-zinc-300">
            {findings.map((finding) => (
              <li key={finding} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300" />
                <span>{finding}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          {review.next_week_focus ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/45 px-4 py-3">
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Fokus berikutnya</div>
              <p className="mt-2 text-sm leading-6 text-zinc-300">{review.next_week_focus}</p>
            </div>
          ) : null}
          {review.coach_note ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/45 px-4 py-3">
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Coach note</div>
              <p className="mt-2 text-sm leading-6 text-zinc-300">{review.coach_note}</p>
            </div>
          ) : null}
        </div>

        {review.generated_at ? (
          <p className="text-xs text-zinc-600">Dibuat {formatReviewGeneratedAt(review.generated_at)}</p>
        ) : null}
      </div>
    </Panel>
  );
}

function ReviewStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/55 px-3 py-2.5">
      <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">{label}</div>
      <div className="mt-1 text-[15px] font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function CompactStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1rem] border border-zinc-800 bg-zinc-950/55 px-3 py-2">
      <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">{label}</div>
      <div className="mt-1 text-[15px] font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function getSessionAccentBarClassName(sessionType?: string | null): string {
  switch ((sessionType || "").toLowerCase()) {
    case "easy_run":
    case "recovery_run":
      return "bg-emerald-400";
    case "tempo_run":
    case "progression_run":
      return "bg-amber-400";
    case "interval":
    case "hill_repeats":
    case "fartlek":
      return "bg-rose-400";
    case "long_run":
      return "bg-sky-400";
    default:
      return "bg-violet-400";
  }
}

function getSessionDetailLabel(sessionType?: string | null): string {
  switch ((sessionType || "").toLowerCase()) {
    case "easy_run":
    case "recovery_run":
      return "Buka easy run";
    case "tempo_run":
    case "progression_run":
      return "Buka tempo";
    case "interval":
    case "hill_repeats":
    case "fartlek":
      return "Buka intensitas";
    case "long_run":
      return "Buka long run";
    default:
      return "Lihat detail";
  }
}

function buildSessionTargetValue(session: TrainingWeekResponse["sessions"][number]) {
  if (session.target_pace_min && session.target_pace_max) {
    return `${session.target_pace_min}-${session.target_pace_max}`;
  }

  if (session.planned_distance_km != null) {
    return `${formatDistanceKm(session.planned_distance_km)} km`;
  }

  return "-";
}

async function fetchActiveTrainingPlan(userId: number): Promise<TrainingPlanResponse | null> {
  const response = await fetch(`${getApiBaseUrl()}/training-plans/active?user_id=${userId}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Gagal memuat plan aktif.");
  }

  return (await response.json()) as TrainingPlanResponse;
}

function getSessionCardSummary(session: TrainingWeekResponse["sessions"][number]) {
  const source = session.goal || session.guidance;
  if (!source) {
    return null;
  }

  const normalized = source.replace(/\s+/g, " ").trim();
  if (normalized.length <= 120) {
    return normalized;
  }

  return `${normalized.slice(0, 117).trimEnd()}...`;
}

function isWeeklyReviewReady(week: TrainingWeekResponse) {
  const nonRestSessions = week.sessions.filter((session) => session.session_type !== "rest");

  return (
    nonRestSessions.length > 0 &&
    nonRestSessions.every((session) => session.status.toLowerCase() !== "planned")
  );
}

function formatRatioAsPercent(value?: number | null) {
  if (value == null) {
    return "-";
  }

  return `${Math.round(value * 100)}%`;
}

function formatReviewDistance(actual?: number | null, planned?: number | null) {
  if (actual == null && planned == null) {
    return "-";
  }

  if (actual != null && planned != null) {
    return `${formatDistanceKm(actual)} / ${formatDistanceKm(planned)} km`;
  }

  if (actual != null) {
    return `${formatDistanceKm(actual)} km`;
  }

  return `${formatDistanceKm(planned ?? 0)} km target`;
}

function formatPaceSeconds(value?: number | null) {
  if (value == null) {
    return "-";
  }

  const totalSeconds = Math.round(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = `${totalSeconds % 60}`.padStart(2, "0");
  return `${minutes}:${seconds} /km`;
}

function localizeRiskLevel(value?: string | null) {
  const labels: Record<string, string> = {
    high: "tinggi",
    low: "rendah",
    medium: "sedang",
  };

  if (!value) {
    return "-";
  }

  return labels[value.toLowerCase()] || value;
}

function getReviewRiskClassName(value?: string | null) {
  switch ((value || "").toLowerCase()) {
    case "high":
      return "bg-red-950/40 text-red-200";
    case "medium":
      return "bg-amber-950/40 text-amber-200";
    default:
      return "bg-emerald-950/40 text-emerald-200";
  }
}

function formatReviewGeneratedAt(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatDateLong(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

function getTodayDate() {
  return new Date().toISOString().slice(0, 10);
}

function getDefaultGoalDate() {
  const date = new Date();
  date.setDate(date.getDate() + 84);
  return date.toISOString().slice(0, 10);
}
