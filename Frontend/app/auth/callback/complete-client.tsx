"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { fetchApi } from "@/lib/api";
import { saveAuthSession } from "@/lib/auth";

type UserDetailResponse = {
  first_name?: string | null;
  last_name?: string | null;
  profile?: {
    age?: number | null;
    fitness_level?: string | null;
    height?: number | null;
    max_heart_rate?: number | null;
    preferred_training_days?: string[] | null;
    running_days_per_week?: number | null;
    weight?: number | null;
  } | null;
};

type CompleteClientProps = {
  athleteId: number | null;
  isValid: boolean;
  userId: number | null;
};

export function CompleteClient({
  athleteId,
  isValid,
  userId,
}: CompleteClientProps) {
  const router = useRouter();

  useEffect(() => {
    if (!isValid || athleteId === null || userId === null) {
      return;
    }

    const resolvedAthleteId = athleteId;
    const resolvedUserId = userId;

    async function completeLogin() {
      saveAuthSession({
        athleteId: resolvedAthleteId,
        loggedInAt: new Date().toISOString(),
        userId: resolvedUserId,
      });

      try {
        const user = await fetchApi<UserDetailResponse>(`/users/${resolvedUserId}`);
        router.replace(needsProfileOnboarding(user) ? "/profile?onboarding=1" : "/dashboard");
      } catch {
        router.replace("/dashboard");
      }
    }

    void completeLogin();
  }, [athleteId, isValid, router, userId]);

  if (!isValid) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 py-12">
        <div className="w-full max-w-xl rounded-[2rem] border border-red-950 bg-zinc-900/80 p-8 shadow-2xl shadow-black/30">
          <span className="inline-flex rounded-full border border-red-950 bg-red-950/40 px-3 py-1 text-xs uppercase tracking-[0.22em] text-red-200">
            Login gagal
          </span>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-zinc-50">
            Login belum bisa diselesaikan.
          </h1>
          <p className="mt-4 text-sm leading-7 text-zinc-400">
            Backend tidak mengirim data callback yang valid ke frontend. Periksa konfigurasi
            `STRAVA_REDIRECT_URI`, `FRONTEND_APP_URL`, dan flow OAuth di backend.
          </p>
          <Link
            href="/"
            className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-zinc-100 px-5 text-sm font-medium text-zinc-950 transition hover:bg-white"
          >
            Kembali ke login
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-xl rounded-[2rem] border border-zinc-800 bg-zinc-900/80 p-8 shadow-2xl shadow-black/30">
        <span className="inline-flex rounded-full border border-zinc-800 px-3 py-1 text-xs uppercase tracking-[0.22em] text-zinc-500">
          Memproses login
        </span>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-zinc-50">
          Menyelesaikan koneksi Strava...
        </h1>
        <p className="mt-4 text-sm leading-7 text-zinc-400">
          Session lokal sedang disiapkan. Anda akan diarahkan ke dashboard dalam beberapa saat.
        </p>
        <div className="mt-8 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-zinc-100" />
        </div>
      </div>
    </main>
  );
}

function needsProfileOnboarding(user: UserDetailResponse): boolean {
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  const profile = user.profile;

  return !fullName
    || profile == null
    || profile.age == null
    || profile.weight == null
    || profile.height == null
    || profile.max_heart_rate == null
    || !profile.fitness_level
    || profile.running_days_per_week == null
    || !Array.isArray(profile.preferred_training_days)
    || profile.preferred_training_days.length === 0;
}
