import {
  Action,
  ActionPanel,
  Form,
  Icon,
  open,
  openExtensionPreferences,
  showToast,
  Toast,
  useNavigation,
} from "@raycast/api";
import { useEffect, useState } from "react";
import {
  CONFIG_FILE_PATH,
  ensureConfigFileExists,
  formatProjectDirsMultiline,
  loadFileConfig,
  parseProjectDirsInput,
  saveFileConfig,
  type SideloadFileConfig,
} from "./config";
import { shortenHome } from "./env";

interface SettingsFormProps {
  onSaved?: () => void;
}

interface SettingsFormValues {
  projectDirs: string;
  pickedDirs: string[];
  teamId: string;
  deviceId: string;
}

export function SettingsForm({ onSaved }: SettingsFormProps) {
  const { pop } = useNavigation();
  const [loading, setLoading] = useState(true);
  const [fileConfig, setFileConfig] = useState<SideloadFileConfig>({});
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    let active = true;
    loadFileConfig()
      .then((loaded) => {
        if (!active) return;
        setFileConfig(loaded);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(values: SettingsFormValues) {
    const projectDirs = parseProjectDirsInput(values.projectDirs, values.pickedDirs);
    const updated = await saveFileConfig({
      projectDirs,
      teamId: values.teamId,
      deviceId: values.deviceId,
    });
    setFileConfig(updated);
    setFormKey((k) => k + 1);
    onSaved?.();
    await showToast({
      style: Toast.Style.Success,
      title: "Settings Saved",
      message: `${projectDirs.length} project${projectDirs.length === 1 ? "" : "s"} configured`,
    });
    if (onSaved) {
      pop();
    }
  }

  if (loading) {
    return <Form isLoading navigationTitle="Project Directories & Config" />;
  }

  return (
    <Form
      key={formKey}
      navigationTitle="Project Directories & Config"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Settings" icon={Icon.Check} onSubmit={handleSubmit} />
          <Action
            title="Open Config File"
            icon={Icon.Code}
            shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
            onAction={async () => {
              const path = await ensureConfigFileExists();
              await open(path);
            }}
          />
          <Action
            title="Open Extension Preferences"
            icon={Icon.Gear}
            onAction={openExtensionPreferences}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea
        id="projectDirs"
        title="Project Directories"
        placeholder={"~/Workspace/apps/MyApp\n~/Workspace/apps/AnotherApp"}
        defaultValue={formatProjectDirsMultiline(fileConfig.projectDirs)}
        info="One project folder path per line."
      />
      <Form.FilePicker
        id="pickedDirs"
        title="Add Folders"
        canChooseDirectories
        canChooseFiles={false}
        allowMultipleSelection
        info="Optional: pick folders from Finder to append on save."
      />
      <Form.Separator />
      <Form.TextField
        id="teamId"
        title="Apple Team ID"
        placeholder="ABCDE12345"
        defaultValue={fileConfig.teamId ?? ""}
      />
      <Form.TextField
        id="deviceId"
        title="Fallback Device UDID"
        placeholder="00000000-0000000000000000"
        defaultValue={fileConfig.deviceId ?? ""}
        info={`Saved to ${shortenHome(CONFIG_FILE_PATH)}`}
      />
    </Form>
  );
}
