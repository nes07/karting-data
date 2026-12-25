import { describe, expect, it } from "vitest";
import { isStartTimeSchemaError } from "./races-schema";

describe("isStartTimeSchemaError", () => {
  it("detects PostgREST schema cache errors for start_time", () => {
    expect(
      isStartTimeSchemaError(
        "Could not find the 'start_time' column of 'races' in the schema cache"
      )
    ).toBe(true);
    expect(isStartTimeSchemaError("duplicate key value")).toBe(false);
  });
});
