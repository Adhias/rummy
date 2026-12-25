import { AppError } from "@/lib/errors";
import {
  sessionFromBook,
  summariesFromBook,
  type PlayerRecord,
  type ScoreBook,
} from "@/lib/scorebook";
import { storeGameScores } from "@/lib/scoring";
import { getSheetsClient, withWriteLock } from "@/lib/sheets";
import type { GameInput, SessionDetail, SessionSummary } from "@/lib/types";

function readPointValue(value: unknown): number {
  const pointValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(pointValue) || pointValue <= 0 || pointValue > 1_000_000) {
    throw new AppError("Set a dollar value greater than zero");
  }
  return pointValue;
}

function readNames(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) {
    throw new AppError("A session needs 2 to 6 players");
  }
  return value.map((name) => {
    if (typeof name !== "string") throw new AppError("Enter a name for every player");
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 24) {
      throw new AppError("Each name needs 1 to 24 characters");
    }
    return trimmed;
  });
}

function sessionPlayers(book: ScoreBook, sessionId: string): PlayerRecord[] {
  const session = book.sessions.find((row) => row.id === sessionId);
  if (!session) throw new AppError("Session not found", 404);
  return book.players
    .filter((player) => player.sessionId === sessionId)
    .sort((a, b) => a.position - b.position);
}

function requireSession(book: ScoreBook, id: string): SessionDetail {
  const session = sessionFromBook(book, id);
  if (!session) throw new AppError("Session not found", 404);
  return session;
}

function touch(book: ScoreBook, sessionId: string) {
  const session = book.sessions.find((row) => row.id === sessionId);
  if (!session) throw new AppError("Session not found", 404);
  session.updatedAt = new Date().toISOString();
}

function readGameInput(players: PlayerRecord[], input: GameInput) {
  try {
    return storeGameScores(
      players.map((player) => player.id),
      input.winnerPlayerId,
      input.scores,
    );
  } catch (error) {
    if (error instanceof Error) throw new AppError(error.message);
    throw error;
  }
}

async function readBook(): Promise<ScoreBook> {
  return getSheetsClient().readBook();
}

async function mutateBook(mutator: (book: ScoreBook) => void): Promise<ScoreBook> {
  return withWriteLock(async () => {
    const client = getSheetsClient();
    const book = await client.readBook();
    mutator(book);
    await client.writeBook(book);
    return book;
  });
}

export async function getSession(id: string): Promise<SessionDetail | null> {
  return sessionFromBook(await readBook(), id);
}

export async function listSessions(): Promise<SessionSummary[]> {
  return summariesFromBook(await readBook());
}

export async function loadHome(): Promise<{
  sessions: SessionSummary[];
  current: SessionDetail | null;
}> {
  const book = await readBook();
  const sessions = summariesFromBook(book);
  const current = sessions[0] ? sessionFromBook(book, sessions[0].id) : null;
  return { sessions, current };
}

export async function createSession(input: {
  pointValue: unknown;
  players: unknown;
}): Promise<SessionDetail> {
  const names = readNames(input.players);
  const pointValue = readPointValue(input.pointValue);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const book = await mutateBook((current) => {
    current.sessions.push({
      id,
      pointValue,
      createdAt: now,
      updatedAt: now,
    });
    names.forEach((name, position) => {
      current.players.push({
        id: crypto.randomUUID(),
        sessionId: id,
        name,
        position,
      });
    });
  });

  const session = sessionFromBook(book, id);
  if (!session) throw new AppError("Could not start the session", 500);
  return session;
}

export async function renamePlayer(
  sessionId: string,
  playerId: string,
  name: unknown,
): Promise<SessionDetail> {
  if (typeof name !== "string") throw new AppError("Enter a name");
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 24) {
    throw new AppError("Each name needs 1 to 24 characters");
  }

  const book = await mutateBook((current) => {
    sessionPlayers(current, sessionId);
    const player = current.players.find(
      (row) => row.id === playerId && row.sessionId === sessionId,
    );
    if (!player) throw new AppError("Player not found", 404);
    player.name = trimmed;
    touch(current, sessionId);
  });

  return requireSession(book, sessionId);
}

export async function addGame(sessionId: string, input: GameInput): Promise<SessionDetail> {
  const book = await mutateBook((current) => {
    const players = sessionPlayers(current, sessionId);
    const scores = readGameInput(players, input);
    const gameId = crypto.randomUUID();
    const now = new Date().toISOString();
    const position =
      current.games
        .filter((game) => game.sessionId === sessionId)
        .reduce((max, game) => Math.max(max, game.position), 0) + 1;

    current.games.push({
      id: gameId,
      sessionId,
      winnerPlayerId: input.winnerPlayerId,
      position,
      createdAt: now,
    });
    for (const score of scores) {
      current.scores.push({
        gameId,
        playerId: score.playerId,
        points: score.points,
      });
    }
    touch(current, sessionId);
  });

  return requireSession(book, sessionId);
}

export async function updateGame(
  sessionId: string,
  gameId: string,
  input: GameInput,
): Promise<SessionDetail> {
  const book = await mutateBook((current) => {
    const players = sessionPlayers(current, sessionId);
    const scores = readGameInput(players, input);
    const game = current.games.find((row) => row.id === gameId && row.sessionId === sessionId);
    if (!game) throw new AppError("Game not found", 404);
    game.winnerPlayerId = input.winnerPlayerId;
    current.scores = current.scores.filter((score) => score.gameId !== gameId);
    for (const score of scores) {
      current.scores.push({
        gameId,
        playerId: score.playerId,
        points: score.points,
      });
    }
    touch(current, sessionId);
  });

  return requireSession(book, sessionId);
}

export async function deleteGame(sessionId: string, gameId: string): Promise<SessionDetail> {
  const book = await mutateBook((current) => {
    sessionPlayers(current, sessionId);
    const before = current.games.length;
    current.games = current.games.filter(
      (game) => !(game.id === gameId && game.sessionId === sessionId),
    );
    if (current.games.length === before) throw new AppError("Game not found", 404);
    current.scores = current.scores.filter((score) => score.gameId !== gameId);
    touch(current, sessionId);
  });

  return requireSession(book, sessionId);
}
