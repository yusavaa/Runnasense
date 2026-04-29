export function formatDistanceKm(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
  }).format(value);
}

export function formatDateShort(value: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function formatPace(distanceMeters: number, movingTimeSeconds: number): string {
  if (distanceMeters <= 0 || movingTimeSeconds <= 0) {
    return "-";
  }

  const paceSecondsPerKm = movingTimeSeconds / (distanceMeters / 1000);
  const minutes = Math.floor(paceSecondsPerKm / 60);
  const seconds = Math.round(paceSecondsPerKm % 60)
    .toString()
    .padStart(2, "0");

  return `${minutes}:${seconds} /km`;
}

export function formatHeartRate(value?: number | null): string {
  if (value == null) {
    return "HR -";
  }
  return `${Math.round(value)} bpm`;
}

export function formatDayName(day: string): string {
  const map: Record<string, string> = {
    monday: "Senin",
    tuesday: "Selasa",
    wednesday: "Rabu",
    thursday: "Kamis",
    friday: "Jumat",
    saturday: "Sabtu",
    sunday: "Minggu",
  };
  return map[day] || day;
}

export function localizeActivityType(value?: string | null): string {
  const map: Record<string, string> = {
    easy_run: "Lari Mudah",
    recovery_run: "Lari Pemulihan",
    interval: "Interval",
    long_run: "Lari Jarak Jauh",
    tempo_run: "Lari Tempo",
    progression_run: "Lari Progresif",
    hill_repeats: "Ulangan Tanjakan",
    fartlek: "Fartlek",
    rest: "Istirahat",
    run: "Lari",
    walk: "Jalan",
    ride: "Sepeda",
  };

  if (!value) {
    return "Aktivitas";
  }

  return map[value.toLowerCase()] || value.replace(/_/g, " ");
}

export function resolveActivityBadge(name?: string | null, type?: string | null): string {
  return localizeActivityType(type);
}

export function formatElevation(value?: number | null): string {
  if (value == null) {
    return "-";
  }
  return `${Math.round(value)} m`;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) {
    return "-";
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}:${remainingSeconds.toString().padStart(2, "0")}`;
}
