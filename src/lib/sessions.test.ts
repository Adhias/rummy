import { afterEach, beforeEach, expect, test } from "vitest";
import { DEFAULT_POINT_VALUE } from "@/lib/scoring";
import {
  addGame,
  createSession,
  deleteGame,
  getSession,
  listSessions,
  renamePlayer,
  updateGame,
} from "@/lib/sessions";
import {
  MemorySheetsClient,
  setSheetsClientForTests,
} from "@/lib/sheets";

let sheets: MemorySheetsClient;

beforeEach(() => {
  sheets = new MemorySheetsClient();
  setSheetsClientForTests(sheets);
});

afterEach(() => {
  setSheetsClientForTests(null);
});

async function playerId(name: string, sessionId: string) {
  const session = await getSession(sessionId);
  const player = session?.players.find((item) => item.name === name);
  if (!player) throw new Error(`Missing ${name}`);
  return player.id;
}

test("a pack and an 80-point hand update totals, and 66 is stored as 70", async () => {
  const created = await createSession({
    pointValue: 1,
    players: ["Anu", "Bo", "Chitra"],
  });
  const anu = await playerId("Anu", created.id);
  const bo = await playerId("Bo", created.id);
  const chitra = await playerId("Chitra", created.id);

  const session = await addGame(created.id, {
    winnerPlayerId: anu,
    scores: [
      { playerId: anu, points: -90 },
      { playerId: bo, points: 20 },
      { playerId: chitra, points: 66 },
    ],
  });

  const game = session.games[0];
  expect(game.scores).toEqual([
    { playerId: anu, points: -90 },
    { playerId: bo, points: 20 },
    { playerId: chitra, points: 70 },
  ]);
  expect(game.money).toBe(90);
  expect(session.players.map((player) => player.total)).toEqual([-90, 20, 70]);
  expect(sheets.lastWriteInput).toBe("RAW");
});

test("a typed winner value is saved, and dollars still use the opponents", async () => {
  const created = await createSession({ pointValue: 2, players: ["Anu", "Bo", "Chitra"] });
  const anu = await playerId("Anu", created.id);
  const bo = await playerId("Bo", created.id);
  const chitra = await playerId("Chitra", created.id);

  const session = await addGame(created.id, {
    winnerPlayerId: anu,
    scores: [
      { playerId: anu, points: -15 },
      { playerId: bo, points: 20 },
      { playerId: chitra, points: 80 },
    ],
  });

  expect(session.games[0].scores[0]).toEqual({ playerId: anu, points: -15 });
  expect(session.games[0].money).toBe(200);
  expect(session.players.find((player) => player.id === anu)?.total).toBe(-15);
});

test("editing and deleting a game recompute the sheet", async () => {
  const created = await createSession({ pointValue: 1, players: ["Anu", "Bo"] });
  const anu = await playerId("Anu", created.id);
  const bo = await playerId("Bo", created.id);

  const withFirst = await addGame(created.id, {
    winnerPlayerId: anu,
    scores: [
      { playerId: anu, points: -80 },
      { playerId: bo, points: 80 },
    ],
  });
  const withSecond = await addGame(created.id, {
    winnerPlayerId: bo,
    scores: [
      { playerId: anu, points: 40 },
      { playerId: bo, points: -40 },
    ],
  });
  expect(withSecond.players.map((player) => player.total)).toEqual([-40, 40]);

  const second = withSecond.games[1];
  const edited = await updateGame(created.id, second.id, {
    winnerPlayerId: bo,
    scores: [
      { playerId: anu, points: 66 },
      { playerId: bo, points: -50 },
    ],
  });
  expect(edited.games[1].scores).toEqual([
    { playerId: anu, points: 70 },
    { playerId: bo, points: -50 },
  ]);
  expect(edited.games[1].money).toBe(70);
  expect(edited.players.map((player) => player.total)).toEqual([-10, 30]);

  const deleted = await deleteGame(created.id, second.id);
  expect(deleted.games).toHaveLength(1);
  expect(deleted.players.map((player) => player.total)).toEqual([-80, 80]);
  expect(deleted.games[0].id).toBe(withFirst.games[0].id);
});

test("reopening the sheet keeps the session, and older sessions stay listed", async () => {
  const first = await createSession({ pointValue: 1, players: ["Anu", "Bo"] });
  const anu = await playerId("Anu", first.id);
  const bo = await playerId("Bo", first.id);
  await addGame(first.id, {
    winnerPlayerId: anu,
    scores: [
      { playerId: anu, points: -20 },
      { playerId: bo, points: 20 },
    ],
  });

  const reloaded = await getSession(first.id);
  expect(reloaded?.games).toHaveLength(1);
  expect(reloaded?.players.find((player) => player.name === "Bo")?.total).toBe(20);

  const second = await createSession({ pointValue: 5, players: ["Dev", "Ela"] });
  const listed = await listSessions();
  expect(listed.map((session) => session.id)).toEqual([second.id, first.id]);
  expect((await getSession(first.id))?.games).toHaveLength(1);

  const renamed = await renamePlayer(first.id, anu, "Anusha");
  expect(renamed.players[0].name).toBe("Anusha");
  expect(renamed.players[0].total).toBe(-20);
});

test("stores ten cents per point and settles the game in dollars", async () => {
  const created = await createSession({
    pointValue: DEFAULT_POINT_VALUE,
    players: ["Anu", "Bo"],
  });
  expect(created.pointValue).toBe(0.1);

  const anu = await playerId("Anu", created.id);
  const bo = await playerId("Bo", created.id);
  const session = await addGame(created.id, {
    winnerPlayerId: anu,
    scores: [
      { playerId: anu, points: -20 },
      { playerId: bo, points: 20 },
    ],
  });
  expect(session.games[0].money).toBe(2);
  expect((await getSession(created.id))?.pointValue).toBe(0.1);
});

test("rejects a session that is outside 2 to 6 named players", async () => {
  await expect(createSession({ pointValue: 1, players: ["Anu"] })).rejects.toThrow(/2 to 6/);
  await expect(
    createSession({
      pointValue: 1,
      players: ["A", "B", "C", "D", "E", "F", "G"],
    }),
  ).rejects.toThrow(/2 to 6/);
  await expect(createSession({ pointValue: 0, players: ["Anu", "Bo"] })).rejects.toThrow(/dollar/);
  await expect(createSession({ pointValue: 1, players: ["Anu", "  "] })).rejects.toThrow(/name/i);
});

test("concurrent game saves keep both hands", async () => {
  sheets.delayMs = 20;
  const created = await createSession({ pointValue: 1, players: ["Anu", "Bo"] });
  const anu = await playerId("Anu", created.id);
  const bo = await playerId("Bo", created.id);

  await Promise.all([
    addGame(created.id, {
      winnerPlayerId: anu,
      scores: [
        { playerId: anu, points: -20 },
        { playerId: bo, points: 20 },
      ],
    }),
    addGame(created.id, {
      winnerPlayerId: bo,
      scores: [
        { playerId: anu, points: 40 },
        { playerId: bo, points: -40 },
      ],
    }),
  ]);

  const session = await getSession(created.id);
  expect(session?.games).toHaveLength(2);
  expect(session?.games.map((game) => game.position)).toEqual([1, 2]);
});

test("missing Sheets credentials fail before a session loads", async () => {
  setSheetsClientForTests(null);
  const previousId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const previousCreds = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  try {
    await expect(listSessions()).rejects.toThrow(/GOOGLE_SHEETS_SPREADSHEET_ID/);
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID = "sheet-id";
    await expect(listSessions()).rejects.toThrow(/GOOGLE_APPLICATION_CREDENTIALS/);
    process.env.GOOGLE_APPLICATION_CREDENTIALS = "/no/such/google-sa.json";
    await expect(listSessions()).rejects.toThrow(/GOOGLE_APPLICATION_CREDENTIALS/);
  } finally {
    if (previousId === undefined) delete process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
    else process.env.GOOGLE_SHEETS_SPREADSHEET_ID = previousId;
    if (previousCreds === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    else process.env.GOOGLE_APPLICATION_CREDENTIALS = previousCreds;
    setSheetsClientForTests(sheets);
  }
});
