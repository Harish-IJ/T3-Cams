<h1 align="center">T3</h1>

<p align="center"><strong>CAMS ~ fork by IJ</strong></p>

<p align="center">A personal, unofficial fork of the T3 Code source code, by <a href="https://github.com/Harish-IJ">Harish-IJ</a>.</p>

> **Unofficial.** This fork is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code" is a trademark of T3 Tools, Inc. For the official app, go to [t3.codes](https://t3.codes) or [github.com/pingdotgg/t3code](https://github.com/pingdotgg/t3code). See [Trademarks](#trademarks).

T3 (CAMS ~ fork by IJ) runs the coding agents on your machine and gives them one fast interface. It works with Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent.

## What is different in this fork

| Feature                                                                                                                                                                                   | Status    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| **Cams**: watch several threads side by side in split panes (desktop), with one shared composer that follows the focused pane, animated status indicators, and Cams groups in the sidebar | Available |

Everything else follows upstream T3 Code. This fork is rebased on upstream often, so internal names (`@t3tools/*` packages, `t3code:` storage keys, the `t3` command) stay the same as upstream.

## Run from source

There are no release builds of this fork. Build it from source:

```bash
git clone https://github.com/Harish-IJ/T3xIJ.git
cd T3xIJ
vp i
vp run dev
```

The [development runbook](./docs/operations/00_development.md#first-checkout) has the full setup, ports, and test data steps. The [architecture overview](./docs/internals/01_architecture.md) explains how it works.

You need one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`. [Provider setup](./docs/user/install.md#providers) has the steps for each agent.

## Keep the fork up to date

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git   # once
git fetch upstream
git rebase upstream/main
```

## Documentation

The upstream docs apply to this fork:

- [Install and first run](./docs/user/install.md)
- [Remote access](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## License

The source code is licensed under the [MIT License](./LICENSE), as in upstream.

## Trademarks

The MIT license applies only to the source code. It gives no rights to the trademarks, names, logos, or icons of T3 Tools, Inc., including **T3 Code**. This fork displays the tagline `CAMS ~ fork by IJ` and states that it is unofficial. See [TRADEMARK.md](./TRADEMARK.md) for the full upstream policy.
