import { expect, test } from "vitest";
import { readDemoSeriesResult } from "./demo-series.js";

const row = { id: 21, title: "Test", year: 2020, monitored: false };

test("copy only safe shared series fields and accept an empty result", () => {
  expect(
    readDemoSeriesResult({
      series: [{ ...row, seasons: [{ seasonNumber: 1 }] }],
      field: "not part of result",
    }),
  ).toEqual({ series: [row] });
  expect(readDemoSeriesResult({ series: [] })).toEqual({ series: [] });
});

test("reject malformed, ambiguous or oversized demo responses", () => {
  for (const payload of [
    null,
    {},
    { series: "bad" },
    { series: Array(21).fill(row) },
    { series: [row, row] },
    { series: [null] },
    { series: [{}] },
    { series: [{ ...row, id: -1 }] },
    { series: [{ ...row, id: "1" }] },
    { series: [{ ...row, title: " " }] },
    { series: [{ ...row, title: "X".repeat(161) }] },
    { series: [{ ...row, title: 10 }] },
    { series: [{ ...row, year: "2020" }] },
    { series: [{ ...row, year: 1800 }] },
    { series: [{ ...row, year: 2201 }] },
    { series: [{ ...row, year: 2020.5 }] },
    { series: [{ ...row, monitored: 0 }] },
  ])
    expect(readDemoSeriesResult(payload)).toBeNull();
});
