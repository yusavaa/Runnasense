export type AuthSession = {
  athleteId: number;
  loggedInAt: string;
  userId: number;
};

const STORAGE_KEY = "runasense.auth";

export function saveAuthSession(session: AuthSession): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}


export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") {
    return null;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
        typeof parsed.userId !== "number"
        || typeof parsed.athleteId !== "number"
        || typeof parsed.loggedInAt !== "string"
    ) {
      return null;
    }

    return {
      athleteId: parsed.athleteId,
      loggedInAt: parsed.loggedInAt,
      userId: parsed.userId,
    };
  } catch {
    return null;
  }
}


export function clearAuthSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(STORAGE_KEY);
}
