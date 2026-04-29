import { CompleteClient } from "./complete-client";

type CallbackPageProps = {
  searchParams: Promise<{
    athlete_id?: string;
    login?: string;
    user_id?: string;
  }>;
};

export default async function AuthCallbackPage({
  searchParams,
}: CallbackPageProps) {
  const params = await searchParams;
  const login = params.login;
  const userId = Number(params.user_id);
  const athleteId = Number(params.athlete_id);
  const isValid =
    login === "success"
    && Number.isFinite(userId)
    && userId > 0
    && Number.isFinite(athleteId)
    && athleteId > 0;

  return (
    <CompleteClient
      athleteId={Number.isFinite(athleteId) && athleteId > 0 ? athleteId : null}
      isValid={isValid}
      userId={Number.isFinite(userId) && userId > 0 ? userId : null}
    />
  );
}
