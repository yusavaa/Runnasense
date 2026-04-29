"use client";

import { Suspense, type WheelEvent as ReactWheelEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import { fetchApi, getApiBaseUrl, getAppUrl } from "@/lib/api";
import { getAuthSession, type AuthSession } from "@/lib/auth";

type UserProfileResponse = {
  age?: number | null;
  best_5k_time?: number | null;
  height?: number | null;
  fitness_level?: string | null;
  id: number;
  max_heart_rate?: number | null;
  preferred_training_days?: string[] | null;
  resting_heart_rate?: number | null;
  running_days_per_week?: number | null;
  user_id: number;
  weekly_target_distance?: number | null;
  weight?: number | null;
};

type UserDetailResponse = {
  created_at?: string | null;
  first_name?: string | null;
  has_strava_connection: boolean;
  id: number;
  last_name?: string | null;
  profile?: UserProfileResponse | null;
  strava_athlete_id: number;
  username?: string | null;
};

type UserResponse = {
  created_at?: string | null;
  first_name?: string | null;
  has_strava_connection: boolean;
  id: number;
  last_name?: string | null;
  strava_athlete_id: number;
  username?: string | null;
};

type UserStatsResponse = {
  active_streak_weeks: number;
  total_distance_km: number;
  total_runs: number;
};

type ProfilePageState = {
  session: AuthSession;
  stats: UserStatsResponse;
  user: UserDetailResponse;
};

type ProfileFormState = {
  age: string;
  best5kTime: string;
  experience: string;
  fullName: string;
  height: string;
  maxHeartRate: string;
  preferredTrainingDays: string[];
  restingHeartRate: string;
  runningDaysPerWeek: string;
  weeklyTargetDistance: string;
  weight: string;
};

const EXPERIENCE_OPTIONS = [
  { label: "Pemula (< 1 tahun)", value: "beginner" },
  { label: "Menengah (2-5 tahun)", value: "intermediate" },
  { label: "Lanjutan (5+ tahun)", value: "advanced" },
] as const;

const DAY_OPTIONS = [
  { label: "Senin", value: "monday" },
  { label: "Selasa", value: "tuesday" },
  { label: "Rabu", value: "wednesday" },
  { label: "Kamis", value: "thursday" },
  { label: "Jumat", value: "friday" },
  { label: "Sabtu", value: "saturday" },
  { label: "Minggu", value: "sunday" },
] as const;

const EMPTY_STATS: UserStatsResponse = {
  active_streak_weeks: 0,
  total_distance_km: 0,
  total_runs: 0,
};

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950 text-zinc-100" />}>
      <ProfilePageContent />
    </Suspense>
  );
}

function ProfilePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isOnboarding = searchParams.get("onboarding") === "1";
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [state, setState] = useState<ProfilePageState | null>(null);
  const [form, setForm] = useState<ProfileFormState>({
    age: "",
    best5kTime: "",
    experience: "",
    fullName: "",
    height: "",
    maxHeartRate: "",
    preferredTrainingDays: [],
    restingHeartRate: "",
    runningDaysPerWeek: "",
    weeklyTargetDistance: "",
    weight: "",
  });

  useEffect(() => {
    const session = getAuthSession();
    if (session === null) {
      router.replace("/");
      return;
    }
    const activeSession = session;

    let active = true;

    async function loadProfile() {
      try {
        const [user, stats] = await Promise.all([
          fetchApi<UserDetailResponse>(`/users/${activeSession.userId}`),
          fetchApi<UserStatsResponse>(`/users/${activeSession.userId}/stats`),
        ]);

        if (!active) {
          return;
        }

        setState({
          session: activeSession,
          stats,
          user,
        });
        setForm(mapUserToForm(user));
        setLoading(false);
      } catch (error) {
        if (!active) {
          return;
        }

        setErrorMessage(error instanceof Error ? error.message : "Gagal memuat profil.");
        setLoading(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [router]);

  function updateForm<K extends keyof ProfileFormState>(field: K, value: ProfileFormState[K]) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function togglePreferredTrainingDay(day: string) {
    setForm((current) => {
      const exists = current.preferredTrainingDays.includes(day);
      const nextDays = exists
        ? current.preferredTrainingDays.filter((item) => item !== day)
        : [...current.preferredTrainingDays, day];

      return {
        ...current,
        preferredTrainingDays: DAY_OPTIONS.map((option) => option.value).filter((value) => nextDays.includes(value)),
      };
    });
  }

  async function handleSaveProfile() {
    if (state === null) {
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const [firstName, lastName] = splitFullName(form.fullName);

    try {
      const [updatedUser, updatedProfile] = await Promise.all([
        fetchApi<UserResponse>(`/users/${state.session.userId}`, {
          method: "PATCH",
          body: JSON.stringify({
            first_name: firstName,
            last_name: lastName,
          }),
        }),
        fetchApi<UserProfileResponse>(`/users/${state.session.userId}/profile`, {
          method: "PUT",
          body: JSON.stringify({
            age: parseOptionalInteger(form.age),
            best_5k_time: parseOptionalDurationToSeconds(form.best5kTime),
            fitness_level: form.experience || null,
            height: parseOptionalFloat(form.height),
            max_heart_rate: parseOptionalInteger(form.maxHeartRate),
            preferred_training_days: form.preferredTrainingDays.length > 0 ? form.preferredTrainingDays : null,
            resting_heart_rate: parseOptionalInteger(form.restingHeartRate),
            running_days_per_week: parseOptionalInteger(form.runningDaysPerWeek),
            weekly_target_distance: parseOptionalFloat(form.weeklyTargetDistance),
            weight: parseOptionalFloat(form.weight),
          }),
        }),
      ]);

      const nextUser: UserDetailResponse = {
        ...state.user,
        ...updatedUser,
        profile: updatedProfile,
      };

      setState({
        ...state,
        user: nextUser,
      });
      setForm(mapUserToForm(nextUser));
      setSuccessMessage("Profil berhasil diperbarui.");
      if (isOnboarding && hasCompletedOnboarding(mapUserToForm(nextUser))) {
        router.replace("/dashboard");
        return;
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal menyimpan profil.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnectStrava() {
    if (state === null) {
      return;
    }

    setDisconnecting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedUser = await fetchApi<UserResponse>(`/users/${state.session.userId}/strava-connection`, {
        method: "DELETE",
      });

      setState({
        ...state,
        user: {
          ...state.user,
          ...updatedUser,
        },
      });
      setSuccessMessage("Koneksi Strava berhasil diputuskan.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal memutuskan koneksi Strava.");
    } finally {
      setDisconnecting(false);
    }
  }

  const reconnectUrl = `${getApiBaseUrl()}/auth/login?next_url=${encodeURIComponent(`${getAppUrl()}/profile`)}`;
  const displayName = getDisplayName(form.fullName, state?.user.username);
  const memberSince = formatMemberSince(state?.user.created_at);
  const initials = getInitials(displayName);
  const profileCompletion = calculateProfileCompletion(form);
  const onboardingCompletion = calculateOnboardingCompletion(form);
  const stats = state?.stats ?? EMPTY_STATS;
  const isConnected = state?.user.has_strava_connection ?? false;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <AppHeader activeKey="profile" />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-6 py-10">
        <div className="max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Profile</p>
        </div>

        {errorMessage ? (
          <div className="rounded-2xl border border-red-950 bg-red-950/50 px-5 py-4 text-sm text-red-200">
            <strong className="block font-medium text-red-100">Terjadi masalah.</strong>
            <p className="mt-1 text-red-200/80">{errorMessage}</p>
          </div>
        ) : null}

        {successMessage ? (
          <div className="rounded-2xl border border-emerald-950 bg-emerald-950/40 px-5 py-4 text-sm text-emerald-200">
            <strong className="block font-medium text-emerald-100">Perubahan tersimpan.</strong>
            <p className="mt-1 text-emerald-200/80">{successMessage}</p>
          </div>
        ) : null}

        {isOnboarding ? (
          <section className="rounded-3xl border border-sky-900/60 bg-sky-950/30 px-5 py-5 shadow-2xl shadow-black/20">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-3xl">
                <span className="inline-flex rounded-full border border-sky-800/70 px-3 py-1 text-xs font-medium uppercase tracking-[0.22em] text-sky-200">
                  Onboarding Profil
                </span>
                <h2 className="mt-4 text-xl font-semibold tracking-tight text-zinc-50">
                  Sebelum mulai, jawab beberapa hal tentang profil lari Anda.
                </h2>
                <p className="mt-2 text-sm leading-7 text-zinc-300">
                  Data ini dipakai untuk personalisasi analisis aktivitas dan pembentukan training plan yang lebih relevan.
                </p>
              </div>

              <div className="min-w-52 rounded-2xl border border-sky-900/50 bg-zinc-950/50 px-4 py-3">
                <div className="flex items-center justify-between text-xs uppercase tracking-[0.18em] text-sky-200/80">
                  <span>Progress onboarding</span>
                  <span>{onboardingCompletion}%</span>
                </div>
                <div className="mt-3 h-2 rounded-full bg-zinc-800">
                  <div
                    className="h-2 rounded-full bg-sky-300 transition-all"
                    style={{ width: `${onboardingCompletion}%` }}
                  />
                </div>
              </div>
            </div>
          </section>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_320px]">
          <section className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-zinc-50">Informasi dasar</h2>
              </div>
              <div className="rounded-full border border-zinc-800 px-3 py-1 text-xs text-zinc-500">
                {profileCompletion}% lengkap
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 col-span-2">
                <span className="text-sm text-zinc-400">Nama</span>
                <input
                  className={inputClassName}
                  type="text"
                  placeholder="Nama lengkap"
                  value={form.fullName}
                  onChange={(event) => updateForm("fullName", event.target.value)}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Usia</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="32"
                  value={form.age}
                  onChange={(event) => updateForm("age", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Berat (kg)</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  placeholder="70"
                  value={form.weight}
                  onChange={(event) => updateForm("weight", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Tinggi (cm)</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  placeholder="170"
                  value={form.height}
                  onChange={(event) => updateForm("height", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Max heart rate</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="185"
                  value={form.maxHeartRate}
                  onChange={(event) => updateForm("maxHeartRate", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2 sm:col-span-2">
                <span className="text-sm text-zinc-400">Pengalaman lari</span>
                <select
                  className={inputClassName}
                  value={form.experience}
                  onChange={(event) => updateForm("experience", event.target.value)}
                  disabled={loading || saving}
                >
                  <option value="">Pilih pengalaman lari</option>
                  {EXPERIENCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Resting heart rate</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="55"
                  value={form.restingHeartRate}
                  onChange={(event) => updateForm("restingHeartRate", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Hari lari per minggu</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="7"
                  placeholder="4"
                  value={form.runningDaysPerWeek}
                  onChange={(event) => updateForm("runningDaysPerWeek", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Target jarak mingguan (km)</span>
                <input
                  className={inputClassName}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  placeholder="25"
                  value={form.weeklyTargetDistance}
                  onChange={(event) => updateForm("weeklyTargetDistance", event.target.value)}
                  onWheel={blurNumberInputOnWheel}
                  disabled={loading || saving}
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-sm text-zinc-400">Best 5K</span>
                <input
                  className={inputClassName}
                  type="text"
                  placeholder="28:30"
                  value={form.best5kTime}
                  onChange={(event) => updateForm("best5kTime", event.target.value)}
                  disabled={loading || saving}
                />
              </label>

              <div className="flex flex-col gap-3 sm:col-span-2">
                <span className="text-sm text-zinc-400">Preferred training days</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                  {DAY_OPTIONS.map((option) => {
                    const isSelected = form.preferredTrainingDays.includes(option.value);

                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`min-h-11 rounded-2xl border px-3 text-sm transition ${
                          isSelected
                            ? "border-zinc-100 bg-zinc-100 text-zinc-950"
                            : "border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
                        }`}
                        onClick={() => togglePreferredTrainingDay(option.value)}
                        disabled={loading || saving}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs leading-6 text-zinc-500">
                  Pilih hari yang realistis untuk Anda berlatih. Sistem akan memakai ini saat menyusun sesi mingguan.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3 border-t border-zinc-800 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-zinc-500">
                {isOnboarding
                  ? "Lengkapi data penting ini lalu simpan untuk mulai memakai dashboard dan training plan."
                  : "Update terakhir tersimpan ke backend Anda."}
              </p>
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-zinc-100 px-5 text-sm font-medium text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
                onClick={handleSaveProfile}
                disabled={loading || saving || disconnecting}
              >
                {saving ? "Menyimpan..." : isOnboarding ? "Simpan dan lanjutkan" : "Simpan perubahan"}
              </button>
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-800 text-lg font-semibold text-zinc-200">
                {loading ? ".." : initials}
              </div>
              <h2 className="mt-5 text-2xl font-semibold tracking-tight text-zinc-50">
                {loading ? "Memuat..." : displayName}
              </h2>
              <p className="mt-2 text-sm text-zinc-500">{memberSince}</p>

              <div className="mt-6">
                <div className="flex items-center justify-between text-xs uppercase tracking-[0.18em] text-zinc-600">
                  <span>Profil</span>
                  <span>{profileCompletion}%</span>
                </div>
                <div className="mt-3 h-2 rounded-full bg-zinc-800">
                  <div
                    className="h-2 rounded-full bg-zinc-100 transition-all"
                    style={{ width: `${profileCompletion}%` }}
                  />
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20">
              <h2 className="text-lg font-semibold text-zinc-50">Ringkasan statistik</h2>
              <div className="mt-5 space-y-4">
                <StatRow label="Total lari" value={loading ? "..." : formatInteger(stats.total_runs)} />
                <StatRow
                  label="Total jarak"
                  value={loading ? "..." : `${formatDistance(stats.total_distance_km)} km`}
                />
                <StatRow
                  label="Streak aktif"
                  value={loading ? "..." : `${formatInteger(stats.active_streak_weeks)} minggu`}
                />
              </div>
            </section>

            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20">
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-3">
                  <h2 className="text-lg font-semibold text-zinc-50">Akun terhubung</h2>
                </div>

                <div className="inline-flex items-center gap-2 self-start rounded-full border border-zinc-800 px-3 py-2 text-sm text-zinc-400">
                  <span className={`h-2.5 w-2.5 rounded-full ${isConnected ? "bg-emerald-400" : "bg-zinc-600"}`} />
                  {isConnected ? "Terhubung" : "Belum terhubung"}
                </div>

                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 px-5 py-4">
                  <strong className="text-base font-medium text-zinc-100">Strava</strong>
                  <p className="mt-1 text-sm text-zinc-500">
                    {isConnected
                      ? "Koneksi aktif. Anda bisa memutuskan akses kapan saja."
                      : "Hubungkan kembali jika ingin impor aktivitas baru."}
                  </p>

                  <div className="mt-4">
                    {isConnected ? (
                      <button
                        type="button"
                        className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-zinc-700 px-5 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:border-zinc-800 disabled:text-zinc-600"
                        onClick={handleDisconnectStrava}
                        disabled={disconnecting || saving || loading}
                      >
                        {disconnecting ? "Memutuskan..." : "Putuskan"}
                      </button>
                    ) : (
                      <a
                        href={reconnectUrl}
                        className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-zinc-100 px-5 text-sm font-medium text-zinc-950 transition hover:bg-white"
                      >
                        Hubungkan Strava
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

function mapUserToForm(user: UserDetailResponse): ProfileFormState {
  return {
    age: stringifyNumber(user.profile?.age),
    best5kTime: formatDurationToClock(user.profile?.best_5k_time),
    experience: normalizeOptionValue(user.profile?.fitness_level, EXPERIENCE_OPTIONS.map((option) => option.value)),
    fullName: buildFullName(user.first_name, user.last_name),
    height: stringifyNumber(user.profile?.height),
    maxHeartRate: stringifyNumber(user.profile?.max_heart_rate),
    preferredTrainingDays: normalizePreferredTrainingDays(user.profile?.preferred_training_days),
    restingHeartRate: stringifyNumber(user.profile?.resting_heart_rate),
    runningDaysPerWeek: stringifyNumber(user.profile?.running_days_per_week),
    weeklyTargetDistance: stringifyNumber(user.profile?.weekly_target_distance),
    weight: stringifyNumber(user.profile?.weight),
  };
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-zinc-800 pb-4 last:border-b-0 last:pb-0">
      <span className="text-sm text-zinc-500">{label}</span>
      <strong className="text-xl font-semibold tracking-tight text-zinc-50">{value}</strong>
    </div>
  );
}

function buildFullName(firstName?: string | null, lastName?: string | null): string {
  return [firstName, lastName].filter(Boolean).join(" ").trim();
}

function getDisplayName(fullName: string, username?: string | null): string {
  const trimmedName = fullName.trim();
  if (trimmedName) {
    return trimmedName;
  }

  if (username && username.trim()) {
    return username.trim();
  }

  return "Pelari";
}

function getInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "R";
  }

  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function splitFullName(fullName: string): [string | null, string | null] {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return [null, null];
  }

  const parts = trimmed.split(/\s+/);
  const firstName = parts.shift() || null;
  const lastName = parts.length > 0 ? parts.join(" ") : null;

  return [firstName, lastName];
}

function parseOptionalInteger(value: string): number | null {
  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseOptionalFloat(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) {
    return null;
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseOptionalDurationToSeconds(value: string): number | null {
  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  const match = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return null;
  }

  const minutes = Number.parseInt(match[1], 10);
  const seconds = Number.parseInt(match[2], 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds < 0 || seconds > 59) {
    return null;
  }

  return (minutes * 60) + seconds;
}

function stringifyNumber(value?: number | null): string {
  if (value === null || value === undefined) {
    return "";
  }

  return `${value}`;
}

function formatDurationToClock(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }

  const totalSeconds = Math.max(0, Math.round(value));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${`${seconds}`.padStart(2, "0")}`;
}

function normalizeOptionValue(value: string | null | undefined, allowedValues: readonly string[]): string {
  if (!value) {
    return "";
  }

  return allowedValues.includes(value) ? value : "";
}

function blurNumberInputOnWheel(event: ReactWheelEvent<HTMLInputElement>) {
  event.currentTarget.blur();
}

function normalizePreferredTrainingDays(value: string[] | null | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const allowedValues = new Set<string>(DAY_OPTIONS.map((option) => option.value));
  const normalized = value.filter((item): item is string => typeof item === "string" && allowedValues.has(item));

  return DAY_OPTIONS.map((option) => option.value).filter((day) => normalized.includes(day));
}

function calculateProfileCompletion(form: ProfileFormState): number {
  const fields = [
    form.fullName.trim(),
    form.age.trim(),
    form.weight.trim(),
    form.height.trim(),
    form.maxHeartRate.trim(),
    form.experience,
    form.runningDaysPerWeek.trim(),
    form.weeklyTargetDistance.trim(),
    form.preferredTrainingDays.length > 0 ? "selected" : "",
  ];
  const completedFields = fields.filter(Boolean).length;

  return Math.round((completedFields / fields.length) * 100);
}

function calculateOnboardingCompletion(form: ProfileFormState): number {
  const requiredFields = [
    form.fullName.trim(),
    form.age.trim(),
    form.weight.trim(),
    form.height.trim(),
    form.maxHeartRate.trim(),
    form.experience,
    form.runningDaysPerWeek.trim(),
    form.preferredTrainingDays.length > 0 ? "selected" : "",
  ];
  const completedFields = requiredFields.filter(Boolean).length;
  return Math.round((completedFields / requiredFields.length) * 100);
}

function hasCompletedOnboarding(form: ProfileFormState): boolean {
  return calculateOnboardingCompletion(form) === 100;
}

function formatMemberSince(value?: string | null): string {
  if (!value) {
    return "Member Runasense";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Member Runasense";
  }

  return `Bergabung sejak ${new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(date)}`;
}

function formatDistance(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }

  if (Number.isInteger(value)) {
    return `${value}`;
  }

  return value.toFixed(1);
}

function formatInteger(value: number): string {
  return new Intl.NumberFormat("id-ID").format(value);
}

const inputClassName = [
  "min-h-12 w-full rounded-2xl border border-zinc-800 bg-zinc-950/80 px-4 text-sm text-zinc-100 [appearance:textfield]",
  "outline-none transition placeholder:text-zinc-600 focus:border-zinc-600 focus:bg-zinc-950",
  "[&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
  "disabled:cursor-not-allowed disabled:text-zinc-500",
].join(" ");
