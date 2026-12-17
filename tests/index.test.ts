/**
 * maezato
 * https://github.com/paazmaya/maezato
 *
 * Clone all repositories of a given user or organization at GitHub,
 * by ordering them according to fork/contributing/mine
 *
 * Copyright (c) Juga Paazmaya <paazmaya@yahoo.com> (https://paazmaya.fi)
 * Licensed under the MIT license
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../lib/get-repos.ts", () => ({
  default: vi.fn(),
}));
vi.mock("../lib/clone-repo.ts", () => ({
  default: vi.fn(),
}));

import maezato, { handleRepos, parseJson } from "../index.ts";
import getRepos from "../lib/get-repos.ts";
import cloneRepo from "../lib/clone-repo.ts";

describe("index", () => {
  beforeEach(() => {
    vi.mocked(getRepos).mockReset();
    vi.mocked(cloneRepo).mockReset().mockResolvedValue(undefined);
  });

  it("several functions are exported", () => {
    expect(typeof maezato).toBe("function");
    expect(maezato.length).toBe(1);
    expect(typeof parseJson).toBe("function");
    expect(typeof handleRepos).toBe("function");
  });

  it("parseJson - parsing json", () => {
    const data = parseJson('{"text": "Success"}');
    expect(data).toEqual({ text: "Success" });
    expect(parseJson("-")).toBeUndefined();
  });

  // Mock console.error to verify error logging
  const mockConsoleError = () => {
    const originalConsoleError = console.error;
    const errorMessages: string[] = [];
    console.error = (message: string) => errorMessages.push(message);

    return {
      errorMessages,
      restore: () => {
        console.error = originalConsoleError;
      },
    };
  };

  it("parseJson - should parse valid JSON string", () => {
    const jsonString = '{"name": "John", "age": 30}';
    const expected = { name: "John", age: 30 };

    const result = parseJson(jsonString);

    expect(result).toEqual(expected);
  });

  it("parseJson - should return undefined for invalid JSON string", () => {
    const { errorMessages, restore } = mockConsoleError();
    const invalidJsonString = '{"name": "John", "age":}';

    const result = parseJson(invalidJsonString);

    expect(result).toBeUndefined();
    expect(errorMessages.some((msg) => msg.includes("Parsing JSON failed"))).toBe(true);

    restore();
  });

  it("parseJson - should return undefined for empty string", () => {
    const { errorMessages, restore } = mockConsoleError();
    const emptyString = "";

    const result = parseJson(emptyString);

    expect(result).toBeUndefined();
    expect(errorMessages.some((msg) => msg.includes("Parsing JSON failed"))).toBe(true);

    restore();
  });

  it("handleRepos filters archived repositories and clones the remainder", async () => {
    await handleRepos(
      [
        { name: "archived", archived: true },
        { name: "active", archived: false },
      ],
      {
        token: "",
        username: "test",
        cloneBaseDir: "repos",
      },
    );

    expect(cloneRepo).toHaveBeenCalledTimes(1);
    expect(vi.mocked(cloneRepo).mock.calls[0]?.[0].name).toBe("active");
  });

  it("handleRepos keeps archived repositories when requested", async () => {
    await handleRepos(
      [{ name: "archived", archived: true }],
      {
        token: "",
        username: "test",
        cloneBaseDir: "repos",
        includeArchived: true,
      },
    );

    expect(cloneRepo).toHaveBeenCalledOnce();
  });

  it("run logs successful completion", async () => {
    vi.mocked(getRepos).mockResolvedValue([]);

    await maezato({
      token: "",
      username: "test",
      cloneBaseDir: "repos",
      verbose: false,
    });
  });

  it("run reports failures with optional verbose details", async () => {
    const error = new Error("request failed");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getRepos).mockRejectedValue(error);

    await maezato({
      token: "",
      username: "test",
      cloneBaseDir: "repos",
      verbose: true,
    });

    expect(spy).toHaveBeenCalledWith(error);
    spy.mockRestore();
  });
});
