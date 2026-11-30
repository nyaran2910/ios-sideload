import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface XcodeAccountStatus {
  signedIn: boolean;
  reason?: string;
}

/**
 * Inspect Xcode's persisted Apple ID account list via `defaults`.
 * Returns `signedIn: false` when no Apple ID is configured in Xcode Settings -> Accounts.
 */
export async function checkXcodeAccountStatus(): Promise<XcodeAccountStatus> {
  try {
    const { stdout } = await execFileAsync("defaults", [
      "read",
      "com.apple.dt.Xcode",
      "DVTDeveloperAccountManagerAppleIDLists",
    ]);
    const prodMatch = stdout.match(/"IDE\.Identifiers\.Prod"\s*=\s*\(([\s\S]*?)\);/);
    const prodEntries = prodMatch?.[1]?.trim() ?? "";
    if (!prodEntries) {
      return {
        signedIn: false,
        reason: "No Apple ID signed in under Xcode → Settings → Accounts.",
      };
    }
    return { signedIn: true };
  } catch {
    return {
      signedIn: false,
      reason: "No Apple ID configured under Xcode → Settings → Accounts.",
    };
  }
}

export function isXcodeAuthError(text: string): boolean {
  return (
    text.includes("No Accounts: Add a new account in Accounts settings") ||
    text.includes("Xcode Apple ID not signed in") ||
    text.includes("Your session has expired") ||
    text.includes("Sign in with your Apple ID") ||
    text.includes("Sign in to your Apple Account")
  );
}

/**
 * Open Xcode directly to Settings -> Accounts so the user can sign in.
 * Opening the Accounts pane via System Events is best-effort if Accessibility is not granted.
 */
export async function openXcodeAccountsSettings(): Promise<boolean> {
  try {
    await execFileAsync("defaults", [
      "write",
      "com.apple.dt.Xcode",
      "IDELastViewedSettingsPane",
      "-string",
      "IDEKit.IDESettingsPane.Accounts",
    ]);
  } catch {
    // Best-effort preference write.
  }

  try {
    await execFileAsync("open", ["-a", "Xcode"]);
  } catch {
    return false;
  }

  const script = [
    'tell application "Xcode" to activate',
    "repeat 20 times",
    '  tell application "System Events"',
    '    if exists process "Xcode" then',
    '      tell process "Xcode"',
    '        if (count of menu bars) > 0 then exit repeat',
    "      end tell",
    "    end if",
    "  end tell",
    "  delay 0.25",
    "end repeat",
    'tell application "System Events"',
    '  tell process "Xcode"',
    '    keystroke "," using command down',
    "  end tell",
    "end tell",
  ].join("\n");

  try {
    await execFileAsync("osascript", ["-e", script]);
  } catch {
    // Accessibility permission may not be granted; Xcode itself is already activated.
  }

  return true;
}
