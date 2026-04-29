"use client";

import Image from "next/image";

import { getApiBaseUrl, getAppUrl } from "@/lib/api";
import stravaLogo from "@/asset/strava_logo.png";

export default function LoginPage() {
  const callbackUrl = encodeURIComponent(`${getAppUrl()}/auth/callback`);
  const loginUrl = `${getApiBaseUrl()}/auth/login?next_url=${callbackUrl}`;

  return (
    <main className="relative flex h-screen items-center justify-center overflow-hidden px-5 py-6">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.10),transparent_22%),linear-gradient(180deg,#020617_0%,#050816_44%,#030712_100%)]" />
      <div className="absolute inset-0 opacity-[0.28] [background-image:linear-gradient(rgba(148,163,184,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.06)_1px,transparent_1px)] [background-size:34px_34px]" />
      <div className="absolute left-1/2 top-16 h-56 w-56 -translate-x-1/2 rounded-full bg-sky-400/8 blur-3xl" />
      <div className="absolute bottom-[-5rem] right-[-4rem] h-64 w-64 rounded-full bg-blue-400/[0.06] blur-3xl" />

      <section className="relative mx-auto flex w-full max-w-md flex-col items-center">
        <BrandMark />

        <div className="mt-6 w-full rounded-[1.75rem] border border-slate-800 bg-slate-950/80 p-6 shadow-[0_24px_60px_rgba(2,6,23,0.48)] backdrop-blur sm:p-7">
          <span className="inline-flex rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.22em] text-sky-100/70">
            Sync Your Running Data
          </span>

          <h2 className="mt-4 text-[1.9rem] font-semibold tracking-tight text-zinc-50">
            Hubungkan akun Strava Anda
          </h2>
          <p className="mt-3 max-w-sm text-sm leading-6 text-zinc-400 sm:text-[15px]">
            Tarik histori lari, baca training load, dan bangun rencana mingguan adaptif
            dengan fondasi data latihan yang benar-benar Anda jalani.
          </p>

          <a
            href={loginUrl}
            className="mt-6 inline-flex min-h-13 w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-500 px-5 text-sm font-semibold text-white shadow-[0_14px_36px_rgba(37,99,235,0.28)] transition hover:scale-[1.01] hover:shadow-[0_16px_40px_rgba(37,99,235,0.34)]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-black/70 ring-1 ring-white/10">
              <Image src={stravaLogo} alt="Strava" className="h-5 w-5 object-contain" />
            </span>
            Continue with Strava
          </a>

          <div className="mt-6 h-px w-full bg-slate-800" />

          <div className="mt-5 flex items-start gap-3 rounded-[1.35rem] border border-slate-800/90 bg-slate-950/72 p-4">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500/[0.10] text-sky-200">
              <CheckGlyph />
            </span>
            <p className="text-sm leading-6 text-zinc-400">
              Aktivitas dari Strava akan dipakai untuk analisis beban latihan, evaluasi
              progres mingguan, dan pembuatan plan yang menyesuaikan performa Anda.
            </p>
          </div>
        </div>

        <p className="mt-5 max-w-sm text-center text-sm leading-6 text-zinc-500">
          Dengan melanjutkan, Anda menyetujui proses koneksi akun Strava untuk sinkronisasi
          data latihan.
        </p>
      </section>
    </main>
  );
}

function BrandMark() {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative flex h-[4.35rem] w-[4.35rem] items-center justify-center rounded-[1.45rem] border border-sky-400/15 bg-gradient-to-br from-blue-500 via-sky-500 to-sky-400 shadow-[0_16px_36px_rgba(37,99,235,0.24)]">
        <div className="absolute inset-[1px] rounded-[1.35rem] bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.20),transparent_36%),linear-gradient(180deg,rgba(255,255,255,0.10),rgba(255,255,255,0.02))]" />
        <span className="relative text-3xl font-semibold tracking-tight text-white">R</span>
      </div>
      <h1 className="mt-5 text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
        Runasense
      </h1>
      <p className="mt-2 text-sm text-slate-300 sm:text-base">Running Intelligence Platform</p>
    </div>
  );
}

function CheckGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-current">
      <path d="M8.2 13.6 4.9 10.3l1.05-1.05 2.25 2.25 5.85-5.85 1.05 1.05-6.9 6.9Z" />
    </svg>
  );
}
