<h1 align="center">T3-Cams</h1>

<p align="center"><strong>CAMS ~ fork by IJ</strong></p>

<p align="center">
  A personal, unofficial fork of the open-source
  <a href="https://github.com/pingdotgg/t3code">T3 Code</a> codebase by
  <a href="https://github.com/Harish-IJ">Harish-IJ</a>, adding
  <strong>Cams</strong> — multi-thread split-pane monitoring with a single shared composer.
</p>

<p align="center">
  <a href="#what-this-fork-adds-cams">What's New</a> •
  <a href="#how-to-use-cams">How to Use</a> •
  <a href="#keyboard-shortcuts">Shortcuts</a> •
  <a href="#how-its-built">Architecture</a> •
  <a href="#install">Install</a> •
  <a href="#run-from-source">Run from Source</a>
</p>

> [!IMPORTANT]
> **Unofficial Fork.** This repository is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code" and the T3 marks are trademarks of T3 Tools, Inc. For the official app and releases, visit [t3.codes](https://t3.codes) or [github.com/pingdotgg/t3code](https://github.com/pingdotgg/t3code). See [Trademarks](#trademarks).

<p align="center">
  <img src=".github/readme/cams-hero.webp" alt="T3-Cams 3-pane split workspace showing three parallel agent threads, sidebar Cams group with colored status dots, and one shared composer" width="100%" />
</p>

**T3-Cams** runs coding agents on your machine (Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent) inside one fast GUI — and lets you watch, steer, and triage multiple agent threads side by side in split panes instead of tab-hopping between conversations.

---

## What this fork adds: Cams

Everything from upstream T3 Code works as-is, plus **Cams** on desktop viewports (`≥ 768px`):

| Capability                 | What it does                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recursive split panes**  | Split any thread horizontally or vertically into nested grids with drag-to-resize handles (soft warning past 9 panes so grids stay legible).                                                                                |
| **One shared composer**    | A single floating composer at the bottom follows whichever Cam is focused, tinted with that Cam's accent color. Citations and replies from unfocused panes queue and focus cleanly.                                         |
| **Live status indicators** | Working pulse ring, ringing completion bell, and amber `Needs you` / `Pending Approval` badges stay synced across both pane headers and the sidebar.                                                                        |
| **Sidebar Cams groups**    | Multi-pane layouts appear as collapsible groups (`Cams 1`, `Cams 2`, … by default) with per-Cam color dots, last-line previews, inline rename, undoable delete, and `←`/`→` tree navigation.                                |
| **10 Cam accent colors**   | Assign distinct colors per pane so your eye tracks each thread across the grid, sidebar, and composer Send button at a glance.                                                                                              |
| **Flexible rearrangement** | Drag a Cam header onto any pane or viewport edge to split/swap, use the **Move cam** menu for keyboard/pointer-friendly moves, or maximize a single pane temporarily.                                                       |
| **Narrow & mobile safety** | When columns shrink below `320px` per pane, Cams automatically switches to a tabbed strip. On mobile (`< 768px`), Cams steps aside cleanly while preserving your saved layouts.                                             |
| **Every surface wired**    | Jump to any Cams group from the **Command Palette** (`⌘K` / `Ctrl+K`), **Thread Details**, or thread context menus (`Add to Cams`, `Create new Cams`). Tool-call diffs stay scoped to the Cam's own thread and environment. |

---

## How to use Cams

### 1. Split any thread into a Cams layout

From any open thread on desktop:

- Click **Split cam right** or **Split cam down** in the top-right thread header,
- Press `⌘\` / `Ctrl+\` (split right) or `⌘⇧\` / `Ctrl+Shift+\` (split down), or
- Right-click a thread in the sidebar and choose **Create new Cams** or **Add to Cams**.

Splitting creates a new group (named `Cams 1`, `Cams 2`, … automatically) and opens an **Empty cam** beside your current thread where you can pick a recent thread, drag a thread from the sidebar, or start a fresh **`+ New thread`** right inside that slot.

<p align="center">
  <img src=".github/readme/cams-empty-picker.webp" alt="Splitting a thread opens an Empty cam pane with a New thread button and Recent threads picker" width="100%" />
</p>

### 2. Focus, steer, and watch agents in parallel

- **Click anywhere inside a pane** (or use directional shortcuts) to focus it — the pane border glows with its Cam color and the shared bottom composer targets that thread immediately.
- **Approve or reply without losing context**: panes waiting on tool approvals or user input surface an amber **`Needs you`** badge in their header and **`Pending Approval`** in the sidebar.
- **Cite or reply from an unfocused pane**: selecting text or clicking **Reply** inside another pane automatically focuses that Cam and queues the citation/reply into the shared composer (even across newly promoted drafts).

### 3. Recolor, move, swap, or maximize panes

- **Recolor a Cam**: click the colored dot on the left of any Cam header to choose from 10 accent swatches. The dot updates across the pane header, focus ring, sidebar row, and composer Send button.

<p align="center">
  <img src=".github/readme/cams-colors.webp" alt="Cam header color picker showing 10 accent swatches above a 3-pane Cams layout" width="100%" />
</p>

- **Rearrange panes**: drag a Cam header onto another Cam (left, right, top, bottom, or center to swap) or onto the outer edges of the grid — or click the **Move cam** icon in the header to move to any edge or swap with any other pane without dragging.

<p align="center">
  <img src=".github/readme/cams-move-menu.webp" alt="Move cam dropdown menu showing Move to left/right/top/bottom and Swap with actions" width="100%" />
</p>

- **Maximize temporarily**: click the expand icon in a pane header (or press `⌘⌥M` / `Ctrl+Alt+M`) to inspect one thread full-width without destroying your split layout; press it again to restore the grid.
- **Close a pane**: click `×` in the pane header (or press `⌘⌥W` / `Ctrl+Alt+W`). Closing a Cam only removes it from the grid — the underlying thread stays intact in your workspace.

### 4. Manage Cams from the sidebar & Command Palette

- **Expand / collapse**: click the chevron next to a Cams group, or use `ArrowRight` / `ArrowLeft` while navigating the sidebar list by keyboard (toggling expansion never accidentally opens the group).
- **Rename or delete**: right-click a Cams group in the sidebar (or press `F2` while focused) to rename it; deleting a Cams group removes the saved layout with an **Undo** toast while keeping every thread safe.
- **Jump from anywhere**: open the Command Palette (`⌘K` / `Ctrl+K`) and type a Cams name (e.g. `Cams 1`), or open **Thread details → Cams** on any member thread to jump back into its split layout.

---

## Keyboard shortcuts

All Cams shortcuts are configurable under **Settings → Keybindings** and are disabled while the terminal drawer has focus:

| Action                      | macOS     | Windows / Linux    | Command ID            |
| --------------------------- | --------- | ------------------ | --------------------- |
| Split pane right            | `⌘ \`     | `Ctrl + \`         | `cams.splitRight`     |
| Split pane down             | `⌘ ⇧ \`   | `Ctrl + Shift + \` | `cams.splitDown`      |
| Focus pane left             | `⌘ ⌥ ←`   | `Ctrl + Alt + ←`   | `cams.focusLeft`      |
| Focus pane right            | `⌘ ⌥ →`   | `Ctrl + Alt + →`   | `cams.focusRight`     |
| Focus pane up               | `⌘ ⌥ ↑`   | `Ctrl + Alt + ↑`   | `cams.focusUp`        |
| Focus pane down             | `⌘ ⌥ ↓`   | `Ctrl + Alt + ↓`   | `cams.focusDown`      |
| Focus next threaded Cam     | `⌃ Tab`   | `Ctrl + Tab`       | `cams.focusNext`      |
| Focus previous threaded Cam | `⌃ ⇧ Tab` | `Ctrl + Shift+Tab` | `cams.focusPrevious`  |
| Toggle maximize Cam         | `⌘ ⌥ M`   | `Ctrl + Alt + M`   | `cams.toggleMaximize` |
| Close focused Cam           | `⌘ ⌥ W`   | `Ctrl + Alt + W`   | `cams.closeCam`       |

---

## How it's built

Cams is built as a focused client-side layer in [`apps/web/src/cams/`](./apps/web/src/cams/) so upstream server orchestration, wire contracts, and rebases stay clean:

- **Pure split-tree model ([`camsTree.ts`](./apps/web/src/cams/camsTree.ts)):** Binary/n-ary row & column split tree with normalized panel percentages, spatial neighbor lookup (`neighborCam`), edge drops, and swap/move transforms.
- **Persisted Zustand store ([`camsStore.ts`](./apps/web/src/cams/camsStore.ts)):** Persisted under `t3code:cams:v1` in `localStorage` with schema validation, storage-quota safety, undoable deletes, and automatic cleanup of idle single-pane groups after 30 minutes.
- **URL-driven framing ([`CamsFrameProvider.tsx`](./apps/web/src/cams/CamsFrameProvider.tsx) & [`camsRoute.ts`](./apps/web/src/cams/camsRoute.ts)):** The active Cams group lives in the `?cams=<id>` search parameter while the route path names the focused thread — deep links, browser back/forward, and page refreshes all stay consistent, and mobile viewports (`< 768px`) transparently render the normal single-thread route.
- **Single composer + embedded panes ([`CamsGrid.tsx`](./apps/web/src/cams/CamsGrid.tsx), [`CamCell.tsx`](./apps/web/src/cams/CamCell.tsx), [`pendingCamComposerActions.ts`](./apps/web/src/cams/pendingCamComposerActions.ts)):** Built on `react-resizable-panels`; each Cam mounts an embedded composerless timeline while the host `ChatView` owns one shared composer and a module-scoped pending action queue so cross-pane citations/replies survive route transitions and draft-promotion handoffs.
- **Coordinated lifecycle maintenance ([`CamsMaintenance.tsx`](./apps/web/src/cams/CamsMaintenance.tsx)):** Authoritatively probes absent threads before pruning, batches simultaneous removals, and revalidates in-flight navigation targets so archiving or deleting a thread smoothly shifts focus to a surviving Cam.
- **Upstream alignment:** Internal package names (`@t3tools/*`), storage prefixes (`t3code:*`), and the `t3` CLI stay identical to upstream so rebasing on `upstream/main` stays low-friction.

---

## Install

Prebuilt macOS Apple Silicon (`.dmg`) builds are published on the [Releases page](https://github.com/Harish-IJ/T3-Cams/releases/latest):

1. Quit any running T3 Code desktop app (`⌘Q`).
2. Download the latest `T3-Cams-*-arm64.dmg` and drag **`T3 (Beta).app`** into `/Applications`.
3. Because fork builds are ad-hoc signed (not Apple notarized), clear Gatekeeper quarantine once before launching:
   ```bash
   xattr -cr "/Applications/T3 (Beta).app"
   ```
4. Launch **`T3 (Beta).app`** — it reads your existing `~/.t3/userdata` threads, projects, and settings automatically, with upstream auto-updates disabled.

---

## Run from source

Prefer building locally or running on another platform? Start directly from source:

### Prerequisites

- **Node.js 26+** and **[Vite+ (`vp`)](https://viteplus.dev/)** (`pnpm@12.14.0` workspace)
- At least one coding agent CLI installed and signed in — for example, [Claude Code](https://claude.com/product/claude-code) (`claude auth login`). See [Provider setup](./docs/user/install.md#providers) for every supported provider.

### Start the web + server dev stack

```bash
git clone https://github.com/Harish-IJ/T3-Cams.git
cd T3-Cams
vp i
vp run dev
```

Open the pairing URL printed in the terminal (`http://localhost:5733/pair#token=...`) in your browser.

### Other dev commands

```bash
vp run dev:desktop    # Launch the Electron desktop app
vp run dev:share      # Start dev server with remote sharing enabled
vp run check:changed  # Run format, lint, knip, typecheck, and changed tests
```

> [!TIP]
> **Try Cams for free without spending tokens:** `vp run dev` registers a built-in **`Replay (dev)`** provider with recorded scenarios (`showcase`, `todo-list`, `approval`, `command-output`, `multi-turn`). Press `Ctrl+Alt+Shift+R` in the app (or call `window.t3dev.replay("showcase")` in DevTools) to spin up instant replay threads and test split layouts immediately.

See the [development runbook](./docs/operations/00_development.md#first-checkout) for ports, test fixtures, and isolated dev state, and the [architecture overview](./docs/internals/01_architecture.md) for the server and orchestration model.

---

## Keep the fork up to date

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git   # once
git fetch upstream
git rebase upstream/main
```

---

## Documentation

Upstream user and contributor docs apply to this fork:

- [Install and first run](./docs/user/install.md)
- [Remote access](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [FAQ](./docs/user/faq.md)

Browse [all docs](./docs/README.md) for the complete index.

---

## License

The source code is licensed under the [MIT License](./LICENSE), matching upstream.

## Trademarks

The MIT License applies **only to the source code**. It grants no rights to the trademarks, names, logos, wordmarks, or icons of T3 Tools, Inc., including **T3 Code**, **T3 Connect**, and **T3 Tools**. This fork displays the tagline `CAMS ~ fork by IJ` and prominently states that it is unofficial. See [TRADEMARK.md](./TRADEMARK.md) for the full upstream trademark policy.
