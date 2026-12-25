import { AppError } from "@/lib/errors";
import {
  gameMoney,
  opponentPoints,
  runningTotals,
} from "@/lib/scoring";
import type { Game, Player, SessionDetail, SessionSummary } from "@/lib/types";

export const SHEET_TABS = ["Sessions", "Players", "Games", "Scores"] as const;
export type SheetTab = (typeof SHEET_TABS)[number];

export const SHEET_HEADERS: Record<SheetTab, string[]> = {
  Sessions: ["id", "point_value", "created_at", "updated_at"],
  Players: ["id", "session_id", "name", "position"],
  Games: ["id", "session_id", "winner_player_id", "position", "created_at"],
  Scores: ["game_id", "player_id", "points"],
};

export type SessionRecord = {
  id: string;
  pointValue: number;
  createdAt: string;
  updatedAt: string;
};

export type PlayerRecord = {
  id: string;
  sessionId: string;
  name: string;
  position: number;
};

export type GameRecord = {
  id: string;
  sessionId: string;
  winnerPlayerId: string;
  position: number;
  createdAt: string;
};

export type ScoreRecord = {
  gameId: string;
  playerId: string;
  points: number;
};

export type ScoreBook = {
  sessions: SessionRecord[];
  players: PlayerRecord[];
  games: GameRecord[];
  scores: ScoreRecord[];
};

export type SheetTables = Record<SheetTab, unknown[][]>;

export function emptyScoreBook(): ScoreBook {
  return { sessions: [], players: [], games: [], scores: [] };
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function cellNumber(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number(cellText(value));
  if (!Number.isFinite(parsed)) {
    throw new AppError(`The ${label} sheet has a value that is not a number`, 500);
  }
  return parsed;
}

function isEmptyRow(row: unknown[] | undefined): boolean {
  if (!row || row.length === 0) return true;
  return row.every((cell) => cellText(cell) === "");
}

function requireHeaders(tab: SheetTab, rows: unknown[][]): void {
  const header = rows[0] ?? [];
  const expected = SHEET_HEADERS[tab];
  const matches = expected.every((name, index) => cellText(header[index]) === name);
  if (!matches) {
    throw new AppError(
      `The ${tab} tab needs headers: ${expected.join(", ")}`,
      500,
    );
  }
}

function dataRows(tab: SheetTab, rows: unknown[][]): unknown[][] {
  if (rows.length === 0 || isEmptyRow(rows[0])) return [];
  requireHeaders(tab, rows);
  return rows.slice(1).filter((row) => !isEmptyRow(row));
}

export function parseScoreBook(tables: SheetTables): ScoreBook {
  const sessions = dataRows("Sessions", tables.Sessions).map((row) => ({
    id: cellText(row[0]),
    pointValue: cellNumber(row[1], "Sessions"),
    createdAt: cellText(row[2]),
    updatedAt: cellText(row[3]),
  }));
  const players = dataRows("Players", tables.Players).map((row) => ({
    id: cellText(row[0]),
    sessionId: cellText(row[1]),
    name: cellText(row[2]),
    position: cellNumber(row[3], "Players"),
  }));
  const games = dataRows("Games", tables.Games).map((row) => ({
    id: cellText(row[0]),
    sessionId: cellText(row[1]),
    winnerPlayerId: cellText(row[2]),
    position: cellNumber(row[3], "Games"),
    createdAt: cellText(row[4]),
  }));
  const scores = dataRows("Scores", tables.Scores).map((row) => ({
    gameId: cellText(row[0]),
    playerId: cellText(row[1]),
    points: cellNumber(row[2], "Scores"),
  }));

  for (const session of sessions) {
    if (!session.id) throw new AppError("The Sessions tab has a row with no id", 500);
  }
  for (const player of players) {
    if (!player.id || !player.sessionId) {
      throw new AppError("The Players tab has a row with no id", 500);
    }
  }
  for (const game of games) {
    if (!game.id || !game.sessionId) {
      throw new AppError("The Games tab has a row with no id", 500);
    }
  }

  return { sessions, players, games, scores };
}

export function scoreBookTables(book: ScoreBook): SheetTables {
  return {
    Sessions: [
      SHEET_HEADERS.Sessions,
      ...book.sessions.map((session) => [
        session.id,
        session.pointValue,
        session.createdAt,
        session.updatedAt,
      ]),
    ],
    Players: [
      SHEET_HEADERS.Players,
      ...book.players.map((player) => [
        player.id,
        player.sessionId,
        player.name,
        player.position,
      ]),
    ],
    Games: [
      SHEET_HEADERS.Games,
      ...book.games.map((game) => [
        game.id,
        game.sessionId,
        game.winnerPlayerId,
        game.position,
        game.createdAt,
      ]),
    ],
    Scores: [
      SHEET_HEADERS.Scores,
      ...book.scores.map((score) => [score.gameId, score.playerId, score.points]),
    ],
  };
}

export function sessionFromBook(book: ScoreBook, id: string): SessionDetail | null {
  const session = book.sessions.find((row) => row.id === id);
  if (!session) return null;

  const playerRows = book.players
    .filter((player) => player.sessionId === id)
    .sort((a, b) => a.position - b.position);
  const gameRows = book.games
    .filter((game) => game.sessionId === id)
    .sort((a, b) => a.position - b.position);

  const games: Game[] = gameRows.map((game) => {
    const scores = book.scores
      .filter((score) => score.gameId === game.id)
      .map((score) => ({ playerId: score.playerId, points: score.points }))
      .sort((a, b) => {
        const aIndex = playerRows.findIndex((player) => player.id === a.playerId);
        const bIndex = playerRows.findIndex((player) => player.id === b.playerId);
        return aIndex - bIndex;
      });
    return {
      id: game.id,
      position: game.position,
      winnerPlayerId: game.winnerPlayerId,
      createdAt: game.createdAt,
      scores,
      money: gameMoney(opponentPoints(scores, game.winnerPlayerId), session.pointValue),
    };
  });

  const totals = runningTotals(
    playerRows.map((player) => player.id),
    games,
  );

  const players: Player[] = playerRows.map((player) => ({
    id: player.id,
    name: player.name,
    position: player.position,
    total: totals[player.id] ?? 0,
  }));

  return {
    id: session.id,
    pointValue: session.pointValue,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    players,
    games,
  };
}

export function summariesFromBook(book: ScoreBook): SessionSummary[] {
  return book.sessions
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const byUpdated = b.row.updatedAt.localeCompare(a.row.updatedAt);
      if (byUpdated) return byUpdated;
      const byCreated = b.row.createdAt.localeCompare(a.row.createdAt);
      if (byCreated) return byCreated;
      return b.index - a.index;
    })
    .flatMap(({ row }) => {
      const session = sessionFromBook(book, row.id);
      if (!session) return [];
      return [
        {
          id: session.id,
          pointValue: session.pointValue,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          gameCount: session.games.length,
          players: session.players.map((player) => ({
            id: player.id,
            name: player.name,
            total: player.total,
          })),
        },
      ];
    });
}

export function cloneScoreBook(book: ScoreBook): ScoreBook {
  return {
    sessions: book.sessions.map((row) => ({ ...row })),
    players: book.players.map((row) => ({ ...row })),
    games: book.games.map((row) => ({ ...row })),
    scores: book.scores.map((row) => ({ ...row })),
  };
}
