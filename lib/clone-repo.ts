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
import { execFile } from "node:child_process";

import { mkdirp } from "mkdirp";

import addRemote from "./add-remote.ts";

export interface Options {
  token: string;
  verbose?: boolean;
  omitUsername?: boolean;
  includeArchived?: boolean;
  gitUserName?: string;
  gitUserEmail?: string;
  username: string;
  cloneBaseDir: string;
}

export interface RepositoryItem {
  archived?: boolean;
  fork?: boolean;
  template?: boolean;
  owner?: string;
  name?: string;
  ssh_url?: string;
  parent?: {
    ssh_url?: string | null;
  };
}

export interface ProgressBar {
  tick: () => void;
  render: () => void;
}

/**
 * Determine repository type based on its properties
 *
 * @param item Repository item
 * @param options Options containing username
 * @returns Repository type: templates, fork, mine, or contributing
 */
const getRepositoryType = (item: RepositoryItem, options: Options): string => {
  if (item.template) {
    return "templates";
  }
  if (item.fork) {
    return "fork";
  }
  if (item.owner === options.username) {
    return "mine";
  }

  return "contributing";
};

/**
 * Build the clone path for the repository
 *
 * @param type Repository type
 * @param options Options for building path
 * @returns The full clone path
 */
const buildClonePath = (type: string, options: Options): string => {
  return options.omitUsername
    ? path.join(options.cloneBaseDir, type)
    : path.join(options.cloneBaseDir, options.username, type);
};

/**
 * Build git clone arguments.
 *
 * @param sshUrl SSH URL of the repository
 * @returns Arguments passed directly to the git executable
 */
const buildGitCloneCommand = (sshUrl: string): string[] => {
  return ["clone", "-c", "core.longpaths=true", "--", sshUrl];
};

/**
 * Build exec options for running git clone
 *
 * @param clonePath Path where to clone
 * @returns Exec options
 */
const buildExecOptions = (
  clonePath: string,
): { cwd: string; env: NodeJS.ProcessEnv; encoding: BufferEncoding } => {
  return {
    cwd: clonePath,
    env: process.env,
    encoding: "utf8",
  };
};

/**
 * Handle exec callback for git clone
 *
 * @param error Error object if command failed
 * @param stdout Standard output
 * @param stderr Standard error output
 * @param sshUrl SSH URL for error message
 * @param fulfill Promise fulfill function
 * @param reject Promise reject function
 */
const handleExecCallback = (
  error: Error | null,
  _stdout: string,
  _stderr: string,
  sshUrl: string,
  fulfill: (value?: void) => void,
  reject: (reason?: unknown) => void,
): void => {
  if (error) {
    console.error(`Failed to clone "${sshUrl}"`);
    reject(error);
    return;
  }
  fulfill();
};

/**
 * Execute git clone command in the specified directory
 *
 * @param sshUrl SSH URL of the repository
 * @param clonePath Path where to clone
 * @param options Options for execution
 * @returns Promise that resolves when clone completes
 */
const executeGitClone = (sshUrl: string, clonePath: string, options: Options): Promise<void> => {
  const args = buildGitCloneCommand(sshUrl);
  const opts = buildExecOptions(clonePath);

  if (options.verbose) {
    console.log(`Cloning repository ${sshUrl}`);
  }

  return new Promise((fulfill, reject) => {
    // The CLI intentionally uses its user's git installation; arguments bypass the shell.
    execFile("git", args, opts, (error: Error | null, stdout: string, stderr: string) => {
      // NOSONAR
      handleExecCallback(error, stdout, stderr, sshUrl, fulfill, reject);
    });
  });
};

/**
 * Build git config arguments for repository-local user.name and user.email.
 *
 * @param options Options containing optional git user identity
 * @returns Array of git argument lists
 */
const buildGitConfigCommands = (options: Options): string[][] => {
  const commands: string[][] = [];
  const userName = options.gitUserName?.trim();
  const userEmail = options.gitUserEmail?.trim();

  if (userName) {
    commands.push(["config", "--local", "--", "user.name", userName]);
  }
  if (userEmail) {
    commands.push(["config", "--local", "--", "user.email", userEmail]);
  }

  return commands;
};

/**
 * Configure local git user.name and/or user.email inside a cloned repository.
 *
 * @param repoPath Path to the cloned repository
 * @param options Options containing optional git user identity
 * @returns Promise that resolves once all configured values are applied
 */
const configureGitUser = async (repoPath: string, options: Options): Promise<void> => {
  const commands = buildGitConfigCommands(options);
  if (commands.length === 0) {
    return;
  }

  const opts = buildExecOptions(repoPath);

  for (const args of commands) {
    if (options.verbose) {
      console.log(`Setting git ${args[3]} in "${repoPath}"`);
    }

    await new Promise<void>((fulfill, reject) => {
      execFile("git", args, opts, (error: Error | null) => {
        if (error) {
          console.error(`Failed to set git ${args[3]} in "${repoPath}"`);
          reject(error);
          return;
        }
        fulfill();
      });
    });
  }
};

/**
 * Determine the directory name created by git clone.
 *
 * @param item Repository item
 * @returns Directory name inside clonePath
 */
const getRepoDirName = (item: RepositoryItem): string => {
  return item.name || path.basename(item.ssh_url || "", ".git");
};

/**
 * Add upstream remote for fork repositories
 *
 * @param data Repository data
 * @param clonePath Path where repository was cloned
 * @param options Options for execution
 * @returns Promise that resolves when remote is added
 */
const handleForkRemote = (
  data: RepositoryItem,
  clonePath: string,
  options: Options,
): Promise<void> => {
  const forkPath = path.join(clonePath, data.name || "");

  return addRemote(data, forkPath, "upstream", data.parent?.ssh_url || "", options).then(() => {
    // Ignore the returned item, we just need the promise to resolve
  });
};

/**
 * Clone a repository
 *
 * @param item Meta data for the given repository
 * @param progressBar Instance of Progress bar
 * @param options Options for cloning
 * @returns Promise that resolves when git has cloned
 */
const cloneRepo = (
  item: RepositoryItem,
  progressBar: ProgressBar,
  options: Options,
): Promise<void> => {
  const type = getRepositoryType(item, options);
  const clonePath = buildClonePath(type, options);

  mkdirp.sync(clonePath);

  return executeGitClone(item.ssh_url || "", clonePath, options)
    .then(() => {
      const repoPath = path.join(clonePath, getRepoDirName(item));
      return configureGitUser(repoPath, options);
    })
    .then(() => {
      if (!options.verbose) {
        progressBar.tick();
        progressBar.render();
      }

      if (item.fork) {
        return handleForkRemote(item, clonePath, options);
      }
    })
    .then(() => {
      if (!options.verbose) {
        progressBar.tick();
        progressBar.render();
      }
    })
    .catch((error) => {
      console.error(error);
      throw error;
    });
};

export default cloneRepo;
export {
  getRepositoryType,
  buildClonePath,
  buildGitCloneCommand,
  buildGitConfigCommands,
  buildExecOptions,
  handleExecCallback,
  executeGitClone,
  configureGitUser,
  handleForkRemote,
};
