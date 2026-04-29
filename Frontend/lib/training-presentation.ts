import {
  formatDayName,
  formatDistanceKm,
  localizeActivityType,
} from "@/lib/activity-presentation";

export type TrainingSessionBlockResponse = {
  block_type: string;
  hr_max?: number | null;
  hr_min?: number | null;
  id: number;
  notes?: string | null;
  order_index: number;
  pace_max?: string | null;
  pace_min?: string | null;
  repeat_count?: number | null;
  rpe_max?: number | null;
  rpe_min?: number | null;
  target_type?: string | null;
  target_value?: number | null;
};

export type LinkedActivityResponse = {
  average_heartrate?: number | null;
  distance: number;
  id: number;
  moving_time: number;
  name?: string | null;
  start_date: string;
  strava_activity_id?: string | null;
  type?: string | null;
};

export type TrainingSessionResponse = {
  actual_avg_hr?: number | null;
  actual_avg_pace?: string | null;
  actual_completed?: boolean | null;
  actual_distance_km?: number | null;
  actual_duration_min?: number | null;
  actual_notes?: string | null;
  actual_rpe?: number | null;
  blocks: TrainingSessionBlockResponse[];
  day: string;
  goal?: string | null;
  guidance?: string | null;
  id: number;
  linked_activity?: LinkedActivityResponse | null;
  linked_activity_id?: number | null;
  planned_distance_km?: number | null;
  planned_duration_min?: number | null;
  priority: string;
  session_type: string;
  status: string;
  success_hint?: string | null;
  target_hr_max?: number | null;
  target_hr_min?: number | null;
  target_pace_max?: string | null;
  target_pace_min?: string | null;
  target_rpe_max?: number | null;
  target_rpe_min?: number | null;
};

export type WeeklyEvaluationResponse = {
  actual_distance_km?: number | null;
  actual_load?: number | null;
  adaptation_recommendation?: string | null;
  avg_compliance_score?: number | null;
  avg_pace?: number | null;
  coach_note?: string | null;
  completed_session_count?: number | null;
  completion_rate?: number | null;
  distance_completion_ratio?: number | null;
  fatigue_score?: number | null;
  generated_at?: string | null;
  id: number;
  is_stale: boolean;
  key_findings?: string[] | null;
  llm_output?: Record<string, unknown> | null;
  load_completion_ratio?: number | null;
  metrics_snapshot?: Record<string, unknown> | null;
  model?: string | null;
  next_week_focus?: string | null;
  partial_session_count?: number | null;
  planned_distance_km?: number | null;
  planned_load?: number | null;
  planned_session_count?: number | null;
  risk_level?: string | null;
  skipped_key_session_count?: number | null;
  skipped_session_count?: number | null;
  summary?: string | null;
  total_distance_km?: number | null;
  trend?: string | null;
  user_id?: number | null;
  week_id?: number | null;
};

export type TrainingWeekResponse = {
  actual_distance_km?: number | null;
  adaptation_action?: string | null;
  adaptation_reason?: string | null;
  evaluation?: WeeklyEvaluationResponse | null;
  focus?: string | null;
  id: number;
  notes?: string | null;
  phase: string;
  sessions: TrainingSessionResponse[];
  target_distance_km: number;
  week_number: number;
};

export type TrainingPlanResponse = {
  duration_weeks: number;
  goal: string;
  goal_date: string;
  id: number;
  status: string;
  user_id: number;
  weeks: TrainingWeekResponse[];
};

export type TrainingSessionWeekActivitiesResponse = {
  activities: LinkedActivityResponse[];
  session_id: number;
  week_end_date: string;
  week_number: number;
  week_start_date: string;
};

export const trainingStatusOptions = [
  { key: "planned", label: "Planned" },
  { key: "completed", label: "Selesai" },
  { key: "partial", label: "Partial" },
  { key: "skipped", label: "Skip" },
] as const;

export function isSessionDone(session: TrainingSessionResponse) {
  return session.status === "completed" || session.status === "partial";
}

export function recalculateWeekActualDistance(sessions: TrainingSessionResponse[]) {
  const total = sessions
    .filter(isSessionDone)
    .reduce((sum, session) => sum + (session.actual_distance_km ?? 0), 0);

  return total > 0 ? Math.round(total * 10) / 10 : null;
}

export function hasActualData(session: TrainingSessionResponse) {
  return Boolean(
    session.actual_distance_km != null ||
      session.actual_duration_min != null ||
      session.actual_avg_pace ||
      session.actual_avg_hr != null ||
      session.actual_rpe != null,
  );
}

export function formatOptionalDistance(value?: number | null) {
  if (value == null) {
    return "-";
  }

  return `${formatDistanceKm(value)} km`;
}

export function formatOptionalMinutes(value?: number | null) {
  if (value == null) {
    return "-";
  }

  return `${Math.round(value)} menit`;
}

export function formatPaceRange(min?: string | null, max?: string | null) {
  if (!min && !max) {
    return "-";
  }

  if (min && max) {
    return `${min}-${max} /km`;
  }

  return `${min || max} /km`;
}

export function formatHrRpe(
  hrMin?: number | null,
  hrMax?: number | null,
  rpeMin?: number | null,
  rpeMax?: number | null,
) {
  const hr =
    hrMin != null || hrMax != null
      ? `${hrMin ?? "-"}-${hrMax ?? "-"} bpm`
      : null;
  const rpe =
    rpeMin != null || rpeMax != null
      ? `RPE ${rpeMin ?? "-"}-${rpeMax ?? "-"}`
      : null;

  return [hr, rpe].filter(Boolean).join(" / ") || "-";
}

export function formatActualHrRpe(hr?: number | null, rpe?: number | null) {
  const hrText = hr != null ? `${Math.round(hr)} bpm` : null;
  const rpeText = rpe != null ? `RPE ${rpe}` : null;

  return [hrText, rpeText].filter(Boolean).join(" / ") || "-";
}

export function formatBlockTarget(block: TrainingSessionBlockResponse) {
  const repeat = block.repeat_count ? `${block.repeat_count}x` : null;
  const targetValue =
    block.target_value != null
      ? formatBlockTargetValue(block.target_type, block.target_value)
      : null;
  const pace = formatPaceRange(block.pace_min, block.pace_max);
  const hr =
    block.hr_min != null || block.hr_max != null
      ? `${block.hr_min ?? "-"}-${block.hr_max ?? "-"} bpm`
      : null;
  const rpe =
    block.rpe_min != null || block.rpe_max != null
      ? `RPE ${block.rpe_min ?? "-"}-${block.rpe_max ?? "-"}`
      : null;

  return [repeat, targetValue, pace !== "-" ? pace : null, hr, rpe]
    .filter(Boolean)
    .join(" / ") || "-";
}

export function formatBlockTargetValue(
  targetType?: string | null,
  value?: number | null,
) {
  if (value == null) {
    return null;
  }

  switch (targetType) {
    case "distance_m":
      return `${Math.round(value)} m`;
    case "distance_km":
      return `${formatDistanceKm(value)} km`;
    case "duration_sec":
      return `${Math.round(value)} detik`;
    case "duration_min":
      return `${Math.round(value)} menit`;
    default:
      return `${value}`;
  }
}

export function localizePhase(value: string) {
  const labels: Record<string, string> = {
    base: "Base",
    build: "Build",
    peak: "Peak",
    taper: "Taper",
  };

  return labels[value.toLowerCase()] || value;
}

export function localizeAdaptationAction(value?: string | null) {
  const labels: Record<string, string> = {
    extend_base: "Extend base",
    hold_load: "Hold load",
    progress_as_planned: "On track",
    reduce_load: "Reduce load",
    start_as_planned: "Start planned",
  };

  if (!value) {
    return "Planned";
  }

  return labels[value.toLowerCase()] || value.replace(/_/g, " ");
}

export function localizeSessionStatus(value: string) {
  const labels: Record<string, string> = {
    completed: "Selesai",
    partial: "Partial",
    planned: "Planned",
    skipped: "Skip",
  };

  return labels[value.toLowerCase()] || value;
}

export function localizeBlockType(value: string) {
  const labels: Record<string, string> = {
    cooldown: "Cooldown",
    progression: "Progression",
    recovery: "Recovery",
    steady: "Steady",
    warmup: "Warmup",
    work: "Work",
  };

  return labels[value.toLowerCase()] || value;
}

export function getAdaptationToneClassName(value?: string | null) {
  switch ((value || "").toLowerCase()) {
    case "reduce_load":
      return "bg-amber-950/40 text-amber-200";
    case "hold_load":
      return "bg-sky-950/40 text-sky-200";
    case "extend_base":
      return "bg-violet-950/40 text-violet-200";
    default:
      return "bg-emerald-950/40 text-emerald-200";
  }
}

export function getSessionStatusClassName(value: string) {
  switch (value.toLowerCase()) {
    case "completed":
      return "bg-emerald-950/40 text-emerald-200";
    case "partial":
      return "bg-amber-950/40 text-amber-200";
    case "skipped":
      return "bg-red-950/40 text-red-200";
    default:
      return "bg-zinc-800 text-zinc-300";
  }
}

export function getSessionTypeClassName(value?: string | null) {
  switch ((value || "").toLowerCase()) {
    case "easy_run":
    case "recovery_run":
      return "border border-emerald-800/70 bg-emerald-950/30 text-emerald-200";
    case "tempo_run":
    case "progression_run":
      return "border border-amber-800/70 bg-amber-950/30 text-amber-200";
    case "interval":
    case "hill_repeats":
    case "fartlek":
      return "border border-rose-800/70 bg-rose-950/30 text-rose-200";
    case "long_run":
      return "border border-sky-800/70 bg-sky-950/30 text-sky-200";
    case "rest":
      return "border border-zinc-700 bg-zinc-900 text-zinc-300";
    default:
      return "border border-violet-800/70 bg-violet-950/30 text-violet-200";
  }
}

export function buildSessionHeadline(session: TrainingSessionResponse) {
  const type = localizeActivityType(session.session_type);
  const distance =
    session.planned_distance_km != null
      ? `${formatDistanceKm(session.planned_distance_km)} km`
      : null;

  if (distance) {
    return `${distance} ${type}`;
  }

  return type;
}

export function buildSessionMeta(session: TrainingSessionResponse) {
  return [
    { label: "Hari", value: formatDayName(session.day) },
    { label: "Durasi", value: formatOptionalMinutes(session.planned_duration_min) },
    { label: "Status", value: localizeSessionStatus(session.status) },
  ];
}

export function findTrainingSession(
  plan: TrainingPlanResponse,
  sessionId: number,
) {
  for (const week of plan.weeks) {
    const session = week.sessions.find((item) => item.id === sessionId);
    if (session) {
      return { session, week };
    }
  }

  return null;
}

export function getActiveTrainingWeek(plan: TrainingPlanResponse | null) {
  if (plan === null || !Array.isArray(plan.weeks) || plan.weeks.length === 0) {
    return null;
  }

  const orderedWeeks = [...plan.weeks].sort(
    (left, right) => left.week_number - right.week_number,
  );
  const generatedWeeks = orderedWeeks.filter((week) => week.sessions.length > 0);

  if (generatedWeeks.length === 0) {
    return orderedWeeks[0] ?? null;
  }

  const pendingWeeks = generatedWeeks.filter((week) =>
    week.sessions.some(
      (session) =>
        session.session_type !== "rest" && session.status.toLowerCase() === "planned",
    ),
  );

  if (pendingWeeks.length > 0) {
    return pendingWeeks[pendingWeeks.length - 1] ?? null;
  }

  return generatedWeeks[generatedWeeks.length - 1] ?? null;
}
