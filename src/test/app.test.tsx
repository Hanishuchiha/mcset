import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateServerView } from "../components/CreateServerView";
import { ConfigEditor } from "../components/ConfigEditor";
import { ShareServerModal } from "../components/ShareServerModal";
import { EditServerModal } from "../components/EditServerModal";
import { WorldManagerView } from "../components/WorldManagerView";
import { SettingsView } from "../components/SettingsView";
import { AiAssistantView } from "../components/AiAssistantView";
import { AppUpdateModal } from "../components/AppUpdateModal";
import { App } from "../App";
import { api } from "../lib/api";
import { AppUpdateInfo, ServerProfile } from "../types";

const mockServer: ServerProfile = {
  id: "test-server-1",
  name: "Survival Test Server",
  server_type: "paper",
  minecraft_version: "1.21.4",
  java_path: "C:\\Program Files\\Java\\jdk-21.0.12\\bin\\java.exe",
  min_ram_mb: 2048,
  max_ram_mb: 4096,
  jvm_flags: "-XX:+UseG1GC",
  server_dir: "C:\\mcset\\servers\\survival_test",
  jar_file: "paper.jar",
  port: 25565,
  eula_accepted: true,
  autostart: false,
  created_at: 1700000000,
  updated_at: 1700000000,
};

describe("MCSet Platform Components", () => {
  it("renders inline CreateServerView targeting latest manifest release and default name", async () => {
    const handleCancel = vi.fn();
    const handleCreated = vi.fn();

    render(
      <CreateServerView
        initialCategory="standard"
        onCancel={handleCancel}
        onServerCreated={handleCreated}
      />
    );

    expect(screen.getByText("Create New Server")).toBeInTheDocument();
    expect(screen.getByText("Paper")).toBeInTheDocument();
    expect(screen.getByText("Fabric")).toBeInTheDocument();
    expect(screen.getByText("NeoForge")).toBeInTheDocument();
    expect(screen.getByText("Forge")).toBeInTheDocument();
    expect(screen.getByText("Quilt")).toBeInTheDocument();
    expect(screen.getByText("Vanilla")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Minecraft Server")).toBeInTheDocument();
    expect(screen.getByText(/Minecraft End User License Agreement/i)).toBeInTheDocument();

    // Latest version from mocked Mojang manifest (26.3) should auto-select
    await waitFor(() => {
      expect(screen.getByText("Latest: 26.3")).toBeInTheDocument();
      expect(screen.getByText(/Compatible build verified for Minecraft 26\.3/i)).toBeInTheDocument();
    });

    // Switch to Modpack Server tab: should show Modrinth .mrpack without CurseForge or .zip upload
    fireEvent.click(screen.getByText("Modpack Server"));
    expect(screen.getByText("Modrinth Catalogue")).toBeInTheDocument();
    expect(screen.getByText("Browse Local .mrpack...")).toBeInTheDocument();
    expect(screen.queryByText("CurseForge")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search Modrinth modpacks/i)).toBeInTheDocument();

    // Verify Back button triggers onCancel
    const backBtn = screen.getByTitle("Back to Servers");
    fireEvent.click(backBtn);
    expect(handleCancel).toHaveBeenCalled();
  });

  it("opens directly into modpack view when initialCategory is modpack", () => {
    render(
      <CreateServerView
        initialCategory="modpack"
        onCancel={vi.fn()}
        onServerCreated={vi.fn()}
      />
    );

    expect(screen.getByText("Modrinth Catalogue")).toBeInTheDocument();
    expect(screen.getByText("Browse Local .mrpack...")).toBeInTheDocument();
  });

  it("renders ConfigEditor tabs and supports visual/raw toggling", async () => {
    render(<ConfigEditor server={mockServer} />);

    expect(screen.getByText("Server Configuration")).toBeInTheDocument();
    expect(screen.getByText("Visual Settings")).toBeInTheDocument();
    expect(screen.getByText("Raw Editor")).toBeInTheDocument();

    // Switch to Raw Editor
    fireEvent.click(screen.getByText("Raw Editor"));
    expect(screen.getByText(/Editing/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/server\.properties content/i)).toBeInTheDocument();
  });

  it("renders ShareServerModal with Portal tunnel statuses and controls", async () => {
    const handleClose = vi.fn();
    render(
      <ShareServerModal
        server={mockServer}
        serverStatus={{ state: "running", port: 25565 }}
        isOpen={true}
        onClose={handleClose}
      />
    );

    expect(screen.getByText(/Share with Friends/i)).toBeInTheDocument();
    expect(screen.getByText("Minecraft Server")).toBeInTheDocument();
    expect(screen.getByText("Portal Tunnel")).toBeInTheDocument();
    expect(screen.getByText("Public Connectivity")).toBeInTheDocument();
    expect(screen.getByText("Enable Public Access")).toBeInTheDocument();
  });

  it("renders EditServerModal and preserves Aikar's flags across server object refreshes", () => {
    const handleClose = vi.fn();
    const handleSaved = vi.fn();
    const { rerender } = render(
      <EditServerModal
        server={mockServer}
        isOpen={true}
        isRunning={true}
        onClose={handleClose}
        onSaved={handleSaved}
      />
    );

    expect(screen.getByText("Edit Server Settings")).toBeInTheDocument();
    expect(screen.getByText(/currently running/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText("8 GB"));
    expect(screen.getByText(/8\.0 GB max/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Apply Aikar's Flags/i));
    expect(screen.getByDisplayValue(/MaxGCPauseMillis=200/i)).toBeInTheDocument();

    // Simulate background 3s polling producing a cloned server object with same ID
    rerender(
      <EditServerModal
        server={{ ...mockServer }}
        isOpen={true}
        isRunning={true}
        onClose={handleClose}
        onSaved={handleSaved}
      />
    );

    expect(screen.getByDisplayValue(/MaxGCPauseMillis=200/i)).toBeInTheDocument();
  });

  it("renders WorldManagerView Danger Zone to reset all worlds including Overworld", async () => {
    render(<WorldManagerView server={mockServer} serverStatus={{ state: "stopped", port: 25565 }} />);

    expect(screen.getByText(/Delete All Worlds \(Including Overworld\)/i)).toBeInTheDocument();
    const resetAllBtn = screen.getByRole("button", { name: /Reset Entire World/i });
    expect(resetAllBtn).toBeEnabled();

    fireEvent.click(resetAllBtn);
    await waitFor(() => {
      expect(screen.getByText(/Reset Entire World \(All Dimensions & Overworld\)\?/i)).toBeInTheDocument();
    });
  });

  it("hides Save AI Credentials for OpenRouter and shows it for manual providers", async () => {
    render(<SettingsView />);

    await waitFor(() => {
      expect(screen.getByText("Connect to OpenRouter")).toBeInTheDocument();
      expect(screen.getByDisplayValue("google/gemma-4-31b-it:free")).toBeInTheDocument();
      expect(screen.getByText("Google: Gemma 4 31B")).toBeInTheDocument();
    });
    expect(screen.queryByText("Save AI Credentials")).not.toBeInTheDocument();

    const providerSelect = screen.getByDisplayValue(/OpenRouter/i);
    fireEvent.change(providerSelect, { target: { value: "openai" } });

    expect(screen.getByText("Save AI Credentials")).toBeInTheDocument();
    expect(screen.queryByText("Connect to OpenRouter")).not.toBeInTheDocument();
    expect(screen.getByText("Application Updates")).toBeInTheDocument();
    expect(await screen.findByText("Portable Executable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Check for Updates/i })).toBeInTheDocument();
  });

  it("renders redesigned AiAssistantView with dynamic tool count, collapsible history, quick prompts, and multiline composer", async () => {
    render(
      <AiAssistantView
        activeServer={mockServer}
        onNavigateToSettings={vi.fn()}
        onAiActiveChange={vi.fn()}
        onServersChanged={vi.fn()}
      />
    );

    expect(screen.getByText("AI Technician")).toBeInTheDocument();
    expect(await screen.findByText("39 tools")).toBeInTheDocument();
    expect(screen.getByText("google/gemma-4-31b-it:free")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /New Chat/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Clear$/i })).not.toBeInTheDocument();
    expect(screen.getByText("Diagnose Server Lag")).toBeInTheDocument();
    expect(screen.getByText("Inspect Logs & Crashes")).toBeInTheDocument();
    expect(screen.getByText("Find Mods or Modpacks")).toBeInTheDocument();
    expect(screen.getByText("Check Java & Settings")).toBeInTheDocument();

    const composer = screen.getByPlaceholderText(
      /Message AI Technician about Survival Test Server/i
    ) as HTMLTextAreaElement;
    expect(composer.tagName).toBe("TEXTAREA");

    const historyBtn = screen.getByRole("button", { name: /History \(1\)/i });
    expect(historyBtn.className).toContain("bg-secondary/60");
    fireEvent.click(historyBtn);
    expect(historyBtn.className).toContain("bg-emerald-500/15");
    fireEvent.click(historyBtn);
    expect(historyBtn.className).toContain("bg-secondary/60");

    const quickPromptsBtn = screen.getByRole("button", { name: /Quick Prompts/i });
    expect(quickPromptsBtn.className).toContain("bg-secondary/60");
    fireEvent.click(quickPromptsBtn);
    expect(quickPromptsBtn.className).toContain("bg-emerald-500/15");
  });

  it("shows top-right update notification on startup and downloads + installs in-app", async () => {
    const mockUpdate: AppUpdateInfo = {
      current_version: "v0.1.0",
      latest_version: "v0.2.0",
      release_name: "MCSet v0.2.0",
      release_notes: "- Improved modpack installer\n- Updated Portal tunnel",
      release_url: "https://github.com/Hanishuchiha/mcset/releases/tag/v0.2.0",
      published_at: "2026-12-03T10:00:00Z",
      update_available: true,
      install_kind: "windows_installer",
      install_kind_label: "Installed Desktop App",
      asset: {
        name: "mcset_0.2.0_x64-setup.exe",
        download_url:
          "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_x64-setup.exe",
        size_bytes: 5242880,
        package_kind: "windows_setup_exe",
        package_label: "Windows Setup Installer (.exe)",
        sha256_digest: "a".repeat(64),
        checksum_url: null,
      },
      downloaded_path: null,
      verified_sha256: false,
      status_note: null,
    };

    const checkSpy = vi.spyOn(api, "checkAppUpdate").mockResolvedValue(mockUpdate);
    const ctxSpy = vi.spyOn(api, "getAppUpdateContext").mockResolvedValue({
      current_version: "v0.1.0",
      install_kind: "windows_installer",
      install_kind_label: "Installed Desktop App",
      active_servers_count: 0,
      active_tunnels_count: 0,
    });
    const dlSpy = vi.spyOn(api, "downloadAppUpdate").mockResolvedValue({
      version: "v0.2.0",
      file_path: "updates/v0.2.0/mcset_0.2.0_x64-setup.exe",
      size_bytes: 5242880,
      verified_sha256: true,
      computed_sha256: "a".repeat(64),
      package_kind: "windows_setup_exe",
    });
    const installSpy = vi.spyOn(api, "installAppUpdate").mockResolvedValue({
      launched: true,
      will_exit_app: true,
      action: "launching_installer",
      message: "Closing MCSet and launching installer wizard...",
      staged_path: "updates/v0.2.0/mcset_0.2.0_x64-setup.exe",
    });

    try {
      render(<App />);

      const topRightPill = await screen.findByRole("button", {
        name: /Update Available · v0\.2\.0/i,
      });
      expect(topRightPill).toBeInTheDocument();

      fireEvent.click(topRightPill);

      expect(await screen.findByText("MCSet v0.2.0")).toBeInTheDocument();
      expect(screen.getByText("Windows Setup Installer (.exe)")).toBeInTheDocument();
      expect(screen.getByText("SHA-256 Verified")).toBeInTheDocument();
      expect(screen.getByText(/Improved modpack installer/i)).toBeInTheDocument();

      const installBtn = screen.getByRole("button", { name: /Download & Install/i });
      fireEvent.click(installBtn);

      await waitFor(() => {
        expect(dlSpy).toHaveBeenCalledWith("v0.2.0", mockUpdate.asset);
        expect(installSpy).toHaveBeenCalledWith(
          "updates/v0.2.0/mcset_0.2.0_x64-setup.exe",
          "windows_setup_exe",
          "a".repeat(64),
          false
        );
      });
      expect(
        await screen.findByText(/Closing MCSet and launching installer wizard/i)
      ).toBeInTheDocument();
    } finally {
      checkSpy.mockRestore();
      ctxSpy.mockRestore();
      dlSpy.mockRestore();
      installSpy.mockRestore();
    }
  });

  it("warns and requires confirmation before stopping active servers during update install", () => {
    const onInstallReady = vi.fn();
    render(
      <AppUpdateModal
        isOpen={true}
        updateInfo={{
          current_version: "v0.1.0",
          latest_version: "v0.2.0",
          release_name: "MCSet v0.2.0",
          release_notes: "Bug fixes",
          release_url: "https://github.com/Hanishuchiha/mcset/releases/tag/v0.2.0",
          published_at: null,
          update_available: true,
          install_kind: "windows_portable",
          install_kind_label: "Portable Executable",
          asset: {
            name: "mcset.exe",
            download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset.exe",
            size_bytes: 20000000,
            package_kind: "windows_portable_exe",
            package_label: "Windows Portable (.exe)",
            sha256_digest: null,
            checksum_url: null,
          },
          downloaded_path: "updates/v0.2.0/mcset.exe",
          verified_sha256: false,
          status_note: null,
        }}
        progress={null}
        isDownloading={false}
        isInstalling={false}
        activeServersCount={1}
        activeTunnelsCount={0}
        error={null}
        downloadResult={null}
        installResult={null}
        onClose={vi.fn()}
        onDownloadAndInstall={vi.fn()}
        onCancelDownload={vi.fn()}
        onInstallReady={onInstallReady}
        onSkipVersion={vi.fn()}
      />
    );

    expect(
      screen.getByText(/Active Minecraft Servers or Tunnels Running/i)
    ).toBeInTheDocument();
    const stopAndInstallBtn = screen.getByRole("button", {
      name: /Stop Servers & Install/i,
    });
    fireEvent.click(stopAndInstallBtn);
    expect(onInstallReady).toHaveBeenCalledWith(true);
  });
});
