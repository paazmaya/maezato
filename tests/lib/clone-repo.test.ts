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

import path from "node:path";
import { execFileSync } from "node:child_process";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { describe, it, expect } from "vitest";
import cloneRepo from "../../lib/clone-repo.ts";
import {
  getRepositoryType,
  buildClonePath,
  buildGitCloneCommand,
  buildGitConfigCommands,
  buildExecOptions,
  handleExecCallback,
  executeGitClone,
  configureGitUser,
} from "../../lib/clone-repo.ts";

describe("clone-repo", () => {
  describe("getRepositoryType", () => {
    it('should return "templates" for template repositories', () => {
      const item = {
        template: true,
        fork: false,
        owner: "user",
      };
      const options = {
        username: "user",
      };

      const result = getRepositoryType(item, options);
      expect(result).toBe("templates");
    });

    it('should return "fork" for forked repositories', () => {
      const item = {
        template: false,
        fork: true,
        owner: "other-user",
      };
      const options = {
        username: "user",
      };

      const result = getRepositoryType(item, options);
      expect(result).toBe("fork");
    });

    it('should return "mine" for own repositories', () => {
      const item = {
        template: false,
        fork: false,
        owner: "user",
      };
      const options = {
        username: "user",
      };

      const result = getRepositoryType(item, options);
      expect(result).toBe("mine");
    });

    it('should return "contributing" for repositories of other users', () => {
      const item = {
        template: false,
        fork: false,
        owner: "other-user",
      };
      const options = {
        username: "user",
      };

      const result = getRepositoryType(item, options);
      expect(result).toBe("contributing");
    });

    it("should prioritize template over fork", () => {
      const item = {
        template: true,
        fork: true,
        owner: "user",
      };
      const options = {
        username: "user",
      };

      const result = getRepositoryType(item, options);
      expect(result).toBe("templates");
    });
  });

  describe("buildClonePath", () => {
    it("should build path with username", () => {
      const type = "mine";
      const options = {
        omitUsername: false,
        username: "testuser",
        cloneBaseDir: "/base/dir",
      };

      const result = buildClonePath(type, options);
      const expected = path.join("/base/dir", "testuser", "mine");

      expect(result).toBe(expected);
    });

    it("should build path without username when omitUsername is true", () => {
      const type = "fork";
      const options = {
        omitUsername: true,
        username: "testuser",
        cloneBaseDir: "/base/dir",
      };

      const result = buildClonePath(type, options);
      const expected = path.join("/base/dir", "fork");

      expect(result).toBe(expected);
    });

    it("should build path for templates type", () => {
      const type = "templates";
      const options = {
        omitUsername: false,
        username: "testuser",
        cloneBaseDir: "/home/user",
      };

      const result = buildClonePath(type, options);
      const expected = path.join("/home/user", "testuser", "templates");

      expect(result).toBe(expected);
    });

    it("should build path for contributing type", () => {
      const type = "contributing";
      const options = {
        omitUsername: false,
        username: "testuser",
        cloneBaseDir: "/repos",
      };

      const result = buildClonePath(type, options);
      const expected = path.join("/repos", "testuser", "contributing");

      expect(result).toBe(expected);
    });
  });

  describe("buildGitCloneCommand", () => {
    it("should construct argument list with SSH URL and core.longpaths enabled", () => {
      const sshUrl = "git@github.com:user/repo.git";
      const result = buildGitCloneCommand(sshUrl);

      expect(result).toEqual(["clone", "-c", "core.longpaths=true", "--", sshUrl]);
    });

    it("should keep shell metacharacters inside one argument", () => {
      const sshUrl = "repo.git; touch /tmp/maezato-pwned";

      expect(buildGitCloneCommand(sshUrl)).toEqual([
        "clone",
        "-c",
        "core.longpaths=true",
        "--",
        sshUrl,
      ]);
    });
  });

  describe("buildGitConfigCommands", () => {
    it("should return no commands when neither gitUserName nor gitUserEmail is set", () => {
      expect(
        buildGitConfigCommands({
          token: "",
          username: "test",
          cloneBaseDir: "/tmp",
        }),
      ).toEqual([]);
    });

    it("should trim values and ignore blank strings", () => {
      expect(
        buildGitConfigCommands({
          token: "",
          username: "test",
          cloneBaseDir: "/tmp",
          gitUserName: "  Ada Lovelace  ",
          gitUserEmail: "   ",
        }),
      ).toEqual([["config", "--local", "--", "user.name", "Ada Lovelace"]]);
    });

    it("should build commands for both user.name and user.email", () => {
      expect(
        buildGitConfigCommands({
          token: "",
          username: "test",
          cloneBaseDir: "/tmp",
          gitUserName: "Ada Lovelace",
          gitUserEmail: "ada@example.test",
        }),
      ).toEqual([
        ["config", "--local", "--", "user.name", "Ada Lovelace"],
        ["config", "--local", "--", "user.email", "ada@example.test"],
      ]);
    });
  });

  describe("buildExecOptions", () => {
    it("should create options with correct properties", () => {
      const clonePath = "/path/to/clone";
      const result = buildExecOptions(clonePath);

      expect(result.cwd).toBe(clonePath);
      expect(result.env).toBe(process.env);
      expect(result.encoding).toBe("utf8");
      expect(result.cwd && result.env && result.encoding).toBeTruthy();
    });
  });

  describe("handleExecCallback", () => {
    it("should fulfill on success", () => {
      let fulfilled = false;
      const fulfill = () => {
        fulfilled = true;
      };
      const reject = () => {};

      handleExecCallback(null, "", "", "git@test.git", fulfill, reject);

      expect(fulfilled).toBe(true);
    });

    it("should reject on error not about existing directory", () => {
      let rejected = false;
      const fulfill = () => {};
      const reject = () => {
        rejected = true;
      };

      const error = new Error("Some git error");
      handleExecCallback(
        error,
        "",
        "fatal: unable to create directory",
        "git@test.git",
        fulfill,
        reject,
      );

      expect(rejected).toBe(true);
    });

    it("should reject on already exists error", () => {
      let rejected = false;
      const fulfill = () => {};
      const reject = () => {
        rejected = true;
      };

      const error = new Error("Directory exists");
      handleExecCallback(
        error,
        "",
        "already exists and is not an empty directory",
        "git@test.git",
        fulfill,
        reject,
      );

      expect(rejected).toBe(true);
    });
  });

  describe("clone failure handling", () => {
    it("does not execute shell syntax from a repository URL", async () => {
      const directory = await mkdtemp(path.join(process.cwd(), ".test-tmp-clone-"));
      const marker = path.join(directory, "shell-executed");
      const options = {
        token: "",
        username: "test",
        cloneBaseDir: directory,
        verbose: false,
      };

      await expect(
        executeGitClone(`missing; touch ${marker}`, directory, options),
      ).rejects.toBeTruthy();
      await expect(access(marker)).rejects.toBeTruthy();
      await rm(directory, { recursive: true, force: true });
    });

    it("propagates clone errors from cloneRepo", async () => {
      const directory = await mkdtemp(path.join(process.cwd(), ".test-tmp-clone-"));
      const options = {
        token: "",
        username: "test",
        cloneBaseDir: directory,
        verbose: true,
      };
      const progress = {
        tick: () => {},
        render: () => {},
      };

      await expect(
        cloneRepo(
          {
            ssh_url: `file://${path.join(directory, "missing-repository")}`,
          },
          progress,
          options,
        ),
      ).rejects.toBeTruthy();
      await rm(directory, { recursive: true, force: true });
    });
  });

  describe("successful clone handling", () => {
    const createSourceRepository = async () => {
      const directory = await mkdtemp(path.join(process.cwd(), ".test-tmp-clone-"));
      const source = path.join(directory, "source");
      const destination = path.join(directory, "destination");
      await mkdir(source);
      await mkdir(destination);
      execFileSync("git", ["init", "-q", source]);
      return { directory, destination, source };
    };

    it("executes git clone and reports verbose output", async () => {
      const { directory, destination, source } = await createSourceRepository();

      try {
        await executeGitClone(`file://${source}`, destination, {
          token: "",
          username: "test",
          cloneBaseDir: directory,
          verbose: true,
        });
        await expect(access(path.join(destination, "source", ".git"))).resolves.toBeUndefined();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });

    it("clones a fork, updates progress, and adds its upstream remote", async () => {
      const { directory, source } = await createSourceRepository();
      const options = {
        token: "",
        username: "test",
        cloneBaseDir: directory,
        verbose: false,
      };
      const progress = {
        ticks: 0,
        tick() {
          this.ticks++;
        },
        render: () => {},
      };

      try {
        await cloneRepo(
          {
            name: "source",
            owner: "owner",
            fork: true,
            ssh_url: `file://${source}`,
            parent: { ssh_url: "https://example.test/upstream/source.git" },
          },
          progress,
          options,
        );
        expect(progress.ticks).toBe(2);
        await expect(
          access(path.join(directory, "test", "fork", "source", ".git")),
        ).resolves.toBeUndefined();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });

    it("configures local git user.name and user.email after cloning", async () => {
      const { directory, source } = await createSourceRepository();
      const options = {
        token: "",
        username: "test",
        cloneBaseDir: directory,
        verbose: true,
        gitUserName: "Ada Lovelace",
        gitUserEmail: "ada@example.test",
      };
      const progress = {
        tick: () => {},
        render: () => {},
      };

      try {
        await cloneRepo(
          {
            name: "source",
            owner: "test",
            ssh_url: `file://${source}`,
          },
          progress,
          options,
        );
        const clonedPath = path.join(directory, "test", "mine", "source");
        expect(
          execFileSync("git", ["config", "--local", "user.name"], {
            cwd: clonedPath,
            encoding: "utf8",
          }).trim(),
        ).toBe("Ada Lovelace");
        expect(
          execFileSync("git", ["config", "--local", "user.email"], {
            cwd: clonedPath,
            encoding: "utf8",
          }).trim(),
        ).toBe("ada@example.test");
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });

    it("configureGitUser is a no-op when no git user options are provided", async () => {
      await expect(
        configureGitUser("/nonexistent/path", {
          token: "",
          username: "test",
          cloneBaseDir: "/tmp",
        }),
      ).resolves.toBeUndefined();
    });

    it("configureGitUser rejects when git config fails", async () => {
      const missingDir = path.join(process.cwd(), ".test-tmp-config-nonexistent", "repo");

      await expect(
        configureGitUser(missingDir, {
          token: "",
          username: "test",
          cloneBaseDir: missingDir,
          gitUserName: "Ada Lovelace",
        }),
      ).rejects.toBeTruthy();
    });

    it("configures git user using basename of ssh_url when item.name is omitted", async () => {
      const { directory, source } = await createSourceRepository();
      const options = {
        token: "",
        username: "test",
        cloneBaseDir: directory,
        verbose: false,
        gitUserEmail: "bot@example.test",
      };
      const progress = {
        tick: () => {},
        render: () => {},
      };

      try {
        await cloneRepo(
          {
            owner: "test",
            ssh_url: `file://${source}`,
          },
          progress,
          options,
        );
        const clonedPath = path.join(directory, "test", "mine", "source");
        expect(
          execFileSync("git", ["config", "--local", "user.email"], {
            cwd: clonedPath,
            encoding: "utf8",
          }).trim(),
        ).toBe("bot@example.test");
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  });
});
