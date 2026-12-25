import fs from "node:fs";
import { google, sheets_v4 } from "googleapis";
import { AppError } from "@/lib/errors";
import {
  cloneScoreBook,
  emptyScoreBook,
  parseScoreBook,
  scoreBookTables,
  SHEET_HEADERS,
  SHEET_TABS,
  type ScoreBook,
  type SheetTab,
  type SheetTables,
} from "@/lib/scorebook";
import { readSheetsConfig } from "@/lib/sheets-config";

export type SheetsClient = {
  readBook(): Promise<ScoreBook>;
  writeBook(book: ScoreBook): Promise<void>;
};

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

const globalForSheets = globalThis as unknown as {
  rummySheets?: SheetsClient;
  rummySheetsWriteChain?: Promise<void>;
  rummySheetsTestClient?: SheetsClient | null;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const record = error as { code?: unknown; status?: unknown; response?: { status?: unknown } };
  for (const value of [record.code, record.status, record.response?.status]) {
    if (typeof value === "number") return value;
    if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  }
  return undefined;
}

function mapSheetsError(error: unknown): never {
  if (error instanceof AppError) throw error;
  const status = statusOf(error);
  if (status === 404 || status === 403) {
    throw new AppError(
      "Could not open the Google Sheet. Check GOOGLE_SHEETS_SPREADSHEET_ID and share the sheet with the service account as Editor.",
      500,
    );
  }
  if (status === 429) {
    throw new AppError("Google Sheets is busy. Try again in a minute.", 503);
  }
  throw new AppError("Could not reach Google Sheets.", 500);
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let delay = 500;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AppError) throw error;
      const status = statusOf(error);
      const retryable = status === 429 || status === 500 || status === 503;
      if (!retryable || attempt === 5) mapSheetsError(error);
      await sleep(delay + Math.floor(Math.random() * 250));
      delay = Math.min(delay * 2, 8000);
    }
  }
  throw new AppError("Could not reach Google Sheets.", 500);
}

function columnLetter(count: number): string {
  return String.fromCharCode(64 + count);
}

function padTables(tables: SheetTables, previous: Record<SheetTab, number>): SheetTables {
  const padded = {
    Sessions: [],
    Players: [],
    Games: [],
    Scores: [],
  } as SheetTables;
  for (const tab of SHEET_TABS) {
    const rows = tables[tab].map((row) => [...row]);
    const width = SHEET_HEADERS[tab].length;
    while (rows.length < previous[tab]) {
      rows.push(Array.from({ length: width }, () => ""));
    }
    padded[tab] = rows;
  }
  return padded;
}

function tablesFromRanges(
  ranges: sheets_v4.Schema$ValueRange[] | undefined,
): SheetTables {
  const tables = {
    Sessions: [],
    Players: [],
    Games: [],
    Scores: [],
  } as SheetTables;
  for (const [index, tab] of SHEET_TABS.entries()) {
    tables[tab] = (ranges?.[index]?.values ?? []) as unknown[][];
  }
  return tables;
}

class GoogleSheetsClient implements SheetsClient {
  private schemaReady = false;
  private lastRowCounts: Record<SheetTab, number> = {
    Sessions: 1,
    Players: 1,
    Games: 1,
    Scores: 1,
  };

  constructor(
    private readonly spreadsheetId: string,
    private readonly api: sheets_v4.Sheets,
  ) {}

  async readBook(): Promise<ScoreBook> {
    await this.ensureSchema();
    const response = await withRetry(() =>
      this.api.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges: [...SHEET_TABS],
        valueRenderOption: "UNFORMATTED_VALUE",
      }),
    );
    const tables = tablesFromRanges(response.data.valueRanges);
    for (const tab of SHEET_TABS) {
      this.lastRowCounts[tab] = Math.max(tables[tab].length, 1);
    }
    return parseScoreBook(tables);
  }

  async writeBook(book: ScoreBook): Promise<void> {
    await this.ensureSchema();
    await this.refreshRowCounts();
    const tables = scoreBookTables(book);
    const padded = padTables(tables, this.lastRowCounts);
    await withRetry(() =>
      this.api.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption: "RAW",
          data: SHEET_TABS.map((tab) => ({
            range: `${tab}!A1`,
            majorDimension: "ROWS",
            values: padded[tab],
          })),
        },
      }),
    );

    const clearRanges = SHEET_TABS.flatMap((tab) => {
      const nextCount = tables[tab].length;
      const previous = this.lastRowCounts[tab];
      this.lastRowCounts[tab] = nextCount;
      if (previous <= nextCount) return [];
      const lastColumn = columnLetter(SHEET_HEADERS[tab].length);
      return [`${tab}!A${nextCount + 1}:${lastColumn}`];
    });

    if (clearRanges.length > 0) {
      await withRetry(() =>
        this.api.spreadsheets.values.batchClear({
          spreadsheetId: this.spreadsheetId,
          requestBody: { ranges: clearRanges },
        }),
      );
    }
  }

  private async refreshRowCounts(): Promise<void> {
    const response = await withRetry(() =>
      this.api.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges: [...SHEET_TABS],
        valueRenderOption: "UNFORMATTED_VALUE",
      }),
    );
    const tables = tablesFromRanges(response.data.valueRanges);
    for (const tab of SHEET_TABS) {
      this.lastRowCounts[tab] = Math.max(tables[tab].length, 1);
    }
  }

  private async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;

    const meta = await withRetry(() =>
      this.api.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
        fields: "sheets.properties",
      }),
    );
    const existing = new Set(
      (meta.data.sheets ?? [])
        .map((sheet) => sheet.properties?.title)
        .filter((title): title is string => Boolean(title)),
    );

    const missing = SHEET_TABS.filter((tab) => !existing.has(tab));
    if (missing.length > 0) {
      await withRetry(() =>
        this.api.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: missing.map((title) => ({
              addSheet: { properties: { title } },
            })),
          },
        }),
      );
    }

    const headerResponse = await withRetry(() =>
      this.api.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges: SHEET_TABS.map((tab) => `${tab}!1:1`),
        valueRenderOption: "UNFORMATTED_VALUE",
      }),
    );

    const headerWrites = SHEET_TABS.flatMap((tab, index) => {
      const row = (headerResponse.data.valueRanges?.[index]?.values?.[0] ?? []) as unknown[];
      const empty = row.every((cell) => String(cell ?? "").trim() === "");
      if (!empty) return [];
      return [
        {
          range: `${tab}!A1`,
          majorDimension: "ROWS" as const,
          values: [SHEET_HEADERS[tab]],
        },
      ];
    });

    if (headerWrites.length > 0) {
      await withRetry(() =>
        this.api.spreadsheets.values.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            valueInputOption: "RAW",
            data: headerWrites,
          },
        }),
      );
    }

    this.schemaReady = true;
  }
}

function createGoogleClient(): SheetsClient {
  const config = readSheetsConfig(process.env);
  if (!fs.existsSync(config.credentialsPath)) {
    throw new AppError(
      "Could not read the Google service account file at GOOGLE_APPLICATION_CREDENTIALS.",
      500,
    );
  }
  const auth = new google.auth.GoogleAuth({
    keyFile: config.credentialsPath,
    scopes: SCOPES,
  });

  return createSheetsClientFromApi(
    config.spreadsheetId,
    google.sheets({ version: "v4", auth }),
  );
}

export function createSheetsClientFromApi(
  spreadsheetId: string,
  api: sheets_v4.Sheets,
): SheetsClient {
  return new GoogleSheetsClient(spreadsheetId, api);
}

export function getSheetsClient(): SheetsClient {
  if (globalForSheets.rummySheetsTestClient) {
    return globalForSheets.rummySheetsTestClient;
  }
  if (!globalForSheets.rummySheets) {
    globalForSheets.rummySheets = createGoogleClient();
  }
  return globalForSheets.rummySheets;
}

export function resetSheetsClient() {
  globalForSheets.rummySheets = undefined;
  globalForSheets.rummySheetsWriteChain = undefined;
}

export function setSheetsClientForTests(client: SheetsClient | null) {
  globalForSheets.rummySheetsTestClient = client;
  resetSheetsClient();
}

export async function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalForSheets.rummySheetsWriteChain ?? Promise.resolve();
  let release: () => void = () => undefined;
  globalForSheets.rummySheetsWriteChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

export class MemorySheetsClient implements SheetsClient {
  book: ScoreBook;
  reads = 0;
  writes = 0;
  lastWriteInput: "RAW" | null = null;
  delayMs = 0;

  constructor(book: ScoreBook = emptyScoreBook()) {
    this.book = cloneScoreBook(book);
  }

  async readBook(): Promise<ScoreBook> {
    this.reads += 1;
    if (this.delayMs) await sleep(this.delayMs);
    return cloneScoreBook(this.book);
  }

  async writeBook(book: ScoreBook): Promise<void> {
    this.writes += 1;
    this.lastWriteInput = "RAW";
    if (this.delayMs) await sleep(this.delayMs);
    this.book = cloneScoreBook(book);
  }
}
