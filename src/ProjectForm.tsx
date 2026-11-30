import { Action, ActionPanel, Form, Icon, showToast, Toast, useNavigation } from "@raycast/api";
import { shortenHome } from "./env";
import { clearProjectOverride, saveProjectOverride } from "./storage";
import type { DetectedProject, ProjectOverride, RunMode } from "./types";

interface ProjectFormProps {
  project: DetectedProject;
  override?: ProjectOverride;
  onSaved: () => void;
}

interface FormValues {
  enabled: boolean;
  mode: RunMode | "inherit";
  name: string;
  appPath: string;
  buildCommand: string;
  installCommand: string;
  sourcePaths: string;
  bundleId: string;
}

export function ProjectForm({ project, override, onSaved }: ProjectFormProps) {
  const { pop } = useNavigation();

  async function handleSubmit(values: FormValues) {
    await saveProjectOverride({
      dir: project.dir,
      enabled: values.enabled,
      mode: values.mode,
      name: values.name.trim() || undefined,
      appPath: values.appPath.trim() || undefined,
      buildCommand: values.buildCommand.trim() || undefined,
      installCommand: values.installCommand.trim() || undefined,
      sourcePaths: values.sourcePaths.trim() || undefined,
      bundleId: values.bundleId.trim() || undefined,
    });
    onSaved();
    pop();
    await showToast({ style: Toast.Style.Success, title: `Saved ${values.name.trim() || project.name}` });
  }

  async function handleReset() {
    await clearProjectOverride(project.dir);
    onSaved();
    pop();
    await showToast({ style: Toast.Style.Success, title: `Reset ${project.name}` });
  }

  return (
    <Form
      navigationTitle={project.name}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save" icon={Icon.Check} onSubmit={handleSubmit} />
          <Action title="Reset to Defaults" icon={Icon.RotateAntiClockwise} onAction={handleReset} />
        </ActionPanel>
      }
    >
      <Form.Description title="Directory" text={shortenHome(project.dir)} />
      <Form.Checkbox
        id="enabled"
        title="Enabled"
        label="Include in Run All"
        defaultValue={override?.enabled ?? project.enabled}
      />
      <Form.Dropdown
        id="mode"
        title="Mode"
        defaultValue={override?.mode ?? project.modeOverride}
      >
        <Form.Dropdown.Item value="inherit" title="Use Default" />
        <Form.Dropdown.Item value="auto" title="Auto (Build if changed)" />
        <Form.Dropdown.Item value="install" title="Update Only" />
        <Form.Dropdown.Item value="build" title="Force Rebuild" />
      </Form.Dropdown>
      <Form.Separator />
      <Form.TextField
        id="name"
        title="Name"
        placeholder={project.name}
        defaultValue={override?.name ?? ""}
      />
      <Form.TextField
        id="appPath"
        title=".app Path"
        placeholder={project.appPath ? shortenHome(project.appPath) : "Optional .app path"}
        defaultValue={override?.appPath ?? ""}
      />
      <Form.TextField
        id="bundleId"
        title="Bundle ID"
        placeholder={project.bundleId ?? "com.example.app"}
        defaultValue={override?.bundleId ?? ""}
      />
      <Form.TextArea
        id="sourcePaths"
        title="Watched Paths"
        placeholder={"Sources/\nProject.xcodeproj/"}
        defaultValue={override?.sourcePaths ?? ""}
        info="One relative path per line."
      />
      <Form.Separator />
      <Form.TextField
        id="buildCommand"
        title="Build Command"
        placeholder="Optional custom command"
        defaultValue={override?.buildCommand ?? ""}
      />
      <Form.TextField
        id="installCommand"
        title="Install Command"
        placeholder="Optional custom command"
        defaultValue={override?.installCommand ?? ""}
      />
    </Form>
  );
}
