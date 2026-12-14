import { expect, it } from "vitest";
import { buildCronFromPreset, computePresetNextRun, schedulePreset } from "./formatters";

it("previews the same time as the saved schedule, including midnight and the weekend", () => {
  const friday = new Date(2026, 11, 11, 23, 59, 0);
  for (const time of ["00:00", "00:30", "09:30", "23:59"]) {
    const [hour, minute] = time.split(":").map(Number);
    const next = computePresetNextRun("weekdays", time, "1", friday);
    expect(next).toEqual(new Date(2026, 11, 14, hour, minute));
    const cron = buildCronFromPreset("weekdays", time);
    expect(cron).toBe(`${minute} ${hour} * * 1-5`);
    expect(schedulePreset(cron)).toMatchObject({ freq: "weekdays", time });
  }
  expect(schedulePreset("0 0 * * 0")).toMatchObject({
    freq: "weekly",
    time: "00:00",
    weekday: "0",
  });
  expect(schedulePreset("0 */3 * * *").freq).toBe("custom");
});
