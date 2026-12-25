import { expect, test } from "vitest";
import { readSheetsConfig } from "@/lib/sheets-config";

test("readSheetsConfig requires the spreadsheet ID", () => {
  expect(() =>
    readSheetsConfig({
      GOOGLE_APPLICATION_CREDENTIALS: "/run/credentials/google-sa",
    }),
  ).toThrow(/GOOGLE_SHEETS_SPREADSHEET_ID/);
});

test("readSheetsConfig requires GOOGLE_APPLICATION_CREDENTIALS", () => {
  expect(() =>
    readSheetsConfig({
      GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-id",
    }),
  ).toThrow(/GOOGLE_APPLICATION_CREDENTIALS/);
});

test("readSheetsConfig reads the spreadsheet ID and service account file", () => {
  expect(
    readSheetsConfig({
      GOOGLE_SHEETS_SPREADSHEET_ID: " sheet-id ",
      GOOGLE_APPLICATION_CREDENTIALS: " /run/credentials/google-sa ",
    }),
  ).toEqual({
    spreadsheetId: "sheet-id",
    credentialsPath: "/run/credentials/google-sa",
  });
});
