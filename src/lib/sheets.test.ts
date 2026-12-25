import { expect, test } from "vitest";
import { sheets_v4 } from "googleapis";
import {
  emptyScoreBook,
  SHEET_HEADERS,
  SHEET_TABS,
  type ScoreBook,
} from "@/lib/scorebook";
import { createSheetsClientFromApi } from "@/lib/sheets";

type Grid = unknown[][];

class MemorySpreadsheet {
  tabs = new Map<string, Grid>([["Sheet1", []]]);
  lastWriteInput: string | undefined;

  api(): sheets_v4.Sheets {
    return {
      spreadsheets: {
        get: async () => ({
          data: {
            sheets: [...this.tabs.keys()].map((title) => ({
              properties: { title },
            })),
          },
        }),
        batchUpdate: async ({
          requestBody,
        }: {
          requestBody?: { requests?: Array<{ addSheet?: { properties?: { title?: string } } }> };
        }) => {
          for (const request of requestBody?.requests ?? []) {
            const title = request.addSheet?.properties?.title;
            if (title && !this.tabs.has(title)) this.tabs.set(title, []);
          }
          return { data: {} };
        },
        values: {
          batchGet: async ({ ranges }: { ranges?: string[] }) => ({
            data: {
              valueRanges: (ranges ?? []).map((range) => ({
                values: this.readRange(range),
              })),
            },
          }),
          batchUpdate: async ({
            requestBody,
          }: {
            requestBody?: {
              valueInputOption?: string;
              data?: Array<{ range?: string; values?: unknown[][] }>;
            };
          }) => {
            this.lastWriteInput = requestBody?.valueInputOption;
            for (const item of requestBody?.data ?? []) {
              this.writeRange(item.range ?? "", item.values ?? []);
            }
            return { data: {} };
          },
          batchClear: async ({
            requestBody,
          }: {
            requestBody?: { ranges?: string[] };
          }) => {
            for (const range of requestBody?.ranges ?? []) this.clearRange(range);
            return { data: {} };
          },
        },
      },
    } as unknown as sheets_v4.Sheets;
  }

  private tabName(range: string): string {
    return range.split("!")[0] ?? range;
  }

  private grid(range: string): Grid {
    const name = this.tabName(range);
    const grid = this.tabs.get(name);
    if (!grid) throw new Error(`Missing tab ${name}`);
    return grid;
  }

  private readRange(range: string): Grid {
    const grid = this.grid(range);
    const spec = range.includes("!") ? range.split("!")[1] ?? "" : "";
    if (!spec) return grid.map((row) => [...row]);
    if (spec === "1:1") return grid[0] ? [[...grid[0]]] : [];
    return grid.map((row) => [...row]);
  }

  private writeRange(range: string, values: unknown[][]) {
    const grid = this.grid(range);
    values.forEach((row, index) => {
      grid[index] = [...row];
    });
  }

  private clearRange(range: string) {
    const grid = this.grid(range);
    const spec = range.split("!")[1] ?? "";
    const match = /^[A-Z]+(\d+):[A-Z]+(\d+)?$/.exec(spec);
    if (!match) return;
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : grid.length;
    for (let row = start; row <= end; row += 1) {
      if (grid[row - 1]) grid[row - 1] = [];
    }
  }
}

function sampleBook(): ScoreBook {
  return {
    sessions: [
      {
        id: "s1",
        pointValue: 0.1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    players: [
      { id: "p1", sessionId: "s1", name: "Anu", position: 0 },
      { id: "p2", sessionId: "s1", name: "Bo", position: 1 },
    ],
    games: [
      {
        id: "g1",
        sessionId: "s1",
        winnerPlayerId: "p1",
        position: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "g2",
        sessionId: "s1",
        winnerPlayerId: "p2",
        position: 2,
        createdAt: "2026-01-01T00:01:00.000Z",
      },
    ],
    scores: [
      { gameId: "g1", playerId: "p1", points: -20 },
      { gameId: "g1", playerId: "p2", points: 20 },
      { gameId: "g2", playerId: "p1", points: 40 },
      { gameId: "g2", playerId: "p2", points: -40 },
    ],
  };
}

test("Google Sheets client creates the four tabs and writes RAW values", async () => {
  const sheet = new MemorySpreadsheet();
  const client = createSheetsClientFromApi("sheet-id", sheet.api());

  const empty = await client.readBook();
  expect(empty).toEqual(emptyScoreBook());
  for (const tab of SHEET_TABS) {
    expect(sheet.tabs.get(tab)?.[0]).toEqual(SHEET_HEADERS[tab]);
  }

  await client.writeBook(sampleBook());
  expect(sheet.lastWriteInput).toBe("RAW");
  const loaded = await client.readBook();
  expect(loaded.games.map((game) => game.id)).toEqual(["g1", "g2"]);
  expect(loaded.sessions[0]?.pointValue).toBe(0.1);
});

test("shrinking a score book does not resurrect leftover rows", async () => {
  const sheet = new MemorySpreadsheet();
  const client = createSheetsClientFromApi("sheet-id", sheet.api());
  await client.writeBook(sampleBook());

  const shrunk = sampleBook();
  shrunk.games = shrunk.games.filter((game) => game.id === "g1");
  shrunk.scores = shrunk.scores.filter((score) => score.gameId === "g1");
  await client.writeBook(shrunk);

  const restarted = createSheetsClientFromApi("sheet-id", sheet.api());
  const loaded = await restarted.readBook();
  expect(loaded.games.map((game) => game.id)).toEqual(["g1"]);
  expect(loaded.scores).toHaveLength(2);
});
