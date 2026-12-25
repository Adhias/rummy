import { expect, test } from "vitest";
import {
  parseScoreBook,
  scoreBookTables,
  sessionFromBook,
  SHEET_HEADERS,
} from "@/lib/scorebook";

test("parseScoreBook reads the four score tabs", () => {
  const book = parseScoreBook({
    Sessions: [
      SHEET_HEADERS.Sessions,
      ["s1", 0.1, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
    ],
    Players: [
      SHEET_HEADERS.Players,
      ["p1", "s1", "Anu", 0],
      ["p2", "s1", "Bo", 1],
    ],
    Games: [
      SHEET_HEADERS.Games,
      ["g1", "s1", "p1", 1, "2026-01-01T00:00:00.000Z"],
    ],
    Scores: [
      SHEET_HEADERS.Scores,
      ["g1", "p1", -20],
      ["g1", "p2", 20],
    ],
  });

  const session = sessionFromBook(book, "s1");
  expect(session?.pointValue).toBe(0.1);
  expect(session?.players.map((player) => player.total)).toEqual([-20, 20]);
  expect(session?.games[0]?.money).toBe(2);
});

test("scoreBookTables writes RAW-ready header rows", () => {
  const tables = scoreBookTables({
    sessions: [],
    players: [],
    games: [],
    scores: [],
  });
  expect(tables.Sessions[0]).toEqual(SHEET_HEADERS.Sessions);
  expect(tables.Scores[0]).toEqual(SHEET_HEADERS.Scores);
});

test("parseScoreBook rejects leftover or broken rows", () => {
  expect(() =>
    parseScoreBook({
      Sessions: [
        SHEET_HEADERS.Sessions,
        ["s1", 0.1, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
      ],
      Players: [
        SHEET_HEADERS.Players,
        ["p1", "s1", "Anu", 0],
        ["p2", "s1", "Bo", 1],
      ],
      Games: [
        SHEET_HEADERS.Games,
        ["g1", "s1", "p1", 1, "2026-01-01T00:00:00.000Z"],
      ],
      Scores: [
        SHEET_HEADERS.Scores,
        ["g1", "p1", -20],
      ],
    }),
  ).toThrow(/missing a player score/);

  expect(() =>
    parseScoreBook({
      Sessions: [
        SHEET_HEADERS.Sessions,
        ["s1", 0.1, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
      ],
      Players: [
        SHEET_HEADERS.Players,
        ["p1", "s1", "Anu", 0],
        ["p2", "s1", "Bo", 1],
      ],
      Games: [SHEET_HEADERS.Games],
      Scores: [
        SHEET_HEADERS.Scores,
        ["g-old", "p1", 20],
      ],
    }),
  ).toThrow(/unknown game/);
});
