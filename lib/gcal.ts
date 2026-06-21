// Real Google Calendar writer. Selected automatically when GOOGLE_REFRESH_TOKEN
// exists and DRY_RUN != 1; otherwise the engine uses DryRunWriter.
// Backoff on 403/429/5xx; 404 recreates from scratch (recovery via
// extendedProperties.matchId — never title-matching).

import { calendar as gcal, auth as gauth, type calendar_v3 } from "@googleapis/calendar";
import type { CalendarWriter, DesiredEvent } from "./engine";

export function hasGoogleCreds(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN,
  ) && process.env.DRY_RUN !== "1";
}

function client(): calendar_v3.Calendar {
  const oauth2 = new gauth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return gcal({ version: "v3", auth: oauth2 });
}

async function withBackoff<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e: any) {
      lastErr = e;
      const code = e?.code ?? e?.response?.status;
      if (code === 404) throw e; // handled by caller (recreate)
      if (code === 401) throw e; // token dead — alert path, no retry
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw lastErr;
}

export class GcalWriter implements CalendarWriter {
  private cal = client();

  async ensure(calendarId: string, googleEventId: string | null, e: DesiredEvent): Promise<string> {
    const requestBody: calendar_v3.Schema$Event = {
      summary: e.title,
      description: e.description,
      start: { dateTime: e.startUtc },
      end: { dateTime: e.endUtc },
      extendedProperties: { private: { matchId: e.matchId } },
      ...(e.colorId ? { colorId: e.colorId } : {}),
      ...(e.reminders
        ? { reminders: { useDefault: false, overrides: e.reminders.map((minutes) => ({ method: "popup", minutes })) } }
        : {}),
    };

    if (googleEventId) {
      try {
        await withBackoff(() =>
          this.cal.events.patch({ calendarId, eventId: googleEventId, requestBody }),
        );
        return googleEventId;
      } catch (err: any) {
        const code = err?.code ?? err?.response?.status;
        if (code !== 404) throw err;
        // fall through: event vanished — recreate
      }
    }
    const created = await withBackoff(() => this.cal.events.insert({ calendarId, requestBody }));
    return created.data.id!;
  }

  /** Delete an event (deselected pick). 404/410 are success — already gone. */
  async remove(calendarId: string, eventId: string): Promise<void> {
    try {
      await withBackoff(() => this.cal.events.delete({ calendarId, eventId }));
    } catch (e: unknown) {
      const code = (e as { code?: number; response?: { status?: number } })?.code ?? (e as { response?: { status?: number } })?.response?.status;
      if (code !== 404 && code !== 410) throw e;
    }
  }
}
