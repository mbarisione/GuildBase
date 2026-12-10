import { DeliveryProblem } from "./delivery-problem.ts";
import { DEFAULT_APP_URL } from "./constants.ts";

export interface AnnouncementUrlSettings {
  readonly TEST_APP_URL?: string | undefined;
  readonly APP_URL?: string | undefined;
  readonly GUILDBASE_ENV?: string | undefined;
}

export function announcementApp(settings: AnnouncementUrlSettings): string {
  const value =
    settings.TEST_APP_URL || settings.APP_URL || (settings.GUILDBASE_ENV === "test" ? null : DEFAULT_APP_URL);
  try {
    const url = new URL(value as string);
    if (
      url.protocol !== "https:" ||
      url.pathname !== "/app/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      (settings.GUILDBASE_ENV === "test" && url.origin === new URL(DEFAULT_APP_URL).origin)
    )
      throw Error();
    return url.href;
  } catch {
    throw new DeliveryProblem("app_not_configured");
  }
}
