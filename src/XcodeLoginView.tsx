import { Action, ActionPanel, Detail, Icon, showToast, Toast, useNavigation } from "@raycast/api";
import { openXcodeAccountsSettings } from "./xcodeAccount";

interface XcodeLoginViewProps {
  reason?: string;
  onRetry: () => void;
}

export function XcodeLoginView({ reason, onRetry }: XcodeLoginViewProps) {
  const { pop } = useNavigation();

  async function handleOpenAccounts() {
    const opened = await openXcodeAccountsSettings();
    await showToast({
      style: opened ? Toast.Style.Success : Toast.Style.Failure,
      title: opened ? "Opened Xcode" : "Could Not Open Xcode",
      message: opened ? "Sign in under Settings → Accounts (⌘,)" : "Open Xcode manually and press ⌘,",
    });
  }

  function handleRetry() {
    pop();
    onRetry();
  }

  const markdown = [
    "# Xcode Apple ID Sign-In Required",
    "",
    reason || "Xcode reported no active Apple ID session for refreshing 7-day provisioning profiles.",
    "",
    "### Steps",
    "1. In **Xcode**, open **Settings → Accounts** (`⌘,`)",
    "2. Sign in with your Apple ID",
    "3. Return here and select **I've Signed In — Retry**",
  ].join("\n");

  return (
    <Detail
      navigationTitle="Xcode Account Sign-In"
      markdown={markdown}
      actions={
        <ActionPanel>
          <Action title="I've Signed In — Retry" icon={Icon.ArrowClockwise} onAction={handleRetry} />
          <Action title="Open Xcode Accounts Settings" icon={Icon.PersonCircle} onAction={handleOpenAccounts} />
          <Action title="Close" icon={Icon.XMarkCircle} onAction={pop} />
        </ActionPanel>
      }
    />
  );
}
