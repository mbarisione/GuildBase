import { AppError } from "../../../shared/domain/app-error.ts";
import { readJsonObject } from "../../../shared/http/body.ts";
import { MAX_REQUEST_CHARS } from "../domain/constants.ts";
import { REQUEST_INVALID, REQUEST_TOO_LARGE } from "../../../shared/domain/messages.ts";

export async function readAccountBody(request: Request): Promise<Record<string, unknown>> {
  const invalid = new AppError(400, REQUEST_INVALID);
  try {
    return await readJsonObject(request, {
      maxChars: MAX_REQUEST_CHARS,
      tooLarge: new AppError(413, REQUEST_TOO_LARGE),
      invalid,
    });
  } catch {
    throw invalid;
  }
}
