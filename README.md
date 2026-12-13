# MCSet 🎮

> **Free, native Minecraft Server Manager built in Rust + Tauri v2 + React — featuring Portal zero-port-forwarding tunnels, 1-click GeyserMC + Floodgate Bedrock crossplay, Auto-Sleep Wake-on-Join, Crash Watchdog & AI Crash Triage, Cron Task Chains with SSD pruning, Velocity/BungeeCord Proxy Stacks, an optional LAN Web Dashboard, Headless System Tray daemon mode, and 49 AI MCP tools.**

[![Latest Release](https://img.shields.io/github/v/release/Hanishuchiha/mcset?color=emerald&logo=github)](https://github.com/Hanishuchiha/mcset/releases/latest)
[![Showcase Site](https://img.shields.io/badge/Website-GitHub%20Pages-emerald?logo=githubpages)](https://hanishuchiha.github.io/mcset/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-blue?logo=tauri)](https://tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/)
[![Rust](https://img.shields.io/badge/Rust-1.90+-orange?logo=rust)](https://www.rust-lang.org/)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20NC%201.0.0-green.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue)](https://github.com/Hanishuchiha/mcset/releases)

---

## ✨ Core Capabilities

- **🚀 9 Supported Engines, Proxies & Modpacks**
  - 1-click setup for **Paper**, **Purpur**, **Spigot**, **Fabric**, **NeoForge**, **Forge**, **Quilt**, **Vanilla**, **Velocity**, and **BungeeCord**.
  - Direct **Modrinth `.mrpack` modpack installer** with automatic client-side mod filtering and dependency resolution, plus ZIP / existing-folder server imports.

- **📱 1-Click Bedrock Crossplay (GeyserMC + Floodgate)**
  - Toggle **GeyserMC + Floodgate** on or off in one click (or right during server creation) across Paper/Spigot, Purpur, Velocity, BungeeCord, Fabric, and NeoForge with SHA-256 / SHA-512 verified builds.

- **🌙 Auto-Sleep / Wake-on-Join + Live TPS & Memory Telemetry**
  - **Auto-Sleep Proxy:** When idle with 0 players, stops the Java process and binds a lightweight Minecraft VarInt TCP listener to answer Server List Pings (`next_state == 1`) with a custom sleeping MOTD and wake the JVM automatically when a player joins (`next_state == 2 | 3`).
  - **Live Telemetry Graphs:** Streams real-time RSS memory, CPU %, and parsed TPS / MSPT sparklines every 1.5s via Tauri IPC Channels and WebSockets.

- **🛡️ Crash Watchdog, Loop Guard & AI Crash Triage**
  - Async `tokio::process::Command` supervision detects unexpected crashes, enforces a **3-crashes-in-60s Loop Guard**, and reads `logs/latest.log` + `crash-reports/` to run AI/heuristic triage with a **1-click "Disable Mod & Restart"** recovery button.

- **⏱️ Cron Task Chains & SSD Backup Auto-Retention**
  - Persist multi-step workflows (`send_command`, `delay`, `stop_server`, `create_backup`, `start_server`) in SQLite via `tokio-cron-scheduler`.
  - Automatic **backup retention & SSD pruning** (keep last `N` snapshots and/or delete backups older than `X` days) runs after manual, scheduled, and AI backups.

- **🌐 Zero-Port-Forwarding Portal Tunnels & LAN Web Dashboard**
  - Embedded **Portal v2.8.0** TCP tunneling (`SHA-256` verified) lets friends join without router port forwarding.
  - Optional embedded **Axum HTTP/WebSocket Web Dashboard**: passwordless on `127.0.0.1` with zero accounts, or first-run local Admin setup + HS256 JWT & RBAC (`Viewer`, `Operator`, `Admin`) on `0.0.0.0` LAN.

- **🧩 Grouped Proxy Stacks & Headless System Tray Daemon**
  - Group **Velocity / BungeeCord** proxies with backend servers for 1-click **Start Stack / Stop Stack** orchestration and a live **Shared Memory Budget** bar.
  - Minimize to the **System Tray** (`--minimized` / `--headless`), toggle **Launch at OS Login** (Windows Registry, Linux XDG `.desktop`, macOS `LaunchAgent`), and opt specific servers into **Boot Auto-Start** (proxies started before backends).

- **🤖 Built-in AI Technician (49 MCP Tools)**
  - 1-click **OpenRouter OAuth** (`:free` models) or local **Ollama** / custom OpenAI-compatible endpoints.
  - **49 MCP Tools** with SHA-256 single-use approval gates before destructive file edits, restarts, or console commands.

- **⚙️ Complete Config & World Management**
  - Visual + diff-preview editor for 36+ `server.properties` keys and multi-file raw editing (`velocity.toml`, `config.yml`, `bukkit.yml`, `spigot.yml`, `purpur.yml`, `config/paper-global.yml`, Geyser configs, `user_jvm_args.txt`).
  - Isolated Adoptium Eclipse Temurin Java provisioning (8, 17, 21), visual player/whitelist/OP/ban tools, and multi-dimension world reset/import.

---

## 📥 Downloads (Latest Published Release v0.1.0)

| Platform | Package | Download |
| :--- | :--- | :--- |
| **Windows (x64)** | Setup Installer (`.exe`) | [mcset_0.1.0_x64-setup.exe](https://github.com/Hanishuchiha/mcset/releases/download/v0.1.0/mcset_0.1.0_x64-setup.exe) |
| **Windows (x64)** | MSI Installer (`.msi`) | [mcset_0.1.0_x64_en-US.msi](https://github.com/Hanishuchiha/mcset/releases/download/v0.1.0/mcset_0.1.0_x64_en-US.msi) |
| **Windows (x64)** | Portable (`.exe`) | [mcset.exe](https://github.com/Hanishuchiha/mcset/releases/download/v0.1.0/mcset.exe) |
| **macOS (Apple Silicon)** | Disk Image (`.dmg`) | [mcset_0.1.0_aarch64.dmg](https://github.com/Hanishuchiha/mcset/releases/download/v0.1.0/mcset_0.1.0_aarch64.dmg) |
| **Linux (x86_64)** | AppImage / `.deb` / `.rpm` | [GitHub Releases](https://github.com/Hanishuchiha/mcset/releases/tag/v0.1.0) |

Visit the landing page at **[https://hanishuchiha.github.io/mcset/](https://hanishuchiha.github.io/mcset/)**.

---

## 🛠️ Building from Source

```bash
git clone https://github.com/Hanishuchiha/mcset.git
cd mcset
npm install

# Run automated tests
npm test
cargo test --manifest-path src-tauri/Cargo.toml

# Run desktop app in development
npm run tauri dev

# Build production desktop installers
npm run tauri build
```

---

## 🔒 Security Architecture

- **Strict CSP & Path Confinement:** All server file, backup, extension, and config operations enforce normalized root boundary checks (`SecurityPolicy`).
- **SHA-256 / SHA-512 Integrity:** Verifies official server jars, Portal binaries, GeyserMC/Floodgate builds, Modrinth downloads, and in-app updates.
- **Cryptographic MCP Approvals & RBAC:** Destructive AI actions require single-use SHA-256 tokens; LAN Web Dashboard sessions use 10,000-round salted SHA-256 + constant-time verification and HS256 JWT RBAC.
