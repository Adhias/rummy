import { AppError } from "@/lib/errors";

export type SheetsEnv = Record<string, string | undefined>;

export type SheetsConfig = {
  spreadsheetId: string;
  credentialsPath: string;
};

function trim(value: string | undefined): string {
  return value?.trim() ?? "";
}

export function readSheetsConfig(env: SheetsEnv): SheetsConfig {
  const spreadsheetId = trim(env["GOOGLE_SHEETS_SPREADSHEET_ID"]);
  if (!spreadsheetId) {
    throw new AppError(
      "Set GOOGLE_SHEETS_SPREADSHEET_ID on the server to the score spreadsheet ID.",
      500,
    );
  }

  const credentialsPath = trim(env["GOOGLE_APPLICATION_CREDENTIALS"]);
  if (!credentialsPath) {
    throw new AppError(
      "Set GOOGLE_APPLICATION_CREDENTIALS on the server to the Google service account JSON file.",
      500,
    );
  }

  return { spreadsheetId, credentialsPath };
}
