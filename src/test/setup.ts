import "@testing-library/jest-dom";

// Mock Tauri API for frontend tests running in jsdom
// @ts-expect-error Mock window tauri
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd: string) => {
    switch (cmd) {
      case "list_servers":
        return [];
      case "detect_java_runtimes":
        return [];
      case "get_server_config":
        return [];
      case "list_extensions":
        return [];
      case "list_backups":
        return [];
      case "list_operations":
        return [];
      case "get_ai_config":
        return {
          provider: "openrouter",
          api_key: "",
          model: "google/gemma-4-31b-it:free",
          base_url: "https://openrouter.ai/api/v1",
        };
      case "get_openrouter_free_models":
        return [
          { id: "google/gemma-4-31b-it:free", name: "Google: Gemma 4 31B (free)", context_length: 262144 },
          { id: "google/gemma-4-26b-a4b-it:free", name: "Google: Gemma 4 26B A4B (free)", context_length: 262144 },
          { id: "nvidia/nemotron-3.5-lightning:free", name: "NVIDIA: Nemotron 3.5 Lightning (free)", context_length: 1000000 },
          { id: "openrouter/free", name: "Free Models Router", context_length: 200000 },
        ];
      case "get_world_info":
        return {
          level_name: "world",
          level_seed: null,
          total_size_mb: 12.5,
          overworld_size_mb: 8.2,
          nether_size_mb: 2.3,
          end_size_mb: 2.0,
          nether_exists: true,
          end_exists: true,
          is_server_running: false,
        };
      case "plugin:event|listen":
        return 0;
      case "plugin:event|unlisten":
        return null;
      case "read_raw_config":
        return "# Minecraft server properties\n";
      case "get_minecraft_versions":
        return {
          latest: { release: "26.3", snapshot: "26.4-snapshot-4" },
          versions: [
            {
              id: "26.3",
              type: "release",
              url: "https://piston-meta.mojang.com/26.3.json",
              time: "2026-10-13",
              releaseTime: "2026-09-15",
              sha1: "11f1aefe473eefba0af62e3286c33b692807b2eb",
            },
            {
              id: "1.21.4",
              type: "release",
              url: "https://piston-meta.mojang.com/1.21.4.json",
              time: "2024-12-03",
              releaseTime: "2024-12-03",
              sha1: "abcdef",
            },
          ],
          cached_at: 1700000000,
          is_stale: false,
        };
      case "resolve_provider_build":
        return {
          provider: "paper",
          minecraft_version: "26.3",
          build_id: "build-200",
          download_url: "https://fill-data.papermc.io/paper-26.3-200.jar",
          filename: "paper-26.3-200.jar",
          file_size: 55156784,
          checksum_type: "sha256",
          checksum_value: "0e104a19ad818f05266a4571c0a9b0cada241c2016ee64883e5d38435332fa8d",
          is_installer: false,
          target_jar: "paper.jar",
        };
      case "get_portal_status":
        return {
          server_id: "test-server-1",
          status: { state: "stopped" },
          local_port: 25565,
          public_address: null,
          relay_url: null,
          is_running: false,
          is_verified: false,
          last_verified_at: null,
          last_error: null,
        };
      case "get_portal_logs":
        return [];
      case "search_modpacks":
        return {
          hits: [],
          total_hits: 0,
          offset: 0,
          limit: 20,
          provider: "modrinth",
        };
      case "get_modpack_versions":
        return [];
      case "get_mcp_tools":
        return Array.from({ length: 39 }, (_, i) => ({
          name: `tool_${i + 1}`,
          description: "Mock MCP tool",
        }));
      case "get_app_update_context":
        return {
          current_version: "v0.1.0",
          install_kind: "windows_portable",
          install_kind_label: "Portable Executable",
          active_servers_count: 0,
          active_tunnels_count: 0,
        };
      case "check_app_update":
        return {
          current_version: "v0.1.0",
          latest_version: "v0.1.0",
          release_name: "MCSet v0.1.0",
          release_notes: "",
          release_url: "https://github.com/Hanishuchiha/mcset/releases",
          published_at: null,
          update_available: false,
          install_kind: "windows_portable",
          install_kind_label: "Portable Executable",
          asset: null,
          downloaded_path: null,
          verified_sha256: false,
          status_note: "MCSet is up to date.",
        };
      case "get_system_memory_info":
        return {
          total_ram_mb: 16384,
          available_ram_mb: 10240,
          used_ram_mb: 6144,
          cpu_cores: 8,
        };
      case "get_web_dashboard_status":
        return {
          enabled: false,
          running: false,
          bind_host: "127.0.0.1",
          port: 8765,
          urls: [],
          user_count: 0,
          last_error: null,
        };
      case "list_web_users":
        return [];
      case "list_task_chains":
        return [];
      case "get_telemetry_history":
        return [];
      case "get_background_service_status":
        return {
          close_behavior: "tray_when_active",
          start_minimized: false,
          launch_at_login: false,
          launch_at_login_supported: true,
          tray_supported: true,
          active_servers_count: 0,
          active_sleepers_count: 0,
          active_tunnels_count: 0,
          web_dashboard_running: false,
        };
      case "get_geyser_status":
        return {
          supported: true,
          support_note: "Java clients connect via TCP (25565); Bedrock clients connect via UDP 19132.",
          platform_label: "Paper / Spigot",
          extension_folder: "plugins",
          installed: false,
          enabled: false,
          geyser_installed: false,
          floodgate_installed: false,
          geyser_file: null,
          floodgate_file: null,
          bedrock_udp_port: 19132,
          requires_restart: false,
        };
      case "prune_server_backups":
      case "update_backup_retention":
        return {
          deleted_count: 0,
          freed_bytes: 0,
          deleted_files: [],
        };
      default:
        return null;
    }
  },
  transformCallback: () => 0,
};

// Mock window tauri event internals for listener cleanup in tests
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
  unregisterListener: () => {},
};
