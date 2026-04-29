import Link from "next/link";

type AppHeaderProps = {
  activeKey: "dashboard" | "activities" | "training" | "profile";
};

const navItems = [
  { key: "dashboard", label: "Dasbor", href: "/dashboard" },
  { key: "activities", label: "Aktivitas", href: "/activities" },
  { key: "training", label: "Rencana Latihan", href: "/training" },
  { key: "profile", label: "Profil", href: "/profile" },
] as const;

export function AppHeader({ activeKey }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-sky-950/60 bg-[linear-gradient(180deg,rgba(7,10,18,0.96),rgba(9,9,11,0.92))] backdrop-blur">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/dashboard" className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sky-900/60 bg-[linear-gradient(180deg,rgba(14,116,144,0.3),rgba(12,18,30,0.95))] shadow-[0_0_0_1px_rgba(56,189,248,0.06),0_12px_30px_rgba(2,132,199,0.18)]">
            <span className="text-lg font-semibold tracking-tight text-sky-100">R</span>
          </div>
          <div className="flex flex-col">
            <span className="text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">Runasense</span>
            <span className="text-xs uppercase tracking-[0.2em] text-sky-300/75">Running Intelligence</span>
          </div>
        </Link>

        <nav
          className="flex flex-wrap gap-2 rounded-[1.4rem] border border-zinc-800/80 bg-zinc-950/65 p-1.5 text-base shadow-[inset_0_1px_0_rgba(255,255,255,0.02)]"
          aria-label="Navigasi aplikasi"
        >
          {navItems.map((item) => {
            const baseClassName =
              "rounded-[1rem] px-4.5 py-2.5 transition text-sm font-medium sm:text-base";
            const activeClassName =
              item.key === activeKey
                ? "border border-sky-800/70 bg-[linear-gradient(180deg,rgba(56,189,248,0.24),rgba(14,116,144,0.14))] text-sky-100 shadow-[0_10px_24px_rgba(2,132,199,0.16)]"
                : "border border-transparent text-zinc-400 hover:border-zinc-800 hover:bg-zinc-900/80 hover:text-zinc-100";

            return (
              <Link key={item.key} href={item.href} className={`${baseClassName} ${activeClassName}`}>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
