from enum import Enum


class PaceStatus(str, Enum):
    TOO_FAST = "too_fast"
    ON_TARGET = "on_target"
    TOO_SLOW = "too_slow"


class DistanceStatus(str, Enum):
    SHORT = "short"
    ON_TARGET = "on_target"
    LONG = "long"


class EffortStatus(str, Enum):
    TOO_HIGH = "too_high"
    ON_TARGET = "on_target"
    TOO_LOW = "too_low"


class TrainingPlanStatus(str, Enum):
    ACTIVE = "active"
    COMPLETED = "completed"


class SessionType(str, Enum):
    EASY_RUN = "easy_run"
    RECOVERY_RUN = "recovery_run"
    INTERVAL = "interval"
    LONG_RUN = "long_run"
    TEMPO_RUN = "tempo_run"
    PROGRESSION_RUN = "progression_run"
    HILL_REPEATS = "hill_repeats"
    FARTLEK = "fartlek"
    REST = "rest"
    TEMPO = "tempo_run"


class TrainingPhase(str, Enum):
    BASE = "base"
    BUILD = "build"
    PEAK = "peak"
    TAPER = "taper"
    RECOVERY = "recovery"


class SessionPriority(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class SessionStatus(str, Enum):
    PLANNED = "planned"
    COMPLETED = "completed"
    SKIPPED = "skipped"
    PARTIAL = "partial"


class BlockType(str, Enum):
    WARMUP = "warmup"
    WORK = "work"
    RECOVERY = "recovery"
    STEADY = "steady"
    PROGRESSION = "progression"
    COOLDOWN = "cooldown"


class TargetType(str, Enum):
    DISTANCE_M = "distance_m"
    DISTANCE_KM = "distance_km"
    DURATION_SEC = "duration_sec"
    DURATION_MIN = "duration_min"
    OPEN = "open"


class ProgressTrend(str, Enum):
    IMPROVING = "improving"
    STABLE = "stable"
    DECLINING = "declining"


class RiskLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
