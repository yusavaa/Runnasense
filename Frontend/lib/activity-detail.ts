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
    detectors: DetectorLike[];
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

export type DetectorOccurrenceLike = {
  duration_minutes: number;
  end_minute: number;
  evidence: Record<string, string>;
  explanation: string;
  start_minute: number;
  window_count: number;
};

export type DetectorLike = {
  occurrence_count: number;
  occurrences: DetectorOccurrenceLike[];
  type: string;
};

export type DetectorTimelineEvent = {
  color: string;
  detectorType: string;
  durationMinutes: number;
  endKm: number;
  endMinute: number;
  evidence: Array<{
    key: string;
    value: string;
  }>;
  explanation: string;
  id: string;
  label: string;
  startKm: number;
  startMinute: number;
};

export type DetectorDefinition = {
  causes: string;
  summary: string;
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

export type PaceBreakdownMode = "lap" | "segment";

export type PaceBreakdownRow = {
  avgHeartrateLabel: string;
  chartLabel: string;
  cumulativeTimeLabel: string;
  distanceLabel: string;
  elevationLabel: string;
  label: string;
  movingTimeLabel: string;
  paceLabel: string;
  paceSecondsPerKm: number | null;
  phaseType: string;
};

export type PaceBreakdown = {
  description: string;
  emptyMessage: string;
  firstColumnHeading: string;
  mode: PaceBreakdownMode;
  rows: PaceBreakdownRow[];
  title: string;
  tooltipPrefix: string;
};

export type ElevationStats = {
  gain: number;
  loss: number;
  max: number;
  min: number;
};

const MIN_ACTIVITY_SPLIT_DISTANCE_METERS = 100;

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

  return downsamplePoints(smoothPacePoints(points), 260);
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
    const splitSummaries = buildLapSummariesFromSplits(detail.splits);
    if (splitSummaries.length > 0) {
      return splitSummaries;
    }
  }

  return buildLapSummariesFromStream(extractStreamSeries(detail.stream?.stream_data));
}

export function buildPaceBreakdown(
  detail: ActivityDetailLike,
  analysisContext: ActivityAnalysisContextLike | null,
): PaceBreakdown {
  const segmentRows = isRunActivity(detail) ? buildPaceBreakdownRowsFromAnalysisContext(analysisContext) : [];
  if (segmentRows.length > 0) {
    return {
      description:
        "Aktivitas ini terdeteksi sebagai unsteady run, sehingga pace dibaca berdasarkan fase work dan rest, bukan per kilometer.",
      emptyMessage: "Data segmentasi work/rest belum tersedia untuk membuat tabel pace.",
      firstColumnHeading: "SEGMEN",
      mode: "segment",
      rows: segmentRows,
      title: "Pace per Segment",
      tooltipPrefix: "Segment",
    };
  }

  return {
    description:
      "Menampilkan kestabilan pace Anda pada tiap lap agar perubahan ritme sepanjang aktivitas lebih mudah dibaca.",
    emptyMessage: "Data split belum tersedia untuk membuat tabel lap.",
    firstColumnHeading: "LAP",
    mode: "lap",
    rows: buildPaceBreakdownRowsFromLaps(buildLapSummaries(detail)),
    title: "Pace per Lap",
    tooltipPrefix: "Lap",
  };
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

export function formatLapDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return "-";
  }

  const roundedMeters = Math.round(distanceMeters);
  if (roundedMeters >= 950 && roundedMeters <= 1050) {
    return "1km";
  }

  if (roundedMeters >= 1000) {
    const kilometers = roundedMeters / 1000;
    if (Number.isInteger(kilometers)) {
      return `${kilometers}km`;
    }

    return `${kilometers.toFixed(1).replace(/\.0$/, "")}km`;
  }

  return `${roundedMeters}m`;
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

export function buildDetectorTimelineEvents(
  context: ActivityAnalysisContextLike | null,
  stream: StreamSeries | null,
): DetectorTimelineEvent[] {
  if (context === null || stream === null || context.context.detectors.length === 0) {
    return [];
  }

  const events: DetectorTimelineEvent[] = [];
  for (const detector of context.context.detectors) {
    for (const [index, occurrence] of detector.occurrences.entries()) {
      const startKm = interpolateDistanceAtMinute(stream, occurrence.start_minute);
      const endKm = interpolateDistanceAtMinute(stream, occurrence.end_minute);
      if (startKm == null || endKm == null) {
        continue;
      }

      const normalizedStartKm = Number(Math.max(0, startKm).toFixed(3));
      const normalizedEndKm = Number(Math.max(normalizedStartKm, endKm).toFixed(3));
      const label = humanizeDetectorType(detector.type);
      events.push({
        color: getDetectorColor(detector.type),
        detectorType: detector.type,
        durationMinutes: occurrence.duration_minutes,
        endKm: normalizedEndKm,
        endMinute: occurrence.end_minute,
        evidence: Object.entries(occurrence.evidence || {}).map(([key, value]) => ({ key, value })),
        explanation: occurrence.explanation,
        id: `${detector.type}-${occurrence.start_minute}-${occurrence.end_minute}-${index}`,
        label,
        startKm: normalizedStartKm,
        startMinute: occurrence.start_minute,
      });
    }
  }

  return events.sort((left, right) => left.startKm - right.startKm);
}

export function formatDetectorRange(event: DetectorTimelineEvent): string {
  return `Km ${event.startKm.toFixed(1)}-${event.endKm.toFixed(1)} / ${event.startMinute}-${event.endMinute} min`;
}

export function formatDetectorEvidenceLabel(key: string): string {
  return key.replace(/_/g, " ");
}

export function getDetectorDefinition(detectorType: string): DetectorDefinition {
  const normalized = (detectorType || "").trim().toLowerCase();

  if (normalized === "cardiac_drift") {
    return {
      causes:
        "Biasanya muncul saat detak jantung terus naik walau pace relatif tetap, sering terkait akumulasi panas, hidrasi, atau efisiensi aerobik yang mulai menurun.",
      summary:
        "Detak jantung naik pada effort yang mirip di medan yang relatif datar.",
    };
  }

  if (normalized === "terrain_driven_hr_rise") {
    return {
      causes:
        "Biasanya terjadi karena tanjakan atau perubahan kontur membuat beban kerja naik, sehingga HR ikut terdorong walau penurunan pace tidak terlalu besar.",
      summary:
        "Kenaikan heart rate yang terutama dijelaskan oleh faktor tanjakan atau terrain.",
    };
  }

  if (normalized === "late_fatigue_efficiency_drop") {
    return {
      causes:
        "Biasanya muncul di fase akhir saat pace mulai turun, efisiensi memburuk, dan tubuh tidak lagi mempertahankan output seperti di bagian awal walau tidak ada tanjakan besar.",
      summary:
        "Penurunan efisiensi di bagian akhir run yang mengarah ke fatigue.",
    };
  }

  return {
    causes: "Perubahan pola effort terdeteksi dari kombinasi pace, heart rate, cadence, dan terrain.",
    summary: "Perubahan bermakna pada pola run.",
  };
}

function buildLapSummariesFromSplits(splits: ActivitySplitLike[]): LapSummary[] {
  const ordered = [...splits]
    .filter((split) => (split.distance ?? 0) >= MIN_ACTIVITY_SPLIT_DISTANCE_METERS)
    .sort(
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

function buildPaceBreakdownRowsFromLaps(laps: LapSummary[]): PaceBreakdownRow[] {
  return laps.map((lap) => ({
    avgHeartrateLabel: lap.avgHeartrate ? `${Math.round(lap.avgHeartrate)} bpm` : "-",
    chartLabel: `${lap.lapNumber}`,
    cumulativeTimeLabel: formatDurationClock(lap.cumulativeTimeSeconds),
    distanceLabel: formatLapDistance(lap.distanceMeters),
    elevationLabel: formatSignedMeters(lap.elevationDifference),
    label: `${lap.lapNumber}`,
    movingTimeLabel: formatDurationClock(lap.movingTimeSeconds),
    paceLabel: formatPaceSeconds(lap.paceSecondsPerKm),
    paceSecondsPerKm: lap.paceSecondsPerKm,
    phaseType: "km_segment",
  }));
}

function isRunActivity(detail: ActivityDetailLike): boolean {
  const normalizedType = (detail.type || "").trim().toLowerCase();
  return normalizedType === "run" || normalizedType === "trailrun" || normalizedType === "virtualrun";
}

function buildPaceBreakdownRowsFromAnalysisContext(
  analysisContext: ActivityAnalysisContextLike | null,
): PaceBreakdownRow[] {
  if (analysisContext?.context.run_profile.run_structure !== "unsteady_run") {
    return [];
  }

  const segmentRows = analysisContext.context.segments
    .filter((segment) => segment.phase_type === "work_phase" || segment.phase_type === "rest_phase")
    .map((segment, index) => ({
      avgHeartrateLabel: normalizeDisplayValue(segment.avg_hr),
      chartLabel: abbreviateSegmentLabel(segment.label),
      cumulativeTimeLabel: "",
      distanceLabel: normalizeDisplayValue(segment.distance),
      elevationLabel: normalizeDisplayValue(segment.elevation_difference),
      label: segment.label || `Segment ${index + 1}`,
      movingTimeLabel: normalizeDisplayValue(segment.moving_time),
      paceLabel: normalizeDisplayValue(segment.avg_pace),
      paceSecondsPerKm: parseIndonesianPaceSeconds(segment.avg_pace),
      phaseType: segment.phase_type,
    }));

  let cumulativeSeconds = 0;
  return segmentRows.map((row) => {
    const durationSeconds = parseIndonesianDurationSeconds(row.movingTimeLabel);
    if (durationSeconds !== null) {
      cumulativeSeconds += durationSeconds;
    }

    return {
      ...row,
      cumulativeTimeLabel: cumulativeSeconds > 0 ? formatDurationClock(cumulativeSeconds) : "-",
    };
  });
}

function normalizeDisplayValue(value?: string | null): string {
  if (!value || value === "tidak tersedia") {
    return "-";
  }
  return value;
}

function abbreviateSegmentLabel(label: string): string {
  const match = label.match(/^(work|rest)\s+(\d+)$/i);
  if (!match) {
    return label;
  }

  return `${match[1].charAt(0).toUpperCase()}${match[2]}`;
}

function parseIndonesianPaceSeconds(value?: string | null): number | null {
  if (!value) {
    return null;
  }

  const minutesMatch = value.match(/(\d+(?:[.,]\d+)?)\s*menit/i);
  const secondsMatch = value.match(/(\d+(?:[.,]\d+)?)\s*detik/i);
  const minutes = minutesMatch ? Number(minutesMatch[1].replace(",", ".")) : 0;
  const seconds = secondsMatch ? Number(secondsMatch[1].replace(",", ".")) : 0;

  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || (minutes === 0 && seconds === 0)) {
    return null;
  }

  return minutes * 60 + seconds;
}

function parseIndonesianDurationSeconds(value?: string | null): number | null {
  if (!value || value === "-") {
    return null;
  }

  const hoursMatch = value.match(/(\d+(?:[.,]\d+)?)\s*jam/i);
  const minutesMatch = value.match(/(\d+(?:[.,]\d+)?)\s*menit/i);
  const secondsMatch = value.match(/(\d+(?:[.,]\d+)?)\s*detik/i);
  const hours = hoursMatch ? Number(hoursMatch[1].replace(",", ".")) : 0;
  const minutes = minutesMatch ? Number(minutesMatch[1].replace(",", ".")) : 0;
  const seconds = secondsMatch ? Number(secondsMatch[1].replace(",", ".")) : 0;
  const totalSeconds = hours * 3600 + minutes * 60 + seconds;

  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return null;
  }

  return Math.round(totalSeconds);
}

function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return "-";
  }

  const roundedSeconds = Math.round(totalSeconds);
  const hours = Math.floor(roundedSeconds / 3600);
  const minutes = Math.floor((roundedSeconds % 3600) / 60);
  const seconds = roundedSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }

  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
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

function smoothPacePoints(points: LinePoint[]): LinePoint[] {
  if (points.length < 5) {
    return points;
  }

  const weights = [1, 2, 3, 2, 1];
  const radius = 2;

  return points.map((point, index) => {
    let weightedTotal = 0;
    let weightSum = 0;

    for (let offset = -radius; offset <= radius; offset += 1) {
      const neighbor = points[index + offset];
      if (!neighbor) {
        continue;
      }

      const weight = weights[offset + radius];
      weightedTotal += neighbor.y * weight;
      weightSum += weight;
    }

    return {
      x: point.x,
      y: weightSum > 0 ? weightedTotal / weightSum : point.y,
    };
  });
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

function interpolateDistanceAtMinute(stream: StreamSeries, minute: number): number | null {
  if (stream.time.length === 0 || stream.distance.length === 0) {
    return null;
  }

  const targetSeconds = minute * 60;
  const length = Math.min(stream.time.length, stream.distance.length);
  if (length === 0) {
    return null;
  }
  if (targetSeconds <= stream.time[0]) {
    return stream.distance[0] / 1000;
  }

  for (let index = 1; index < length; index += 1) {
    const previousTime = stream.time[index - 1];
    const currentTime = stream.time[index];
    if (targetSeconds > currentTime) {
      continue;
    }

    const previousDistance = stream.distance[index - 1];
    const currentDistance = stream.distance[index];
    const segmentSeconds = currentTime - previousTime;
    const ratio = segmentSeconds > 0 ? (targetSeconds - previousTime) / segmentSeconds : 0;
    return (previousDistance + (currentDistance - previousDistance) * ratio) / 1000;
  }

  return stream.distance[length - 1] / 1000;
}

function humanizeDetectorType(value: string): string {
  const normalized = (value || "").trim().toLowerCase();
  const labels: Record<string, string> = {
    cardiac_drift: "Cardiac Drift",
    late_fatigue_efficiency_drop: "Late Fatigue Drop",
    terrain_driven_hr_rise: "Terrain HR Rise",
  };

  if (labels[normalized]) {
    return labels[normalized];
  }

  return normalized
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getDetectorColor(value: string): string {
  const normalized = (value || "").trim().toLowerCase();
  const palette: Record<string, string> = {
    cardiac_drift: "#DF2827",
    late_fatigue_efficiency_drop: "#1568EE",
    terrain_driven_hr_rise: "#A023E8",
  };

  return palette[normalized] || "#a855f7";
}
