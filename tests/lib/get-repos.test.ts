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

import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";

// Mock @octokit/graphql before importing the module
const fixturePayload = fs.readFileSync(
  new URL("../fixtures/users-paazmaya-repos.json", import.meta.url),
  "utf8",
);
const fixtureResponse = JSON.parse(fixturePayload);

vi.mock("@octokit/graphql", () => ({
  graphql: vi.fn().mockImplementation(({ headers, nextCursor }) => {
    const authHeader = headers?.authorization || "";

    if (authHeader.includes("bearer valid-token")) {
      return Promise.resolve(fixtureResponse);
    } else if (authHeader.includes("bearer paged-token")) {
      const page = nextCursor === "page-3" ? "third" : nextCursor ? "second" : "first";
      const response = {
        user: {
          repositories: {
            nodes: [
              {
                nameWithOwner: `owner/${page}`,
                sshUrl: "git@example.test:owner/repo.git",
                isFork: false,
                isTemplate: false,
              },
            ],
            pageInfo: {
              hasNextPage: page !== "third",
              endCursor: page === "first" ? "page-2" : "page-3",
            },
            totalCount: 2,
          },
        },
      };
      return Promise.resolve(response);
    } else if (authHeader.includes("bearer paged-empty-token")) {
      return Promise.resolve(
        nextCursor
          ? {}
          : {
              user: {
                repositories: {
                  nodes: [],
                  pageInfo: { hasNextPage: true, endCursor: "page-2" },
                  totalCount: 0,
                },
              },
            },
      );
    } else if (authHeader.includes("bearer organization-token")) {
      return Promise.resolve({
        organization: fixtureResponse.user,
      });
    } else if (authHeader.includes("bearer empty-token")) {
      return Promise.resolve({});
    } else if (authHeader.includes("bearer invalid-token")) {
      return Promise.reject(new Error("Bad credentials"));
    }

    return Promise.reject(new Error("Bad credentials"));
  }),
}));

import getRepos, { performRequest, handleList } from "../../lib/get-repos.ts";
import literals from "../../lib/literals.ts";

describe("get-repos", () => {
  it("exposes function", () => {
    expect(typeof getRepos).toBe("function");
    expect(getRepos.length).toBe(1);
  });

  it("performRequest - valid request", async () => {
    const options = {
      username: "testuser",
      token: "valid-token",
      query: literals.QUERY_USER_REPOS,
    };
    const response = await performRequest(options);
    expect(response.nodes.length).toBe(38);

    expect(response.nodes[0]).toEqual({
      nameWithOwner: "paazmaya/renshuu.paazmaya.fi",
      sshUrl: "git@github.com:paazmaya/renshuu.paazmaya.fi.git",
      isFork: false,
      parent: null,
      isTemplate: false,
    });
  });

  it("performRequest - invalid token", async () => {
    const options = {
      username: "testuser",
      token: "invalid-token",
      query: literals.QUERY_USER_REPOS,
    };

    try {
      await performRequest(options);
      expect.fail("Should throw an error for invalid token");
    } catch (err) {
      expect(err.message).toBe("Bad credentials");
    }
  });

  it("performRequest returns an empty response", async () => {
    const response = await performRequest({
      username: "testuser",
      token: "empty-token",
      query: literals.QUERY_USER_REPOS,
    });

    expect(response).toEqual({
      nodes: [],
      pageInfo: { hasNextPage: false, endCursor: "" },
      totalCount: 0,
    });
  });

  it("handleList - transform repository list", () => {
    const list = [
      {
        nameWithOwner: "owner/repo1",
        isFork: false,
        isTemplate: false,
        sshUrl: "ssh://repo1",
        parent: null,
      },
      {
        nameWithOwner: "owner/repo2",
        isFork: true,
        isTemplate: false,
        sshUrl: "ssh://repo2",
        parent: {
          sshUrl: "ssh://parent-repo2",
        },
      },
    ];

    const result = handleList(list);

    expect(result).toEqual([
      {
        fork: false,
        template: false,
        owner: "owner",
        name: "repo1",
        ssh_url: "ssh://repo1",
        parent: {
          ssh_url: null,
        },
      },
      {
        fork: true,
        template: false,
        owner: "owner",
        name: "repo2",
        ssh_url: "ssh://repo2",
        parent: {
          ssh_url: "ssh://parent-repo2",
        },
      },
    ]);
  });

  it("getRepos - fetch repositories", async () => {
    const options = {
      username: "testuser",
      token: "valid-token",
      verbose: false,
    };
    const result = await getRepos(options);

    expect(result[0]).toEqual({
      fork: false,
      template: false,
      owner: "paazmaya",
      name: "renshuu.paazmaya.fi",
      ssh_url: "git@github.com:paazmaya/renshuu.paazmaya.fi.git",
      parent: {
        ssh_url: null,
      },
    });
  });

  it("getRepos - verbose output", async () => {
    const options = {
      username: "testuser",
      token: "valid-token",
      verbose: true,
    };

    const originalLog = console.log;
    let logOutput = "";
    console.log = (message) => {
      logOutput += message;
    };

    try {
      await getRepos(options);
      expect(logOutput).toContain('Fetching information on user repositories for "testuser"');
    } finally {
      console.log = originalLog;
    }
  });

  it("getRepos - organization repositories with @ prefix", async () => {
    const options = {
      username: "@testorg",
      token: "valid-token",
      verbose: false,
    };
    const result = await getRepos(options);

    expect(options.username).toBe("testorg");
    expect(result[0].owner).toBe("paazmaya");
  });

  it("getRepos - initializes query if not provided", async () => {
    const options = {
      username: "testuser",
      token: "valid-token",
      verbose: false,
    };

    try {
      await getRepos(options);
      expect(options.query).toBeTruthy();
    } catch {
      expect.fail("Should not throw an error");
    }
  });

  it("getRepos follows every pagination cursor", async () => {
    const result = await getRepos({
      username: "testuser",
      token: "paged-token",
    });

    expect(result.map((item) => item.name)).toEqual(["first", "second", "third"]);
  });

  it("stops pagination when a later response has no repository set", async () => {
    const result = await getRepos({
      username: "testuser",
      token: "paged-empty-token",
    });

    expect(result).toEqual([]);
  });

  it("getRepos reads organization-shaped responses", async () => {
    const result = await getRepos({
      username: "testorg",
      token: "organization-token",
    });

    expect(result).toHaveLength(38);
  });
});
