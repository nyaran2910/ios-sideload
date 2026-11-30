import {
  Action,
  ActionPanel,
  Color,
  getPreferenceValues,
  Icon,
  List,
  open,
  openExtensionPreferences,
  showToast,
  Toast,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CONFIG_FILE_PATH, ensureConfigFileExists, loadFileConfig, normalizeProjectDirsValue, type SideloadFileConfig } from "./config";
import { resolveTargetDevice } from "./device";
import { LOG_FILE_PATH, shortenHome, splitPathList } from "./env";
import { ProjectForm } from "./ProjectForm";
import {
  detectProject,
  evaluateProjectPlan,
} from "./projects";
import { executePlans } from "./runner";
import { SettingsForm } from "./SettingsForm";
import { loadProjectOverrides, saveProjectOverride } from "./storage";
import { XcodeLoginView } from "./XcodeLoginView";
import { checkXcodeAccountStatus, openXcodeAccountsSettings, type XcodeAccountStatus } from "./xcodeAccount";
import type {
  DeviceInfo,
  ExtensionSettings,
  PlannedAction,
  ProjectOverride,
  ProjectPlan,
  ProjectRunState,
  RunMode,
} from "./types";

const MODE_LABELS: Record<RunMode, string> = {
  auto: "Auto",
  install: "Update Only",
  build: "Force Rebuild",
};

const ACTION_BADGES: Record<PlannedAction, { text: string; color: Color; icon: Icon }> = {
  "build-and-install": { text: "Build + Install", color: Color.Orange, icon: Icon.Hammer },
  "renew-and-install": { text: "Renew + Install", color: Color.Blue, icon: Icon.ArrowClockwise },
  "install-only": { text: "Install Only", color: Color.Green, icon: Icon.ArrowDownCircle },
  skip: { text: "Skipped", color: Color.SecondaryText, icon: Icon.CircleDisabled },
  blocked: { text: "Blocked", color: Color.Red, icon: Icon.ExclamationMark },
};

function formatDateTime(ms?: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("ja-JP", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatExpiry(hoursRemaining?: number): string {
  if (hoursRemaining === undefined) return "Unknown";
  if (hoursRemaining <= 0) return "Expired";
  const totalHours = Math.round(hoursRemaining);
  if (totalHours < 24) return `${totalHours}h left`;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
}

function formatDuration(ms?: number): string {
  if (ms === undefined) return "";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function nextMode(current: RunMode | "inherit"): RunMode | "inherit" {
  const order: Array<RunMode | "inherit"> = ["inherit", "auto", "install", "build"];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export default function Command() {
  const { push } = useNavigation();
  const [settings, setSettings] = useState<ExtensionSettings>(() => getPreferenceValues<ExtensionSettings>());
  const [fileConfig, setFileConfig] = useState<SideloadFileConfig>({});
  const [sessionMode, setSessionMode] = useState<RunMode | "settings">("settings");
  const [loading, setLoading] = useState(true);
  const [device, setDevice] = useState<DeviceInfo>();
  const [xcodeAccount, setXcodeAccount] = useState<XcodeAccountStatus>({ signedIn: true });
  const [overrides, setOverrides] = useState<Record<string, ProjectOverride>>({});
  const [plans, setPlans] = useState<ProjectPlan[]>([]);
  const [running, setRunning] = useState(false);
  const [runStates, setRunStates] = useState<Record<string, ProjectRunState>>({});
  const [hasFinishedRun, setHasFinishedRun] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const runAbortRef = useRef<AbortController | null>(null);

  const buildEffectiveSettings = useCallback(
    (prefSettings: ExtensionSettings, loadedFileConfig: SideloadFileConfig): ExtensionSettings => {
      const normalized: ExtensionSettings = {
        projectDirs: prefSettings.projectDirs?.trim() || normalizeProjectDirsValue(loadedFileConfig.projectDirs),
        defaultMode: prefSettings.defaultMode ?? loadedFileConfig.defaultMode ?? "auto",
        teamId: prefSettings.teamId?.trim() || loadedFileConfig.teamId?.trim() || "",
        deviceId: prefSettings.deviceId?.trim() || loadedFileConfig.deviceId?.trim() || "",
        profileExpiryHours: prefSettings.profileExpiryHours ?? loadedFileConfig.profileExpiryHours ?? "24",
        alwaysRenewProvisioning: Boolean(
          prefSettings.alwaysRenewProvisioning ?? loadedFileConfig.alwaysRenewProvisioning ?? true,
        ),
        launchAfterInstall: Boolean(prefSettings.launchAfterInstall ?? loadedFileConfig.launchAfterInstall ?? false),
      };
      if (sessionMode === "settings") return normalized;
      return { ...normalized, defaultMode: sessionMode };
    },
    [sessionMode],
  );

  const effectiveSettings = useMemo<ExtensionSettings>(
    () => buildEffectiveSettings(settings, fileConfig),
    [buildEffectiveSettings, fileConfig, settings],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const prefSettings = getPreferenceValues<ExtensionSettings>();
      const loadedFileConfig = await loadFileConfig();
      const resolvedSettings = buildEffectiveSettings(prefSettings, loadedFileConfig);
      const [loadedOverrides, resolvedDevice, accountStatus] = await Promise.all([
        loadProjectOverrides(),
        resolveTargetDevice(resolvedSettings.deviceId ?? ""),
        checkXcodeAccountStatus(),
      ]);
      const dirs = splitPathList(resolvedSettings.projectDirs);
      const detected = await Promise.all(
        dirs.map((dir) => detectProject(dir, loadedOverrides[dir])),
      );
      const evaluated = await Promise.all(
        detected.map((project) => evaluateProjectPlan(project, resolvedSettings, resolvedDevice.udid)),
      );
      setSettings(prefSettings);
      setFileConfig(loadedFileConfig);
      setOverrides(loadedOverrides);
      setDevice(resolvedDevice);
      setXcodeAccount(accountStatus);
      setPlans(evaluated);
    } finally {
      setLoading(false);
    }
  }, [buildEffectiveSettings]);

  useEffect(() => {
    void reload();
  }, [reload, refreshTick]);

  useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
    };
  }, []);

  const counts = useMemo(() => {
    let build = 0;
    let renew = 0;
    let install = 0;
    let skip = 0;
    let blocked = 0;
    for (const plan of plans) {
      if (plan.action === "build-and-install") build += 1;
      else if (plan.action === "renew-and-install") renew += 1;
      else if (plan.action === "install-only") install += 1;
      else if (plan.action === "skip") skip += 1;
      else blocked += 1;
    }
    return { build, renew, install, skip, blocked };
  }, [plans]);

  const promptXcodeLogin = useCallback(
    async (reason?: string) => {
      void openXcodeAccountsSettings();
      push(<XcodeLoginView reason={reason} onSignedIn={() => setRefreshTick((v) => v + 1)} />);
    },
    [push],
  );

  const startRun = useCallback(
    async (targetPlans: ProjectPlan[]) => {
      if (running || !device) return;
      const runnable = targetPlans.filter(
        (p) => p.action === "build-and-install" || p.action === "renew-and-install" || p.action === "install-only",
      );
      if (runnable.length === 0) {
        await showToast({
          style: Toast.Style.Failure,
          title: "Nothing to Sideload",
          message: "Enable at least one valid project or resolve blocked projects.",
        });
        return;
      }

      const needsXcodeAccount = runnable.some(
        (p) => p.action === "build-and-install" || p.action === "renew-and-install",
      );
      if (needsXcodeAccount) {
        const currentAccount = await checkXcodeAccountStatus();
        setXcodeAccount(currentAccount);
        if (!currentAccount.signedIn) {
          await promptXcodeLogin(currentAccount.reason);
          return;
        }
      }

      const controller = new AbortController();
      runAbortRef.current = controller;
      setRunning(true);
      setHasFinishedRun(false);

      const initialStates: Record<string, ProjectRunState> = {};
      for (const p of targetPlans) {
        initialStates[p.project.id] = {
          status: p.action === "skip" ? "skipped" : p.action === "blocked" ? "failed" : "queued",
          didBuild: false,
          didRenew: false,
          didInstall: false,
          log: p.action === "skip" || p.action === "blocked" ? p.reason : "Queued…",
          error: p.action === "blocked" ? p.reason : undefined,
        };
      }
      setRunStates(initialStates);

      const toast = await showToast({
        style: Toast.Style.Animated,
        title: "Running iOS Sideload…",
        message: `${runnable.length} app${runnable.length === 1 ? "" : "s"}`,
      });

      const summary = await executePlans({
        plans: targetPlans,
        device,
        teamId: (effectiveSettings.teamId ?? "").trim(),
        launchAfterInstall: effectiveSettings.launchAfterInstall,
        signal: controller.signal,
        onUpdate: (projectId, nextState) => {
          setRunStates((prev) => ({ ...prev, [projectId]: nextState }));
        },
      });

      setRunning(false);
      setHasFinishedRun(true);
      runAbortRef.current = null;

      if (summary.cancelled) {
        toast.style = Toast.Style.Failure;
        toast.title = "Sideload Cancelled";
        toast.message = `${summary.succeeded} succeeded before cancellation`;
      } else if (summary.authRequired) {
        toast.style = Toast.Style.Failure;
        toast.title = "Xcode Sign-In Required";
        toast.message = "Sign in under Xcode → Settings → Accounts";
        await promptXcodeLogin("Xcode Apple ID session is missing or expired.");
      } else if (summary.failed > 0) {
        toast.style = Toast.Style.Failure;
        toast.title = `Sideload Finished (${summary.failed} Failed)`;
        toast.message = `${summary.succeeded} succeeded · see log for details`;
      } else {
        toast.style = Toast.Style.Success;
        toast.title = runnable.length === 1 ? `${runnable[0].project.name} Sideloaded` : "All Apps Sideloaded";
        toast.message = `${summary.succeeded} updated on ${device.name}`;
      }

      await reload();
    },
    [device, effectiveSettings.launchAfterInstall, effectiveSettings.teamId, promptXcodeLogin, reload, running],
  );

  const runSingleProject = useCallback(
    async (plan: ProjectPlan) => {
      if (running || !device) return;
      const targetPlan =
        plan.action === "skip"
          ? await evaluateProjectPlan({ ...plan.project, enabled: true }, effectiveSettings, device.udid)
          : plan;
      await startRun([targetPlan]);
    },
    [device, effectiveSettings, running, startRun],
  );

  const toggleProjectEnabled = useCallback(
    async (plan: ProjectPlan) => {
      if (running) return;
      const current = overrides[plan.project.dir];
      const nextEnabled = !(current?.enabled ?? plan.project.enabled);
      await saveProjectOverride({
        dir: plan.project.dir,
        enabled: nextEnabled,
        mode: current?.mode ?? "inherit",
        name: current?.name,
        appPath: current?.appPath,
        buildCommand: current?.buildCommand,
        installCommand: current?.installCommand,
        sourcePaths: current?.sourcePaths,
        bundleId: current?.bundleId,
      });
      setRefreshTick((v) => v + 1);
    },
    [overrides, running],
  );

  const cycleProjectMode = useCallback(
    async (plan: ProjectPlan) => {
      if (running) return;
      const current = overrides[plan.project.dir];
      const next = nextMode(current?.mode ?? "inherit");
      await saveProjectOverride({
        dir: plan.project.dir,
        enabled: current?.enabled ?? plan.project.enabled,
        mode: next,
        name: current?.name,
        appPath: current?.appPath,
        buildCommand: current?.buildCommand,
        installCommand: current?.installCommand,
        sourcePaths: current?.sourcePaths,
        bundleId: current?.bundleId,
      });
      await showToast({
        style: Toast.Style.Success,
        title: `${plan.project.name} Mode`,
        message: next === "inherit" ? "Using Global Setting" : MODE_LABELS[next],
      });
      setRefreshTick((v) => v + 1);
    },
    [overrides, running],
  );

  const cancelRun = useCallback(() => {
    runAbortRef.current?.abort();
  }, []);

  const summarySubtitle = useMemo(() => {
    if (loading && plans.length === 0) return "Inspecting projects and devices…";
    if (running) {
      const activeEntry = plans.find((p) => runStates[p.project.id]?.status === "running");
      if (activeEntry) {
        const st = runStates[activeEntry.project.id];
        return `${st.phase ?? "working"}: ${activeEntry.project.name}`;
      }
      return "Executing sideload pipeline…";
    }
    const parts: string[] = [];
    if (counts.renew > 0) parts.push(`${counts.renew} renew`);
    if (counts.install > 0) parts.push(`${counts.install} install`);
    if (counts.build > 0) parts.push(`${counts.build} build`);
    if (counts.skip > 0) parts.push(`${counts.skip} skipped`);
    if (counts.blocked > 0) parts.push(`${counts.blocked} blocked`);
    const devicePart = device ? `${device.name}${device.connected ? "" : " (offline/fallback)"}` : "Detecting device…";
    return `${parts.join(", ") || "No projects"} · ${devicePart}`;
  }, [counts, device, loading, plans, runStates, running]);

  const summaryMarkdown = useMemo(() => {
    const lines: string[] = [];
    lines.push(running ? "## Running" : hasFinishedRun ? "## Summary" : "## Sideload Plan");
    lines.push("");
    lines.push(
      `- **Device:** ${device ? `${device.name}${device.connected ? "" : " (Offline)"}` : "Detecting…"}`,
    );
    lines.push(`- **Mode:** ${MODE_LABELS[effectiveSettings.defaultMode]}`);
    if (!effectiveSettings.teamId) {
      lines.push("- **Team ID:** Not configured");
    }
    if (!xcodeAccount.signedIn) {
      lines.push("- **Xcode Account:** Not signed in (`Xcode → Settings → Accounts`)");
    }
    lines.push("");
    if (plans.length === 0) {
      lines.push("No project directories configured yet. Press `⌘⇧,` to add project folders.");
      return lines.join("\n");
    }
    lines.push("| App | Action | Reason |");
    lines.push("| --- | --- | --- |");
    for (const plan of plans) {
      const state = runStates[plan.project.id];
      const badge = state
        ? state.status === "success"
          ? state.didBuild
            ? "Built + Installed"
            : state.didRenew
              ? "Renewed + Installed"
              : "Installed"
          : state.status === "failed"
            ? `Failed: ${state.error ?? "error"}`
            : state.status === "running"
              ? `${state.phase ?? "working"}…`
              : state.status
        : ACTION_BADGES[plan.action].text;
      lines.push(`| ${plan.project.name} | ${badge} | ${plan.reason} |`);
    }
    return lines.join("\n");
  }, [device, effectiveSettings.defaultMode, effectiveSettings.teamId, hasFinishedRun, plans, runStates, running, xcodeAccount.signedIn]);

  const sharedActions = (
    <>
      <Action
        title="Open Xcode Accounts Settings"
        icon={Icon.PersonCircle}
        onAction={() => promptXcodeLogin(xcodeAccount.reason)}
      />
      <Action.Push
        title="Configure Projects & Paths…"
        icon={Icon.Folder}
        shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
        target={<SettingsForm onSaved={() => setRefreshTick((v) => v + 1)} />}
      />
      <Action
        title="Re-Check Projects & Device"
        icon={Icon.ArrowClockwise}
        shortcut={{ modifiers: ["cmd"], key: "r" }}
        onAction={() => setRefreshTick((v) => v + 1)}
      />
      <Action
        title="Open Config File"
        icon={Icon.Code}
        shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
        onAction={async () => {
          const configPath = await ensureConfigFileExists();
          await open(configPath);
        }}
      />
      <Action
        title="Open Log File"
        icon={Icon.Document}
        shortcut={{ modifiers: ["cmd"], key: "l" }}
        onAction={() => open(LOG_FILE_PATH)}
      />
      <Action
        title="Open Extension Settings"
        icon={Icon.Gear}
        onAction={openExtensionPreferences}
      />
    </>
  );

  return (
    <List
      isLoading={loading || running}
      isShowingDetail
      navigationTitle="Renew iOS Sideloads"
      searchBarPlaceholder="Filter projects…"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Override Mode for This Session"
          value={sessionMode}
          onChange={(val) => setSessionMode(val as RunMode | "settings")}
        >
            <List.Dropdown.Item title={`Default (${MODE_LABELS[settings.defaultMode ?? fileConfig.defaultMode ?? "auto"]})`} value="settings" />
          <List.Dropdown.Item title="Auto (Build if changed)" value="auto" />
          <List.Dropdown.Item title="Update Only" value="install" />
          <List.Dropdown.Item title="Force Rebuild" value="build" />
        </List.Dropdown>
      }
    >
      <List.Section title="Confirmation">
        {!xcodeAccount.signedIn && (
          <List.Item
            id="xcode-login-required"
            title="Sign In to Xcode Required"
            subtitle="Open Xcode → Settings → Accounts"
            icon={{ source: Icon.ExclamationMark, tintColor: Color.Red }}
            detail={
              <List.Item.Detail
                markdown={[
                  "## Xcode Apple ID Sign-In Required",
                  "",
                  xcodeAccount.reason || "No Apple ID signed in under Xcode → Settings → Accounts.",
                  "",
                  "Press **Enter** to open Xcode Accounts Settings.",
                ].join("\n")}
              />
            }
            actions={
              <ActionPanel>
                <Action
                  title="Open Xcode Accounts Settings"
                  icon={Icon.PersonCircle}
                  onAction={() => promptXcodeLogin(xcodeAccount.reason)}
                />
                {sharedActions}
              </ActionPanel>
            }
          />
        )}
        <List.Item
          id="confirm-run"
          title={running ? "Sideload Running…" : hasFinishedRun ? "Run Sideload Again" : "Confirm & Run Sideload"}
          subtitle={summarySubtitle}
          icon={{
            source: running ? Icon.Clock : hasFinishedRun ? Icon.RotateClockwise : Icon.PlayFilled,
            tintColor: running ? Color.Blue : Color.Green,
          }}
          detail={<List.Item.Detail markdown={summaryMarkdown} />}
          actions={
            <ActionPanel>
              {!running ? (
                plans.length === 0 ? (
                  <Action.Push
                    title="Configure Projects & Paths…"
                    icon={Icon.Folder}
                    target={<SettingsForm onSaved={() => setRefreshTick((v) => v + 1)} />}
                  />
                ) : (
                  <Action title="Run Sideload" icon={Icon.Play} onAction={() => startRun(plans)} />
                )
              ) : (
                <Action title="Cancel Run" icon={Icon.Stop} style={Action.Style.Destructive} onAction={cancelRun} />
              )}
              {sharedActions}
            </ActionPanel>
          }
        />
      </List.Section>

      <List.Section title="Configured iOS Projects">
        {plans.map((plan) => {
          const runState = runStates[plan.project.id];
          const badge = ACTION_BADGES[plan.action];

          let itemIcon: { source: Icon; tintColor: Color } = { source: badge.icon, tintColor: badge.color };
          let statusTag: { value: string; color: Color } = { value: badge.text, color: badge.color };

          if (runState) {
            if (runState.status === "running") {
              itemIcon = { source: Icon.Clock, tintColor: Color.Blue };
              statusTag = { value: `${runState.phase ?? "running"}…`, color: Color.Blue };
            } else if (runState.status === "success") {
              itemIcon = { source: Icon.CheckCircle, tintColor: Color.Green };
              statusTag = {
                value: `${runState.didBuild ? "Built + Installed" : runState.didRenew ? "Renewed + Installed" : "Installed"} ${formatDuration(runState.durationMs)}`.trim(),
                color: Color.Green,
              };
            } else if (runState.status === "failed") {
              itemIcon = { source: Icon.XMarkCircle, tintColor: Color.Red };
              statusTag = { value: "Failed", color: Color.Red };
            } else if (runState.status === "queued") {
              itemIcon = { source: Icon.Circle, tintColor: Color.SecondaryText };
              statusTag = { value: "Queued", color: Color.SecondaryText };
            } else if (runState.status === "skipped") {
              itemIcon = { source: Icon.CircleDisabled, tintColor: Color.SecondaryText };
              statusTag = { value: "Skipped", color: Color.SecondaryText };
            }
          }

          const accessories: List.Item.Accessory[] = [];
          if (!runState && plan.provisioning) {
            accessories.push({
              tag: {
                value: formatExpiry(plan.provisioning.hoursRemaining),
                color: plan.provisioning.expired
                  ? Color.Red
                  : (plan.provisioning.hoursRemaining ?? 999) <= 24
                    ? Color.Orange
                    : Color.SecondaryText,
              },
            });
          }
          accessories.push({ tag: statusTag });

          const detailLines: string[] = [
            `### ${plan.project.name}`,
            "",
            `**Decision:** ${badge.text} — ${plan.reason}`,
            "",
          ];

          if (runState) {
            detailLines.push("```text");
            detailLines.push(runState.log.trim() || "(no output yet)");
            detailLines.push("```");
            if (runState.error) {
              detailLines.push("");
              detailLines.push(`> **Error:** ${runState.error}`);
            }
          } else {
            detailLines.push(`- **Path:** \`${shortenHome(plan.project.dir)}\``);
            detailLines.push(`- **Last Built:** ${formatDateTime(plan.appBuiltAt)}`);
            detailLines.push(
              `- **Latest Source:** ${formatDateTime(plan.latestSourceAt)}${plan.latestSourceFile ? ` (\`${plan.latestSourceFile}\`)` : ""}`,
            );
            if (plan.provisioning) {
              detailLines.push(
                `- **Provisioning:** ${formatExpiry(plan.provisioning.hoursRemaining)} (expires ${formatDateTime(plan.provisioning.expirationDate)})`,
              );
            }
          }

          return (
            <List.Item
              key={plan.project.id}
              title={plan.project.name}
              subtitle={plan.reason}
              icon={itemIcon}
              accessories={accessories}
              detail={<List.Item.Detail markdown={detailLines.join("\n")} />}
              actions={
                <ActionPanel>
                  {!running ? (
                    <>
                      <Action
                        title={`Run ${plan.project.name} Only`}
                        icon={Icon.PlayFilled}
                        onAction={() => runSingleProject(plan)}
                      />
                      <Action
                        title="Run All Enabled Apps"
                        icon={Icon.Play}
                        shortcut={{ modifiers: ["cmd"], key: "return" }}
                        onAction={() => startRun(plans)}
                      />
                      <Action
                        title={plan.project.enabled ? "Disable for Run" : "Enable for Run"}
                        icon={plan.project.enabled ? Icon.CircleDisabled : Icon.CheckCircle}
                        shortcut={{ modifiers: ["cmd"], key: "e" }}
                        onAction={() => toggleProjectEnabled(plan)}
                      />
                      <Action
                        title="Cycle Project Mode"
                        icon={Icon.Switch}
                        shortcut={{ modifiers: ["cmd"], key: "m" }}
                        onAction={() => cycleProjectMode(plan)}
                      />
                      <Action.Push
                        title="Configure Project…"
                        icon={Icon.Pencil}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "e" }}
                        target={
                          <ProjectForm
                            project={plan.project}
                            override={overrides[plan.project.dir]}
                            onSaved={() => setRefreshTick((v) => v + 1)}
                          />
                        }
                      />
                    </>
                  ) : (
                    <Action
                      title="Cancel Run"
                      icon={Icon.Stop}
                      style={Action.Style.Destructive}
                      onAction={cancelRun}
                    />
                  )}
                  <Action.ShowInFinder path={plan.project.dir} />
                  {sharedActions}
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
