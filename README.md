# iOS Sideload

Sideload iOS apps from Raycast with automatic change detection and 7-day profile renewal.

## Configuration

Run **Configure iOS Sideload** (or press `⌘⇧,` inside **Renew iOS Sideloads**) to edit your project directories (one per line or via folder picker), Team ID, and fallback device UDID. Settings are saved to `~/.config/raycast/ios-sideload.json`:

```json
{
  "projectDirs": [
    "~/Workspace/apps/MyApp",
    "~/Workspace/apps/AnotherApp"
  ],
  "teamId": "ABCDE12345",
  "deviceId": "00000000-0000000000000000"
}
```

Mode, renewal threshold, and launch preferences can be configured in Raycast Extension Settings.
