# Focus Timer

A calm Pomodoro timer for Windows with projects, a distraction log, stats, and a floating mini window.

## Install

- **Portable:** run `FocusTimer-Portable-1.0.0.exe`. There's nothing to install. The first time it runs, it adds a "Focus Timer" Start Menu shortcut so Windows will show its notifications.
- **Installer:** run `npm run dist:win` on a Windows machine. Or push this folder to GitHub and run the **Build Windows app** workflow under the Actions tab; the setup `.exe` appears as a build artifact.

The app isn't code-signed, so the first launch shows Windows SmartScreen's "Windows protected your PC" warning. Click **More info → Run anyway**.

## Use

| Action | How |
|---|---|
| Start / pause from anywhere | `Ctrl+Shift+F` (changeable in Settings) |
| Log a distraction without stopping the timer | `Ctrl+Shift+D`, or the **Got distracted** button. Type one word and press Enter, or click a recent reason |
| Start / pause while the window is focused | `Space` |
| Floating mode | The square icon at the top right. Drag the bubble anywhere and it snaps to the nearest edge or corner. Click it to expand; right-click it for a menu |

**How sessions are counted**
- A focus session that runs to zero counts as a completed session.
- If you skip a focus session or quit mid-session, any time over 1 minute still adds to your focus minutes but doesn't count as a session. Reset throws the current run away.
- The four dots show progress toward the long break.

## Data

Everything is saved locally in `%APPDATA%\Focus Timer\focus-data.json`. Settings → Data → **Show data file** opens that folder. Deleted projects are hidden, but your stats still show them as "(deleted)".

## Develop

```bash
npm install
npm start
```

Running `FOCUS_TIMER_DEV_SECONDS=1 npm start` turns every "minute" into one second, which is handy for testing session changes.
