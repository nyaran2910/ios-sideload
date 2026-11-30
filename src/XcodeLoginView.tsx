import { Action, ActionPanel, Detail, Icon, showToast, Toast, useNavigation } from "@raycast/api";
import { useState } from "react";
import { checkXcodeAccountStatus, openXcodeAccountsSettings } from "./xcodeAccount";

interface XcodeLoginViewProps {
  reason?: string;
  onSignedIn: () => void;
}

export function XcodeLoginView({ reason, onSignedIn }: XcodeLoginViewProps) {
  const { pop } = useNavigation();
  const [checking, setChecking] = useState(false);

  async function handleOpenAccounts() {
    const opened = await openXcodeAccountsSettings();
    await showToast({
      style: opened ? Toast.Style.Success : Toast.Style.Failure,
      title: opened ? "Opened Xcode" : "Could Not Open Xcode",
      message: opened ? "Sign in under Settings → Accounts (⌘,)" : "Open Xcode manually and press ⌘,",
    });
  }

  async function handleVerify() {
    setChecking(true);
    try {
      const status = await checkXcodeAccountStatus();
      if (status.signedIn) {
        onSignedIn();
        pop();
        await showToast({ style: Toast.Style.Success, title: "Xcode Account Detected" });
      } else {
        await showToast({
          style: Toast.Style.Failure,
          title: "Still Not Signed In",
          message: "Sign in under Xcode → Settings → Accounts, then retry.",
        });
      }
    } finally {
      setChecking(false);
    }
  }

  const markdown = [
    "# Xcode Apple ID Sign-In Required",
    "",
    reason || "Xcode has no active Apple ID session for refreshing 7-day provisioning profiles.",
    "",
    "### Steps",
    "1. In **Xcode**, open **Settings → Accounts** (`⌘,`)",
    "2. Sign in with your Apple ID",
    "3. Return here and select **I've Signed In — Retry**",
  ].join("\n");

  return (
    <Detail
      isLoading={checking}
      navigationTitle="Xcode Account Sign-In"
      markdown={markdown}
      actions={
        <ActionPanel>
          <Action title="I've Signed In — Retry" icon={Icon.ArrowClockwise} onAction={handleVerify} />
          <Action title="Open Xcode Accounts Settings" icon={Icon.PersonCircle} onAction={handleOpenAccounts} />
          <Action title="Close" icon={Icon.XMarkCircle} onAction={pop} />
        </ActionPanel>
      }
    />
  );
}
