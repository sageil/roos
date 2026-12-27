import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shouldExpireSession } from "../../src/client/appUtils";

describe("session expiry", () => {
  it("ends the session only for a 401 on the current non-empty bearer token", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 599 }),
        fc.string(),
        fc.string(),
        (status, requestToken, currentToken) => {
          const headers: Record<string, string> = requestToken === ""
            ? {}
            : { Authorization: `Bearer ${requestToken}` };
          const expected = status === 401 && currentToken !== "" && requestToken === currentToken;
          expect(shouldExpireSession(status, headers, currentToken)).toBe(expected);
        }
      ),
      {
        numRuns: 100,
        examples: [
          [401, "old-token", "new-token"],
          [401, "same", "same"],
          [401, "", "same"],
          [401, "same", ""],
          [200, "same", "same"],
          [403, "same", "same"],
          [401, "Bearer same", "same"]
        ]
      }
    );
  });

  it("reads the bearer token from a Headers instance and keeps the header name case-insensitive", () => {
    const headers = new Headers({ authorization: "Bearer current" });
    expect(shouldExpireSession(401, headers, "current")).toBe(true);
    expect(shouldExpireSession(401, headers, "other")).toBe(false);
    expect(shouldExpireSession(401, undefined, "current")).toBe(false);
  });
});
