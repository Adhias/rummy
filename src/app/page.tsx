import { ScoreApp } from "@/components/score-app";
import { AppError } from "@/lib/errors";
import { loadHome } from "@/lib/sessions";
import type { SessionDetail, SessionSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let sessions: SessionSummary[] = [];
  let current: SessionDetail | null = null;
  let message: string | null = null;

  try {
    const home = await loadHome();
    sessions = home.sessions;
    current = home.current;
  } catch (error) {
    message = error instanceof AppError ? error.message : "Could not load the score sheet.";
  }

  if (message) {
    return (
      <main className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 py-10 text-[#f4efe4]">
        <h1 className="font-heading text-3xl leading-none">Points Rummy</h1>
        <p role="alert" className="mt-4 text-base text-[#d7c7a4]">
          {message}
        </p>
      </main>
    );
  }

  return <ScoreApp initialSessions={sessions} initialSession={current} />;
}
