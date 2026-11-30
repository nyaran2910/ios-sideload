import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { expandHome, shortenHome, splitPathList } from "./env";
import type { ExtensionSettings, RunMode } from "./types";

export const CONFIG_FILE_PATH = join(homedir(), ".config", "raycast", "ios-sideload.json");

export interface SideloadFileConfig {
  projectDirs?: string[] | string;
  teamId?: string;
  deviceId?: string;
  defaultMode?: RunMode;
  alwaysRenewProvisioning?: boolean;
  profileExpiryHours?: ExtensionSettings["profileExpiryHours"];
  launchAfterInstall?: boolean;
}

const VALID_MODES = new Set<RunMode>(["auto", "install", "build"]);
const VALID_EXPIRY = new Set<ExtensionSettings["profileExpiryHours"]>(["off", "0", "24", "48", "72"]);

export async function loadFileConfig(): Promise<SideloadFileConfig> {
  try {
    const raw = await readFile(CONFIG_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};

    const config: SideloadFileConfig = {};

    if (Array.isArray(parsed.projectDirs)) {
      config.projectDirs = parsed.projectDirs
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (typeof parsed.projectDirs === "string" && parsed.projectDirs.trim()) {
      config.projectDirs = parsed.projectDirs.trim();
    }

    if (typeof parsed.teamId === "string" && parsed.teamId.trim()) {
      config.teamId = parsed.teamId.trim();
    }

    if (typeof parsed.deviceId === "string" && parsed.deviceId.trim()) {
      config.deviceId = parsed.deviceId.trim();
    }

    if (typeof parsed.defaultMode === "string" && VALID_MODES.has(parsed.defaultMode as RunMode)) {
      config.defaultMode = parsed.defaultMode as RunMode;
    }

    if (
      typeof parsed.profileExpiryHours === "string" &&
      VALID_EXPIRY.has(parsed.profileExpiryHours as ExtensionSettings["profileExpiryHours"])
    ) {
      config.profileExpiryHours = parsed.profileExpiryHours as ExtensionSettings["profileExpiryHours"];
    }

    if (typeof parsed.alwaysRenewProvisioning === "boolean") {
      config.alwaysRenewProvisioning = parsed.alwaysRenewProvisioning;
    }

    if (typeof parsed.launchAfterInstall === "boolean") {
      config.launchAfterInstall = parsed.launchAfterInstall;
    }

    return config;
  } catch {
    return {};
  }
}

export async function ensureConfigFileExists(): Promise<string> {
  try {
    await readFile(CONFIG_FILE_PATH, "utf8");
    return CONFIG_FILE_PATH;
  } catch {
    await mkdir(dirname(CONFIG_FILE_PATH), { recursive: true });
    const template: SideloadFileConfig = {
      projectDirs: [],
      teamId: "",
      deviceId: "",
    };
    await writeFile(CONFIG_FILE_PATH, `${JSON.stringify(template, null, 2)}\n`, "utf8");
    return CONFIG_FILE_PATH;
  }
}

export async function saveFileConfig(patch: Partial<SideloadFileConfig>): Promise<SideloadFileConfig> {
  let existing: Record<string, unknown> = {};
  try {
    const raw = await readFile(CONFIG_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      existing = parsed as Record<string, unknown>;
    }
  } catch {
    // File does not exist or is invalid JSON; start fresh.
  }

  const next: Record<string, unknown> = { ...existing };
  if (patch.projectDirs !== undefined) {
    next.projectDirs = patch.projectDirs;
  }
  if (patch.teamId !== undefined) {
    next.teamId = patch.teamId.trim();
  }
  if (patch.deviceId !== undefined) {
    next.deviceId = patch.deviceId.trim();
  }
  if (patch.defaultMode !== undefined) {
    next.defaultMode = patch.defaultMode;
  }
  if (patch.alwaysRenewProvisioning !== undefined) {
    next.alwaysRenewProvisioning = patch.alwaysRenewProvisioning;
  }
  if (patch.profileExpiryHours !== undefined) {
    next.profileExpiryHours = patch.profileExpiryHours;
  }
  if (patch.launchAfterInstall !== undefined) {
    next.launchAfterInstall = patch.launchAfterInstall;
  }

  await mkdir(dirname(CONFIG_FILE_PATH), { recursive: true });
  await writeFile(CONFIG_FILE_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return loadFileConfig();
}

export function normalizeProjectDirsValue(value?: string[] | string): string {
  if (!value) return "";
  if (Array.isArray(value)) {
    return value.map((item) => item.trim()).filter(Boolean).join("\n");
  }
  return value.trim();
}

export function formatProjectDirsMultiline(value?: string[] | string): string {
  const dirs = Array.isArray(value)
    ? value.flatMap((entry) => splitPathList(entry))
    : splitPathList(value);
  return dirs.map((dir) => shortenHome(dir)).join("\n");
}

export function parseProjectDirsInput(rawText: string, pickedDirs: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const candidate of [...splitPathList(rawText), ...pickedDirs.map((p) => expandHome(p))]) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    result.push(shortenHome(candidate));
  }

  return result;
}
