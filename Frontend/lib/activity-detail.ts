export type ActivityDetailLike = {
  average_cadence?: number | null;
  average_heartrate?: number | null;
  average_speed?: number | null;
  distance: number;
  elapsed_time?: number | null;
  map_polyline?: string | null;
  max_heartrate?: number | null;
  moving_time: number;
  name?: string | null;
  splits?: ActivitySplitLike[];
  start_date: string;
  stream?: {
    stream_data?: unknown;
  } | null;
  total_elevation_gain?: number | null;
  type?: string | null;
};

export type ActivitySplitLike = {
  activity_id: number;
  average_heartrate?: number | null;
  average_speed?: number | null;
  distance?: number | null;
  elapsed_time?: number | null;
  elevation_difference?: number | null;
  id: number;
  moving_time?: number | null;
  split_index?: number | null;
};

export type HeartRateZoneChartLike = {
  method: string;
  reference: string;
  total_tracked_seconds: number;
  zones: Array<{
    lower_bpm?: number | null;
    lower_percent: number;
    range_label: string;
    time_minutes: number;
    time_percentage: number;
    time_seconds: number;
    upper_bpm?: number | null;
    upper_percent: number;
    zone: string;
    zone_key: string;
  }>;
};

export type ActivityAnalysisContextLike = {
  context: {
    detectors: Array<{
      occurrence_count: number;
      occurrences: Array<{
        duration_minutes: number;
        end_minute: number;
        evidence: Record<string, string>;
        explanation: string;
        start_minute: number;
        window_count: number;
      }>;
      type: string;
    }>;
    heart_rate_zones: {
      method: string;
      reference: string;
      zones: Array<{
        range: string;
        time_percentage: string;
        zone: string;
      }>;
    };
    run_profile: {
      comparison_basis: string;
      reason: string;
      run_structure: string;
      segmentation_method: string;
    };
    segments: Array<{
      avg_cadence?: string | null;
      avg_hr?: string | null;
      avg_pace?: string | null;
      distance?: string | null;
      elevation_difference?: string | null;
      elapsed_time?: string | null;
      hr_end?: string | null;
      label: string;
      max_hr?: string | null;
      moving_time?: string | null;
      phase_type: string;
    }>;
  };
  prompt: string;
  token_usage: {
    context_tokens: number;
    estimation_method: string;
    prompt_tokens: number;
    total_tokens: number;
  };
};

export type StreamSeries = {
  altitude: number[];
  cadence: number[];
  distance: number[];
  heartrate: number[];
  time: number[];
  velocity: number[];
};

export type LinePoint = {
  x: number;
  y: number;
};

export type LapSummary = {
  avgHeartrate: number | null;
  cumulativeTimeSeconds: number;
  distanceMeters: number;
  elevationDifference: number | null;
  lapNumber: number;
  movingTimeSeconds: number;
  paceSecondsPerKm: number | null;
};

export type ElevationStats = {
  gain: number;
  loss: number;
  max: number;
  min: number;
};

export function extractStreamSeries(streamData: unknown): StreamSeries {
  const source = isRecord(streamData) ? streamData : {};

  return {
    altitude: toNumericSeries(source.altitude),
    cadence: toNumericSeries(source.cadence),
    distance: toNumericSeries(source.distance),
    heartrate: toNumericSeries(source.heartrate),
    time: toNumericSeries(source.time),
    velocity: toNumericSeries(source.velocity_smooth),
  };
}

export function buildPaceSeries(stream: StreamSeries): LinePoint[] {
  const length = Math.min(stream.distance.length, Math.max(stream.velocity.length, stream.time.length));
  const points: LinePoint[] = [];

  for (let index = 0; index < length; index += 1) {
    const distanceKm = stream.distance[index] / 1000;
    const velocity = stream.velocity[index];
    let pace = velocity > 0 ? 1000 / velocity : Number.NaN;

    if (!Number.isFinite(pace) && index > 0 && index < stream.time.length) {
      const deltaDistance = stream.distance[index] - stream.distance[index - 1];
      const deltaTime = stream.time[index] - stream.time[index - 1];
      if (deltaDistance > 0 && deltaTime > 0) {
        pace = deltaTime / (deltaDistance / 1000);
      }
    }

    if (!Number.isFinite(distanceKm) || !Number.isFinite(pace) || pace <= 0) {
      continue;
    }

    points.push({
      x: Number(distanceKm.toFixed(3)),
      y: pace,
    });
  }

  return downsamplePoints(points, 260);
}

export function buildHeartRateSeries(stream: StreamSeries): LinePoint[] {
  return buildLinearSeries(stream.distance, stream.heartrate, 260);
}

export function buildCadenceSeries(stream: StreamSeries): LinePoint[] {
  return buildLinearSeries(
    stream.distance,
    stream.cadence.map((value) => (value > 0 ? value * 2 : value)),
    260,
  );
}

export function buildElevationSeries(stream: StreamSeries): LinePoint[] {
  return buildLinearSeries(stream.distance, stream.altitude, 260);
}

export function buildLapSummaries(detail: ActivityDetailLike): LapSummary[] {
  if (Array.isArray(detail.splits) && detail.splits.length > 0) {
    return buildLapSummariesFromSplits(detail.splits);
  }

  return buildLapSummariesFromStream(extractStreamSeries(detail.stream?.stream_data));
}

export function buildElevationStats(points: LinePoint[]): ElevationStats | null {
  if (points.length < 2) {
    return null;
  }

  let gain = 0;
  let loss = 0;

  for (let index = 1; index < points.length; index += 1) {
    const delta = points[index].y - points[index - 1].y;
    if (delta > 0) {
      gain += delta;
    } else if (delta < 0) {
      loss += Math.abs(delta);
    }
  }

  const values = points.map((point) => point.y);
  return {
    gain: Math.round(gain),
    loss: Math.round(loss),
    max: Math.round(Math.max(...values)),
    min: Math.round(Math.min(...values)),
  };
}

export function formatLongActivityDate(value: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    weekday: "long",
    year: "numeric",
  }).format(new Date(value));
}

export function formatTimeOfDay(value: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: undefined,
  }).format(new Date(value));
}

export function formatPaceSeconds(value?: number | null): string {
  if (!value || value <= 0 || !Number.isFinite(value)) {
    return "-";
  }

  const totalSeconds = Math.round(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}/km`;
}

export function formatSignedMeters(value?: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return "-";
  }

  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) {
    return `+${rounded.toFixed(1)} m`;
  }
  return `${rounded.toFixed(1)} m`;
}

export function formatMeters(value?: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return "-";
  }
  return `${Math.round(value)} m`;
}

export function getZoneColor(zoneKey: string, index: number): string {
  const palette: Record<string, string> = {
    anaerobic: "#B81216",
    endurance: "#F07577",
    recovery: "#F2A3A3",
    tempo: "#EB4849",
    threshold: "#E12625",
  };

  return palette[zoneKey] || ["#fca5a5", "#f87171", "#ef4444", "#dc2626", "#b91c1c"][index % 5];
}

export function summarizeDetectors(context: ActivityAnalysisContextLike | null): string[] {
  if (context === null || context.context.detectors.length === 0) {
    return [];
  }

  return context.context.detectors.slice(0, 3).map((detector) => {
    const firstOccurrence = detector.occurrences[0];
    if (!firstOccurrence) {
      return `${detector.type}: ${detector.occurrence_count} kejadian`;
    }

    return `${detector.type}: ${firstOccurrence.explanation}`;
  });
}

function buildLapSummariesFromSplits(splits: ActivitySplitLike[]): LapSummary[] {
  const ordered = [...splits].sort(
    (left, right) => (left.split_index ?? Number.MAX_SAFE_INTEGER) - (right.split_index ?? Number.MAX_SAFE_INTEGER),
  );
  let totalTime = 0;

  return ordered.map((split, index) => {
    const movingTime = split.moving_time ?? 0;
    totalTime += movingTime;

    return {
      avgHeartrate: split.average_heartrate ?? null,
      cumulativeTimeSeconds: totalTime,
      distanceMeters: split.distance ?? 0,
      elevationDifference: split.elevation_difference ?? null,
      lapNumber: split.split_index ?? index + 1,
      movingTimeSeconds: movingTime,
      paceSecondsPerKm:
        split.average_speed && split.average_speed > 0 ? 1000 / split.average_speed : null,
    };
  });
}

function buildLapSummariesFromStream(stream: StreamSeries): LapSummary[] {
  const { altitude, distance, heartrate, time } = stream;
  const length = Math.min(distance.length, time.length);
  if (length < 2) {
    return [];
  }

  const lapSummaries: LapSummary[] = [];
  let lapStartDistance = 0;
  let lapStartTime = time[0];
  let lapStartAltitude: number | null = altitude[0] ?? null;
  let lapHeartrateValues: number[] = [];
  let nextLapTarget = 1000;
  let lapNumber = 1;

  for (let index = 1; index < length; index += 1) {
    const previousDistance = distance[index - 1];
    const currentDistance = distance[index];
    const previousTime = time[index - 1];
    const currentTime = time[index];
    const currentHr = heartrate[index];

    if (Number.isFinite(currentHr) && currentHr > 0) {
      lapHeartrateValues.push(currentHr);
    }

    if (currentDistance < nextLapTarget) {
      continue;
    }

    const segmentDistance = currentDistance - previousDistance;
    const ratio =
      segmentDistance > 0 ? (nextLapTarget - previousDistance) / segmentDistance : 0;
    const lapEndTime = previousTime + (currentTime - previousTime) * ratio;
    const lapEndAltitude =
      altitude.length > index
        ? (altitude[index - 1] ?? 0) + ((altitude[index] ?? altitude[index - 1] ?? 0) - (altitude[index - 1] ?? 0)) * ratio
        : null;

    const movingTimeSeconds = Math.max(0, Math.round(lapEndTime - lapStartTime));
    const distanceMeters = nextLapTarget - lapStartDistance;
    lapSummaries.push({
      avgHeartrate: averageOf(lapHeartrateValues),
      cumulativeTimeSeconds: Math.max(0, Math.round(lapEndTime - time[0])),
      distanceMeters,
      elevationDifference:
        lapStartAltitude != null && lapEndAltitude != null ? lapEndAltitude - lapStartAltitude : null,
      lapNumber,
      movingTimeSeconds,
      paceSecondsPerKm: movingTimeSeconds > 0 ? movingTimeSeconds / (distanceMeters / 1000) : null,
    });

    lapNumber += 1;
    lapStartDistance = nextLapTarget;
    lapStartTime = lapEndTime;
    lapStartAltitude = lapEndAltitude;
    nextLapTarget += 1000;
    lapHeartrateValues = [];
  }

  const totalDistance = distance[length - 1];
  const totalTime = time[length - 1];
  if (totalDistance - lapStartDistance >= 200) {
    const remainingDistance = totalDistance - lapStartDistance;
    const movingTimeSeconds = Math.max(0, Math.round(totalTime - lapStartTime));
    lapSummaries.push({
      avgHeartrate: averageOf(lapHeartrateValues),
      cumulativeTimeSeconds: Math.max(0, Math.round(totalTime - time[0])),
      distanceMeters: remainingDistance,
      elevationDifference:
        lapStartAltitude != null && altitude[length - 1] != null
          ? altitude[length - 1] - lapStartAltitude
          : null,
      lapNumber,
      movingTimeSeconds,
      paceSecondsPerKm: movingTimeSeconds > 0 ? movingTimeSeconds / (remainingDistance / 1000) : null,
    });
  }

  return lapSummaries;
}

function buildLinearSeries(distanceMeters: number[], values: number[], maxPoints: number): LinePoint[] {
  const length = Math.min(distanceMeters.length, values.length);
  const points: LinePoint[] = [];

  for (let index = 0; index < length; index += 1) {
    const value = values[index];
    if (!Number.isFinite(value)) {
      continue;
    }

    points.push({
      x: Number((distanceMeters[index] / 1000).toFixed(3)),
      y: value,
    });
  }

  return downsamplePoints(points, maxPoints);
}

function downsamplePoints(points: LinePoint[], maxPoints: number): LinePoint[] {
  if (points.length <= maxPoints) {
    return points;
  }

  const sampled: LinePoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);

  for (let index = 0; index < maxPoints; index += 1) {
    sampled.push(points[Math.round(index * step)]);
  }

  return sampled;
}

function toNumericSeries(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is number => typeof item === "number");
  }

  if (isRecord(value) && Array.isArray(value.data)) {
    return value.data.filter((item): item is number => typeof item === "number");
  }

  return [];
}

function averageOf(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
