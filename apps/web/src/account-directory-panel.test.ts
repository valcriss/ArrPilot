import { expect, test } from "vitest";
import { parseAccountDirectory } from "./account-directory-panel";
const row = {
  email: "admin@fixture.invalid",
  role: "administrator",
  builtinRole: true,
  active: true,
  mfa: "confirmed",
  self: true,
};
test("valid directory parses only exact fields and expected page", () => {
  const directory = { page: 1, total: 1, items: [row] };
  expect(parseAccountDirectory(directory, 1)).toEqual(directory);
  expect(parseAccountDirectory({ page: 2, total: 1, items: [] }, 2)).toEqual({
    page: 2,
    total: 1,
    items: [],
  });
});
test.each([
  { page: 2, total: 1, items: [row] },
  { page: 1, total: 2, items: [row] },
  { page: 1, total: 2, items: [row, row] },
  { page: 1, total: 1, items: [{ ...row, passwordHash: "fixture" }] },
  { page: 1, total: 1, items: [{ ...row, email: "bad@@fixture.invalid" }] },
  { page: 1, total: 1, items: [{ ...row, mfa: "unknown" }] },
  { page: 1, total: 1, items: [{ ...row, active: 1 }] },
])(
  "invalid or unexpectedly sensitive directory response is rejected",
  (value) => expect(() => parseAccountDirectory(value, 1)).toThrow(),
);
