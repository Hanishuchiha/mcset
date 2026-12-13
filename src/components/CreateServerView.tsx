import React, { useState, useEffect } from "react";
import {
  Server,
  Layers,
  Search,
  Package,
  Download,
  Cpu,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Folder,
  FolderOpen,
  Archive,
  RefreshCw,
  FileCode,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import {
  CreateServerRequest,
  DownloadProgressPayload,
  InstallModpackRequest,
  JavaRuntime,
  MinecraftVersionEntry,
  ModpackInstallProgress,
  ModpackProject,
  ModpackVersionInfo,
  ProviderBuildInfo,
  ServerProfile,
  ServerType,
  VersionManifest,
} from "../types";
import { api } from "../lib/api";
import { getRecommendedJava, findMatchingRuntime } from "../lib/javaDetection";

interface CreateServerViewProps {
  initialCategory?: "standard" | "modpack";
  onCancel: () => void;
  onServerCreated: (server: ServerProfile) => void;
}

const DEFAULT_SERVER_NAME = "Minecraft Server";

export const CreateServerView: React.FC<CreateServerViewProps> = ({
  initialCategory = "standard",
  onCancel,
  onServerCreated,
}) => {
  const [mainCategory, setMainCategory] = useState<"standard" | "modpack">(initialCategory);

  useEffect(() => {
    setMainCategory(initialCategory);
    setError(null);
  }, [initialCategory]);

  // Common Configuration State
  const [name, setName] = useState("");
  const [serverType, setServerType] = useState<ServerType>("paper");
  const [mcVersion, setMcVersion] = useState("");
  const [port, setPort] = useState(25565);
  const [minRamGb, setMinRamGb] = useState(2);
  const [maxRamGb, setMaxRamGb] = useState(4);
  const [acceptEula, setAcceptEula] = useState(false);
  const [isCracked, setIsCracked] = useState(false);
  const [enableBedrockCrossplay, setEnableBedrockCrossplay] = useState(false);
  const [autostartOnBoot, setAutostartOnBoot] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [stackRole, setStackRole] = useState<string>("");
  const [javaPath, setJavaPath] = useState<string>("");
  const [detectedJavas, setDetectedJavas] = useState<JavaRuntime[]>([]);
  const [downloadingJdkMajor, setDownloadingJdkMajor] = useState<number | null>(null);
  const [jdkProgress, setJdkProgress] = useState<{
    step: string;
    percent: number;
    downloaded_bytes: number;
    total_bytes: number;
  } | null>(null);
  const [jdkDownloadError, setJdkDownloadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Standard Server Mode: "fresh" | "zip" | "directory"
  const [creationMode, setCreationMode] = useState<"fresh" | "zip" | "directory">("fresh");
  const [importZipPath, setImportZipPath] = useState("");
  const [existingDirPath, setExistingDirPath] = useState("");

  // Manifest & Software resolution state (Standard)
  const [manifest, setManifest] = useState<VersionManifest | null>(null);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [versionSearch, setVersionSearch] = useState("");
  const [versionCategory, setVersionCategory] = useState<"all" | "release" | "snapshot" | "old">("release");
  const [resolvedBuild, setResolvedBuild] = useState<ProviderBuildInfo | null>(null);
  const [resolvingBuild, setResolvingBuild] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);

  // Standard Download Progress
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressPayload | null>(null);

  // Modpack Server State (Modrinth .mrpack)
  const [modpackQuery, setModpackQuery] = useState("");
  const [modpackLoaderFilter, setModpackLoaderFilter] = useState<string>("all");
  const [modpackVersionFilter, setModpackVersionFilter] = useState<string>("");
  const [modpackProjects, setModpackProjects] = useState<ModpackProject[]>([]);
  const [modpackLoading, setModpackLoading] = useState(false);
  const [modpackPage, setModpackPage] = useState<number>(0);
  const [modpackTotalHits, setModpackTotalHits] = useState<number>(0);
  const MODPACK_PAGE_SIZE = 12;
  const [localMrpackPath, setLocalMrpackPath] = useState("");

  // Selected Modpack Project & Version
  const [selectedProject, setSelectedProject] = useState<ModpackProject | null>(null);
  const [projectVersions, setProjectVersions] = useState<ModpackVersionInfo[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<ModpackVersionInfo | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);

  // Modpack Installation Progress
  const [activeInstallId, setActiveInstallId] = useState<string | null>(null);
  const [modpackProgress, setModpackProgress] = useState<ModpackInstallProgress | null>(null);
  const [manifestJavaMajor, setManifestJavaMajor] = useState<number | null>(null);

  // Load Java runtimes, Mojang version manifest, and initial modpack catalog on mount
  useEffect(() => {
    api.detectJavaRuntimes().then((runtimes) => {
      if (runtimes && Array.isArray(runtimes)) {
        setDetectedJavas(runtimes);
        if (runtimes.length > 0) {
          const rec = getRecommendedJava(mcVersion || "1.21", manifestJavaMajor);
          const matching = findMatchingRuntime(runtimes, rec.major) || runtimes[0];
          setJavaPath(matching.path);
        }
      }
    });

    loadVersions(false);
    fetchModpacks(0, "", "all", "");
  }, []);

  // Auto-align selected Java with authoritative Minecraft version manifest
  useEffect(() => {
    if (!mcVersion) return;
    let isCurrent = true;
    api
      .getMinecraftRequiredJava(mcVersion)
      .then((major) => {
        if (isCurrent && typeof major === "number") {
          setManifestJavaMajor(major);
          const rec = getRecommendedJava(mcVersion, major);
          const matching = findMatchingRuntime(detectedJavas, rec.major);
          if (matching) {
            setJavaPath(matching.path);
          }
        }
      })
      .catch(() => {
        const rec = getRecommendedJava(mcVersion, manifestJavaMajor);
        const matching = findMatchingRuntime(detectedJavas, rec.major);
        if (matching) {
          setJavaPath(matching.path);
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [mcVersion, detectedJavas]);

  useEffect(() => {
    const targetMc = selectedVersion?.game_versions?.[0];
    if (!targetMc) return;
    let isCurrent = true;
    api
      .getMinecraftRequiredJava(targetMc)
      .then((major) => {
        if (isCurrent && typeof major === "number") {
          setManifestJavaMajor(major);
          const rec = getRecommendedJava(targetMc, major);
          const matching = findMatchingRuntime(detectedJavas, rec.major);
          if (matching) {
            setJavaPath(matching.path);
          }
        }
      })
      .catch(() => {
        const rec = getRecommendedJava(targetMc);
        const matching = findMatchingRuntime(detectedJavas, rec.major);
        if (matching) {
          setJavaPath(matching.path);
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [selectedVersion, detectedJavas]);

  const handleDownloadJdk = async (targetMajor: number) => {
    setDownloadingJdkMajor(targetMajor);
    setJdkDownloadError(null);
    setJdkProgress({
      step: `Connecting to Adoptium for Java ${targetMajor}...`,
      percent: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
    });

    let unlisten: (() => void) | undefined;
    try {
      unlisten = await api.listenJdkProgress((progress) => {
        if (progress.major_version === targetMajor) {
          setJdkProgress({
            step: progress.step,
            percent: progress.percent,
            downloaded_bytes: progress.downloaded_bytes,
            total_bytes: progress.total_bytes,
          });
        }
      });

      const installed = await api.downloadJavaRuntime(targetMajor);
      const refreshed = await api.detectJavaRuntimes();
      setDetectedJavas(refreshed);
      setJavaPath(installed.path);
      setJdkProgress(null);
      setDownloadingJdkMajor(null);
    } catch (err: any) {
      console.error(`Failed to download Java ${targetMajor}:`, err);
      setJdkDownloadError(
        typeof err === "string"
          ? err
          : err?.message || `Failed to download Java ${targetMajor}`
      );
      setDownloadingJdkMajor(null);
    } finally {
      if (unlisten) unlisten();
    }
  };

  // Subscribe to standard download progress
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    if (mainCategory === "standard") {
      api
        .listenDownloadProgress((payload) => {
          setDownloadProgress(payload);
        })
        .then((fn) => {
          unlisten = fn;
        });
    }
    return () => {
      if (unlisten) unlisten();
    };
  }, [mainCategory]);

  // Subscribe to modpack install progress
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api
      .listenModpackProgress((payload) => {
        setModpackProgress(payload);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const loadVersions = async (forceRefresh = false) => {
    setManifestLoading(true);
    setBuildError(null);
    try {
      const data = await api.getMinecraftVersions(forceRefresh);
      setManifest(data);
      if (data.latest?.release) {
        setMcVersion((prev) => {
          if (forceRefresh || !prev || !data.versions.some((v: MinecraftVersionEntry) => v.id === prev)) {
            return data.latest.release;
          }
          return prev;
        });
      } else if (data.versions.length > 0 && !mcVersion) {
        setMcVersion(data.versions[0].id);
      }
    } catch (err) {
      console.error("Failed to load versions:", err);
      setError(`Failed to fetch version catalogue: ${err}`);
    } finally {
      setManifestLoading(false);
    }
  };

  // Re-resolve standard build when provider or version changes
  useEffect(() => {
    if (creationMode !== "fresh" || !mcVersion || mainCategory !== "standard") return;

    let isMounted = true;
    setResolvingBuild(true);
    setBuildError(null);

    api
      .resolveProviderBuild(serverType, mcVersion)
      .then((build) => {
        if (isMounted) {
          setResolvedBuild(build);
          setBuildError(null);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setResolvedBuild(null);
          setBuildError(String(err));
        }
      })
      .finally(() => {
        if (isMounted) setResolvingBuild(false);
      });

    return () => {
      isMounted = false;
    };
  }, [serverType, mcVersion, creationMode, mainCategory]);

  // Search/fetch Modrinth modpacks with pagination
  const fetchModpacks = async (
    page: number = 0,
    query: string = modpackQuery,
    loader: string = modpackLoaderFilter,
    version?: string
  ) => {
    setModpackLoading(true);
    setError(null);
    try {
      const v = version !== undefined ? version : modpackVersionFilter;
      const resp = await api.searchModpacks(
        "modrinth",
        query,
        v && v.trim() ? v.trim() : undefined,
        loader !== "all" ? loader : undefined,
        page * MODPACK_PAGE_SIZE,
        MODPACK_PAGE_SIZE,
        undefined
      );
      setModpackProjects(resp.hits || []);
      setModpackTotalHits(resp.total_hits || 0);
      setModpackPage(page);
    } catch (err) {
      console.error("Modpack search error:", err);
      setError(String(err));
      setModpackProjects([]);
      setModpackTotalHits(0);
    } finally {
      setModpackLoading(false);
    }
  };

  const handleSelectProject = async (project: ModpackProject) => {
    setSelectedProject(project);
    const sanitizedTitle = project.title.replace(/[:\/\\|?*<>"']/g, " ").trim();
    setName(sanitizedTitle || project.title || DEFAULT_SERVER_NAME);
    setVersionsLoading(true);
    setProjectVersions([]);
    setSelectedVersion(null);
    setError(null);

    try {
      const versions = await api.getModpackVersions(project.provider, project.id, undefined);
      setProjectVersions(versions);
      if (versions.length > 0) {
        setSelectedVersion(versions[0]);
      }
    } catch (err) {
      console.error("Failed to load modpack versions:", err);
      setError(`Could not fetch versions for this modpack: ${err}`);
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleCancelAndBack = async () => {
    if (activeInstallId) {
      try {
        await api.cancelModpackInstall(activeInstallId);
      } catch (err) {
        console.error("Cancel failed:", err);
      }
    }
    setLoading(false);
    setActiveInstallId(null);
    setModpackProgress(null);
    setDownloadProgress(null);
    setError(null);
    onCancel();
  };

  const handleCreateStandard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const serverName = name.trim() || DEFAULT_SERVER_NAME;
    const effectiveMcVersion = mcVersion || manifest?.latest?.release || "1.21.4";

    if (minRamGb > maxRamGb) {
      setError("Minimum RAM cannot exceed Maximum RAM");
      return;
    }

    if (!acceptEula) {
      setError("You must review and accept the Minecraft EULA before creating the server.");
      return;
    }

    if (creationMode === "zip" && !importZipPath.trim()) {
      setError("Please specify the path to your server zip archive.");
      return;
    }

    if (creationMode === "directory" && !existingDirPath.trim()) {
      setError("Please specify the path to your existing server directory.");
      return;
    }

    if (creationMode === "fresh" && buildError) {
      setError(`Cannot create server: ${buildError}`);
      return;
    }

    setLoading(true);
    setDownloadProgress({
      status: "fetching_metadata",
      bytes_downloaded: 0,
      message:
        creationMode === "zip"
          ? "Extracting server zip archive..."
          : creationMode === "directory"
          ? "Importing existing server files..."
          : "Resolving server software...",
    });

    try {
      const cleanGroupName = groupName.trim();
      const computedGroupId = cleanGroupName
        ? cleanGroupName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
        : null;
      const effectiveRole =
        stackRole ||
        (serverType === "velocity" || serverType === "bungeecord" ? "proxy" : computedGroupId ? "backend" : null);

      const req: CreateServerRequest = {
        name: serverName,
        server_type: serverType,
        minecraft_version: effectiveMcVersion,
        java_path: javaPath || undefined,
        min_ram_mb: minRamGb * 1024,
        max_ram_mb: maxRamGb * 1024,
        jvm_flags: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200",
        port: Number(port),
        accept_eula: acceptEula,
        online_mode: !isCracked,
        group_id: computedGroupId,
        group_name: cleanGroupName || null,
        stack_role: computedGroupId ? effectiveRole : null,
        enable_bedrock_crossplay:
          creationMode === "fresh" && serverType !== "vanilla" && serverType !== "forge" && serverType !== "quilt"
            ? enableBedrockCrossplay
            : false,
        autostart: autostartOnBoot,
        import_mode: creationMode,
        import_zip_path: creationMode === "zip" ? importZipPath.trim() : undefined,
        existing_dir_path: creationMode === "directory" ? existingDirPath.trim() : undefined,
      };

      const server = await api.createServer(req);
      onServerCreated(server);
    } catch (err) {
      console.error("Server creation failed:", err);
      setError(`Installation failed: ${err}`);
    } finally {
      setLoading(false);
      setDownloadProgress(null);
    }
  };

  const handleInstallModpack = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedProject && !localMrpackPath.trim()) {
      setError("Please select a Modrinth modpack or choose a local .mrpack file.");
      return;
    }

    if (!selectedVersion && !localMrpackPath.trim()) {
      setError("Please select a modpack version to install.");
      return;
    }

    const serverName = name.trim() || selectedProject?.title || DEFAULT_SERVER_NAME;

    if (minRamGb > maxRamGb) {
      setError("Minimum RAM cannot exceed Maximum RAM");
      return;
    }

    if (!acceptEula) {
      setError("You must review and accept the Minecraft EULA before creating the server.");
      return;
    }

    const installId = `install_${Date.now()}`;
    setActiveInstallId(installId);
    setLoading(true);
    setModpackProgress({
      install_id: installId,
      step: "Starting download",
      progress_percent: 5,
      details: "Connecting to Modrinth and preparing server workspace...",
      current_file: null,
      files_completed: 0,
      total_files: 0,
      bytes_downloaded: 0,
      total_bytes: 0,
    });

    try {
      const req: InstallModpackRequest = {
        install_id: installId,
        name: serverName,
        provider: selectedProject ? selectedProject.provider : "local",
        project_id: selectedProject ? selectedProject.id : "local",
        version_id: selectedVersion ? selectedVersion.id : "local",
        download_url: selectedVersion ? selectedVersion.download_url : "",
        port: Number(port),
        min_ram_mb: minRamGb * 1024,
        max_ram_mb: maxRamGb * 1024,
        accept_eula: acceptEula,
        online_mode: !isCracked,
        java_path: javaPath || undefined,
        jvm_flags: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled",
        curseforge_api_key: undefined,
        local_archive_path: localMrpackPath.trim() || undefined,
      };

      const server = await api.installModpackServer(req);
      onServerCreated(server);
    } catch (err) {
      console.error("Modpack install failed:", err);
      setError(`Modpack installation failed: ${err}`);
    } finally {
      setLoading(false);
      setActiveInstallId(null);
      setModpackProgress(null);
    }
  };

  const filteredVersions =
    manifest?.versions.filter((v: MinecraftVersionEntry) => {
      const matchesSearch = v.id.toLowerCase().includes(versionSearch.toLowerCase());
      if (!matchesSearch) return false;
      if (versionCategory === "all") return true;
      if (versionCategory === "release") return v.type === "release";
      if (versionCategory === "snapshot") return v.type === "snapshot";
      if (versionCategory === "old") return v.type.includes("beta") || v.type.includes("alpha");
      return true;
    }) || [];

  const softwareOptions: { type: ServerType; title: string; category: string; desc: string }[] = [
    {
      type: "paper",
      title: "Paper",
      category: "High Performance",
      desc: "Optimized Spigot-compatible software with Bukkit plugins and anti-xray.",
    },
    {
      type: "purpur",
      title: "Purpur",
      category: "Feature Rich",
      desc: "Drop-in Paper fork with extensive gameplay customization.",
    },
    {
      type: "fabric",
      title: "Fabric",
      category: "Mod Loader",
      desc: "Lightweight, fast-updating mod loader with huge optimization & content mods.",
    },
    {
      type: "neoforge",
      title: "NeoForge",
      category: "Mod Loader",
      desc: "Modern community fork of Forge for 1.20.2+ content mods.",
    },
    {
      type: "forge",
      title: "Forge",
      category: "Mod Loader",
      desc: "Classic mod loader supporting extensive tech, magic, and legacy mods.",
    },
    {
      type: "quilt",
      title: "Quilt",
      category: "Mod Loader",
      desc: "Open modular mod loader built with Fabric compatibility.",
    },
    {
      type: "vanilla",
      title: "Vanilla",
      category: "Official",
      desc: "Official unmodded Mojang dedicated server software.",
    },
    {
      type: "velocity",
      title: "Velocity",
      category: "Proxy",
      desc: "High-performance PaperMC proxy for linking multi-server stacks.",
    },
    {
      type: "bungeecord",
      title: "BungeeCord",
      category: "Proxy",
      desc: "Classic multi-server proxy router connecting Lobby & backend realms.",
    },
  ];

  // Shared Runtime, Memory, Access & EULA controls rendered in both Standard & Modpack setup
  const renderResourcesAndConsent = (targetMcVersion: string, idSuffix: string) => {
    const rec = getRecommendedJava(targetMcVersion || "1.21", manifestJavaMajor);
    const matchingJava = findMatchingRuntime(detectedJavas, rec.major);

    return (
      <div className="space-y-4">
        {/* Port & Java */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Server Port</label>
            <input
              type="number"
              min={1024}
              max={65535}
              disabled={loading}
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                Java Runtime
              </span>
              <span className="text-[10px] text-muted-foreground truncate">{rec.reason}</span>
            </label>
            <select
              value={javaPath}
              disabled={loading || downloadingJdkMajor !== null}
              onChange={(e) => setJavaPath(e.target.value)}
              className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50 disabled:opacity-50"
            >
              {detectedJavas.map((j) => (
                <option key={j.path} value={j.path}>
                  {j.vendor} Java {j.major_version} ({j.version_str})
                  {j.major_version === rec.major ? " — Recommended" : ""}
                </option>
              ))}
              {detectedJavas.length === 0 && (
                <option value="">System Default Java (PATH)</option>
              )}
            </select>
          </div>
        </div>

        {/* Missing required Java banner */}
        {!matchingJava && (
          <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-xs text-amber-200">
                  <strong>{rec.label}</strong> is required for Minecraft {targetMcVersion || "latest"}, but not detected.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadJdk(rec.major)}
                disabled={downloadingJdkMajor !== null}
                className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-lg shadow flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {downloadingJdkMajor === rec.major ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Downloading...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Java {rec.major}</span>
                  </>
                )}
              </button>
            </div>

            {downloadingJdkMajor === rec.major && jdkProgress && (
              <div className="space-y-1 pt-1 border-t border-amber-500/20">
                <div className="flex justify-between text-[11px] text-amber-200">
                  <span>{jdkProgress.step}</span>
                  <span className="font-mono">{jdkProgress.percent.toFixed(1)}%</span>
                </div>
                <div className="w-full bg-secondary rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-amber-400 h-1.5 rounded-full transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.max(5, jdkProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            {jdkDownloadError && <p className="text-[11px] text-rose-300">{jdkDownloadError}</p>}
          </div>
        )}

        {/* RAM Allocation */}
        <div className="p-4 bg-secondary/25 border border-border rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-emerald-400" />
              Memory Allocation (RAM)
            </span>
            <span className="text-xs font-mono text-emerald-400 font-bold">
              {minRamGb} GB min / {maxRamGb} GB max
            </span>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={Math.max(64, maxRamGb)}
              step={1}
              disabled={loading}
              value={maxRamGb}
              onChange={(e) => {
                const val = Number(e.target.value);
                setMaxRamGb(val);
                if (minRamGb > val) setMinRamGb(val);
              }}
              className="flex-1 accent-emerald-500 h-2 bg-secondary rounded-lg cursor-pointer disabled:opacity-50"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="number"
                min={1}
                max={1024}
                disabled={loading}
                value={maxRamGb}
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value));
                  setMaxRamGb(val);
                  if (minRamGb > val) setMinRamGb(Math.min(minRamGb, val));
                }}
                className="w-16 bg-background border border-border rounded-lg px-2 py-1 text-xs font-mono text-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-center font-bold"
              />
              <span className="text-xs font-bold text-muted-foreground">GB</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[10px] text-muted-foreground mr-1">Presets:</span>
            {[2, 4, 8, 12, 16, 32, 64, 128].map((ram) => (
              <button
                key={ram}
                type="button"
                disabled={loading}
                onClick={() => {
                  setMaxRamGb(ram);
                  if (minRamGb > ram) setMinRamGb(ram);
                }}
                className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-colors ${
                  maxRamGb === ram
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold"
                    : "bg-secondary text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {ram}G
              </button>
            ))}
          </div>
        </div>

        {/* Cracked / Offline Mode Option */}
        <div className="flex items-start gap-3 p-3 bg-secondary/30 border border-border/70 rounded-xl">
          <input
            type="checkbox"
            id={`cracked-${idSuffix}`}
            disabled={loading}
            checked={isCracked}
            onChange={(e) => setIsCracked(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-border accent-emerald-500 cursor-pointer"
          />
          <label
            htmlFor={`cracked-${idSuffix}`}
            className="text-xs text-muted-foreground leading-snug cursor-pointer select-none"
          >
            <span className="font-semibold text-foreground block mb-0.5">Cracked / Offline Mode</span>
            Allow offline launchers to join (<code className="text-[10px] text-amber-400 font-mono">online-mode=false</code>). Leave unchecked for official Mojang accounts.
          </label>
        </div>

        {/* 1-Click Bedrock Crossplay (GeyserMC + Floodgate) Option */}
        {idSuffix === "std" &&
          creationMode === "fresh" &&
          serverType !== "vanilla" &&
          serverType !== "forge" &&
          serverType !== "quilt" && (
            <div className="flex items-start gap-3 p-3 bg-indigo-950/20 border border-indigo-500/30 rounded-xl">
              <input
                type="checkbox"
                id={`geyser-${idSuffix}`}
                disabled={loading}
                checked={enableBedrockCrossplay}
                onChange={(e) => setEnableBedrockCrossplay(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-border accent-emerald-500 cursor-pointer"
              />
              <label
                htmlFor={`geyser-${idSuffix}`}
                className="text-xs text-muted-foreground leading-snug cursor-pointer select-none"
              >
                <span className="font-semibold text-foreground block mb-0.5">
                  Enable Bedrock Crossplay (GeyserMC + Floodgate)
                </span>
                Auto-install Geyser + Floodgate so console, mobile, and Windows Bedrock players can join on UDP{" "}
                <code className="text-[10px] text-indigo-300 font-mono">19132</code> alongside Java players.
              </label>
            </div>
          )}

        {/* Optional Proxy Stack Group */}
        {idSuffix === "std" && (
          <div className="p-3 bg-secondary/25 border border-border/70 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-foreground">Proxy Stack Group (Optional)</label>
              <input
                type="text"
                disabled={loading}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="e.g. Survival Network"
                className="w-full bg-background/80 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-foreground">Role in Stack</label>
              <select
                value={stackRole}
                disabled={loading}
                onChange={(e) => setStackRole(e.target.value)}
                className="w-full bg-background/80 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="">Auto ({serverType === "velocity" || serverType === "bungeecord" ? "Proxy" : "Backend"})</option>
                <option value="proxy">Proxy (Velocity / BungeeCord)</option>
                <option value="backend">Backend (Lobby / Survival)</option>
              </select>
            </div>
          </div>
        )}

        {/* Per-Server Boot Auto-Start Option */}
        {idSuffix === "std" && (
          <div className="flex items-start gap-3 p-3 bg-secondary/30 border border-border/70 rounded-xl">
            <input
              type="checkbox"
              id={`autostart-${idSuffix}`}
              disabled={loading}
              checked={autostartOnBoot}
              onChange={(e) => setAutostartOnBoot(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-border accent-emerald-500 cursor-pointer"
            />
            <label
              htmlFor={`autostart-${idSuffix}`}
              className="text-xs text-muted-foreground leading-snug cursor-pointer select-none"
            >
              <span className="font-semibold text-foreground block mb-0.5">
                Auto-Start Server on MCSet Launch / PC Boot
              </span>
              Automatically start only this opted-in server when MCSet opens (leave unchecked to keep unused or heavy test servers offline until started manually).
            </label>
          </div>
        )}

        {/* EULA Agreement */}
        <div className="flex items-start gap-3 p-3 bg-secondary/40 border border-border rounded-xl">
          <input
            type="checkbox"
            id={`eula-${idSuffix}`}
            disabled={loading}
            checked={acceptEula}
            onChange={(e) => setAcceptEula(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-border accent-emerald-500 cursor-pointer"
          />
          <label htmlFor={`eula-${idSuffix}`} className="text-xs text-muted-foreground leading-snug cursor-pointer">
            I agree to the{" "}
            <a
              href="https://aka.ms/MinecraftEULA"
              target="_blank"
              rel="noreferrer"
              className="text-emerald-400 underline hover:text-emerald-300"
            >
              Minecraft End User License Agreement (EULA)
            </a>{" "}
            on behalf of this server profile.
          </label>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden p-6 space-y-4">
      {/* Top Inline View Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCancelAndBack}
            className="p-2 rounded-lg bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground border border-border transition-colors"
            title="Back to Servers"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Create New Server</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Deploy Paper, Purpur, Fabric, NeoForge, Forge, Quilt, Vanilla, import archives, or install Modrinth modpacks
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="bg-secondary/80 p-1 rounded-xl border border-border flex items-center gap-1">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setError(null);
              setMainCategory("standard");
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
              mainCategory === "standard"
                ? "bg-card text-emerald-400 shadow-sm border border-emerald-500/30"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>Vanilla &amp; Custom Server</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setError(null);
              setMainCategory("modpack");
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
              mainCategory === "modpack"
                ? "bg-card text-emerald-400 shadow-sm border border-emerald-500/30"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Modpack Server</span>
          </button>
        </div>
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-rose-400 hover:text-rose-200 font-bold">
            &times;
          </button>
        </div>
      )}

      {/* Main Content Container */}
      <div className="flex-1 overflow-y-auto pr-1">
        {mainCategory === "modpack" ? (
          /* =================================================================== */
          /* MODE A: MODPACK SERVER WORKFLOW (Modrinth .mrpack)                  */
          /* =================================================================== */
          <div className="bg-card border border-border rounded-xl p-6 space-y-5">
            {loading && modpackProgress && (
              <div className="p-4 bg-emerald-950/40 border border-emerald-500/40 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                    <span className="text-xs font-bold text-emerald-300">
                      Step: {modpackProgress.step}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {Math.round(modpackProgress.progress_percent)}%
                  </span>
                </div>

                <div className="w-full bg-secondary/80 rounded-full h-2.5 overflow-hidden border border-border">
                  <div
                    className="bg-emerald-500 h-2.5 transition-all duration-300 rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(3, modpackProgress.progress_percent))}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="truncate max-w-[450px]">{modpackProgress.details}</span>
                  {modpackProgress.total_files > 0 && (
                    <span className="font-mono text-emerald-400/90 font-semibold shrink-0">
                      {modpackProgress.files_completed} / {modpackProgress.total_files} mods
                    </span>
                  )}
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleCancelAndBack}
                    className="px-3 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 rounded-lg text-xs font-semibold transition-colors"
                  >
                    Cancel Installation
                  </button>
                </div>
              </div>
            )}

            {!selectedProject ? (
              <div className="space-y-4">
                {/* Modrinth Header + Local .mrpack Import */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      <span>Modrinth Catalogue</span>
                      <span className="text-[10px] opacity-80 font-mono font-normal">.mrpack</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      1-click server setup powered by <code className="font-mono text-emerald-400">mrpack-install</code>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const path = await api.pickLocalFile({
                          title: "Select Modrinth Modpack (.mrpack)",
                          filterName: "Modrinth Modpacks (*.mrpack)",
                          extensions: ["mrpack"],
                        });
                        if (path && path.trim()) {
                          const trimmed = path.trim();
                          setLocalMrpackPath(trimmed);
                          const fileName = trimmed.split(/[\\/]/).pop() || DEFAULT_SERVER_NAME;
                          const cleanName = fileName.replace(/\.mrpack$/i, "").replace(/[-_]/g, " ").trim();
                          setSelectedProject({
                            id: "local_import",
                            slug: "local-modpack",
                            title: cleanName || DEFAULT_SERVER_NAME,
                            description: `Imported from ${trimmed}`,
                            author: "Local .mrpack",
                            downloads: 1,
                            follows: 0,
                            categories: ["modpack"],
                            loaders: ["fabric", "forge", "neoforge", "quilt"],
                            game_versions: ["Any"],
                            provider: "local",
                          });
                          setName(cleanName || DEFAULT_SERVER_NAME);
                        }
                      } catch (err) {
                        console.error("Failed to select local .mrpack file:", err);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-emerald-400 hover:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Browse Local .mrpack...
                  </button>
                </div>

                {/* Search & Filters */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
                    <input
                      type="text"
                      placeholder="Search Modrinth modpacks (e.g. Cobblemon, Better MC, Fabulously Optimized)..."
                      value={modpackQuery}
                      onChange={(e) => setModpackQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          setModpackPage(0);
                          fetchModpacks(0, modpackQuery, modpackLoaderFilter, modpackVersionFilter);
                        }
                      }}
                      className="w-full bg-secondary/60 border border-border rounded-lg pl-9 pr-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                    />
                  </div>

                  <select
                    value={modpackLoaderFilter}
                    onChange={(e) => {
                      setModpackLoaderFilter(e.target.value);
                      setModpackPage(0);
                      fetchModpacks(0, modpackQuery, e.target.value, modpackVersionFilter);
                    }}
                    className="bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-semibold"
                  >
                    <option value="all">All Loaders</option>
                    <option value="fabric">Fabric</option>
                    <option value="forge">Forge</option>
                    <option value="neoforge">NeoForge</option>
                    <option value="quilt">Quilt</option>
                  </select>

                  <input
                    type="text"
                    placeholder="MC Ver (e.g. 1.21.1)"
                    value={modpackVersionFilter}
                    onChange={(e) => setModpackVersionFilter(e.target.value)}
                    onBlur={() => {
                      setModpackPage(0);
                      fetchModpacks(0, modpackQuery, modpackLoaderFilter, modpackVersionFilter);
                    }}
                    className="w-32 bg-secondary/60 border border-border rounded-lg px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono"
                  />

                  <button
                    type="button"
                    onClick={() => {
                      setModpackPage(0);
                      fetchModpacks(0, modpackQuery, modpackLoaderFilter, modpackVersionFilter);
                    }}
                    disabled={modpackLoading}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-background font-bold text-xs rounded-lg flex items-center gap-1.5 transition-all shadow-sm"
                  >
                    {modpackLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Search</span>
                  </button>
                </div>

                {/* Modpack Grid */}
                {modpackLoading ? (
                  <div className="py-16 text-center space-y-3">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto text-emerald-400" />
                    <p className="text-xs text-muted-foreground font-mono">
                      Querying Modrinth modpack index...
                    </p>
                  </div>
                ) : modpackProjects.length === 0 ? (
                  <div className="py-14 text-center space-y-2 border border-dashed border-border rounded-xl">
                    <Package className="w-8 h-8 mx-auto text-muted-foreground opacity-50" />
                    <p className="text-xs font-semibold text-foreground">No modpacks found</p>
                    <p className="text-[11px] text-muted-foreground">
                      Try another search term or click Browse Local .mrpack...
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {modpackProjects.map((pack) => (
                      <div
                        key={pack.id}
                        onClick={() => handleSelectProject(pack)}
                        className="p-4 bg-secondary/30 hover:bg-secondary/60 border border-border hover:border-emerald-500/40 rounded-xl cursor-pointer transition-all flex flex-col justify-between space-y-3 group"
                      >
                        <div className="flex items-start gap-3">
                          {pack.icon_url ? (
                            <>
                              <img
                                src={pack.icon_url}
                                alt={pack.title}
                                className="w-12 h-12 rounded-lg object-cover shrink-0 bg-background border border-border group-hover:scale-105 transition-transform"
                                onError={(e) => {
                                  (e.currentTarget as HTMLElement).style.display = "none";
                                  const fallback = (e.currentTarget as HTMLElement).parentElement?.querySelector(".fallback-pack-icon");
                                  if (fallback) (fallback as HTMLElement).classList.remove("hidden");
                                }}
                              />
                              <div className="fallback-pack-icon hidden w-12 h-12 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                                <Package className="w-6 h-6" />
                              </div>
                            </>
                          ) : (
                            <div className="w-12 h-12 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                              <Package className="w-6 h-6" />
                            </div>
                          )}

                          <div className="flex-1 min-w-0">
                            <h4 className="text-xs font-bold text-foreground truncate group-hover:text-emerald-400 transition-colors">
                              {pack.title}
                            </h4>
                            <p className="text-[10px] text-muted-foreground">by {pack.author}</p>
                            <p className="text-[11px] text-muted-foreground line-clamp-2 mt-1 leading-snug">
                              {pack.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-border/50 text-[10px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {pack.loaders.slice(0, 2).map((l) => (
                              <span
                                key={l}
                                className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono uppercase"
                              >
                                {l}
                              </span>
                            ))}
                            {pack.game_versions.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground font-mono">
                                MC {pack.game_versions[0]}
                              </span>
                            )}
                          </div>
                          <span className="text-muted-foreground font-mono">
                            {(pack.downloads || 0).toLocaleString()} dl
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Pagination */}
                <div className="pt-3 border-t border-border flex items-center justify-between gap-3">
                  <div className="text-xs text-muted-foreground">
                    {modpackTotalHits > 0 ? (
                      <>
                        Showing{" "}
                        <span className="font-semibold text-foreground">
                          {modpackPage * MODPACK_PAGE_SIZE + 1}
                        </span>
                        {" - "}
                        <span className="font-semibold text-foreground">
                          {Math.min((modpackPage + 1) * MODPACK_PAGE_SIZE, modpackTotalHits)}
                        </span>{" "}
                        of{" "}
                        <span className="font-semibold text-foreground">
                          {modpackTotalHits.toLocaleString()}
                        </span>{" "}
                        modpacks
                      </>
                    ) : (
                      "No modpacks found"
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={modpackPage === 0 || modpackLoading}
                      onClick={() => fetchModpacks(modpackPage - 1, modpackQuery, modpackLoaderFilter, modpackVersionFilter)}
                      className="px-3 py-1.5 text-xs bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg font-semibold disabled:opacity-40 transition-colors"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-mono px-2 text-foreground">
                      Page {modpackPage + 1} of {Math.max(1, Math.ceil(modpackTotalHits / MODPACK_PAGE_SIZE))}
                    </span>
                    <button
                      type="button"
                      disabled={(modpackPage + 1) * MODPACK_PAGE_SIZE >= modpackTotalHits || modpackLoading}
                      onClick={() => fetchModpacks(modpackPage + 1, modpackQuery, modpackLoaderFilter, modpackVersionFilter)}
                      className="px-3 py-1.5 text-xs bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg font-semibold disabled:opacity-40 transition-colors"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Selected Modpack Configuration */
              <form onSubmit={handleInstallModpack} className="space-y-5 animate-in fade-in">
                <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {selectedProject.icon_url && (
                      <img
                        src={selectedProject.icon_url}
                        alt={selectedProject.title}
                        className="w-10 h-10 rounded-lg object-cover bg-background border border-border"
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                      />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-foreground">{selectedProject.title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 uppercase font-mono font-semibold">
                          {selectedProject.provider === "local" ? ".mrpack" : selectedProject.provider}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Author: {selectedProject.author} • Choose release version and server settings below
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!loading) {
                        setSelectedProject(null);
                        setSelectedVersion(null);
                        setLocalMrpackPath("");
                      }
                    }}
                    disabled={loading}
                    className="px-3 py-1.5 text-xs bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg font-semibold transition-colors"
                  >
                    Change Modpack
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-foreground">
                        Server Name{" "}
                        <span className="text-[10px] text-muted-foreground font-normal">
                          (defaults to &quot;{selectedProject.title || DEFAULT_SERVER_NAME}&quot; if blank)
                        </span>
                      </label>
                      <input
                        type="text"
                        disabled={loading}
                        placeholder={selectedProject.title || DEFAULT_SERVER_NAME}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full bg-secondary/60 border border-border rounded-lg px-3.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                      />
                    </div>

                    {selectedProject.provider !== "local" && (
                      <div className="space-y-2 p-4 bg-secondary/30 border border-border rounded-xl">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                            <FileCode className="w-3.5 h-3.5 text-emerald-400" />
                            Select Modpack Release Version
                          </label>
                          {versionsLoading && (
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin text-emerald-400" />
                              Fetching versions...
                            </span>
                          )}
                        </div>

                        {projectVersions.length > 0 ? (
                          <div className="grid grid-cols-1 gap-1.5 max-h-60 overflow-y-auto pr-1">
                            {projectVersions.map((v) => (
                              <div
                                key={v.id}
                                onClick={() => setSelectedVersion(v)}
                                className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                                  selectedVersion?.id === v.id
                                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-semibold"
                                    : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate">
                                  <span className="font-mono">{v.version_number || v.name}</span>
                                  {v.game_versions.length > 0 && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                                      MC {v.game_versions.join(", ")}
                                    </span>
                                  )}
                                  {v.loaders.length > 0 && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 uppercase font-mono">
                                      {v.loaders.join(", ")}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] font-mono opacity-80 shrink-0">
                                  {v.file_size ? `${(v.file_size / (1024 * 1024)).toFixed(1)} MB` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : !versionsLoading ? (
                          <p className="text-[11px] text-muted-foreground py-2">
                            No explicit version catalog returned.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div>
                    {renderResourcesAndConsent(
                      selectedVersion?.game_versions?.[0] ||
                        modpackVersionFilter ||
                        manifest?.latest?.release ||
                        "1.21.4",
                      "modpack"
                    )}
                  </div>
                </div>

                <div className="border-t border-border pt-4 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProject(null);
                      setSelectedVersion(null);
                      setLocalMrpackPath("");
                    }}
                    disabled={loading}
                    className="px-4 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Back to Modpacks
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !acceptEula}
                    className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-background font-bold text-xs rounded-xl flex items-center gap-2 shadow-md shadow-emerald-500/20 transition-all disabled:opacity-50"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Installing Modpack Server...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>Install Modpack Server</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* =================================================================== */
          /* MODE B: STANDARD / CUSTOM SERVER WORKFLOW                           */
          /* =================================================================== */
          <form onSubmit={handleCreateStandard} className="space-y-5">
            {loading && downloadProgress && (
              <div className="p-4 bg-emerald-950/40 border border-emerald-500/40 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-300 flex items-center gap-2">
                    <Download className="w-4 h-4 animate-bounce text-emerald-400" />
                    {downloadProgress.status === "verifying"
                      ? "Verifying Checksum..."
                      : downloadProgress.status === "installing"
                      ? "Running Server Installer..."
                      : "Downloading Server Software..."}
                  </span>
                  {downloadProgress.progress_percent !== undefined &&
                    downloadProgress.progress_percent !== null && (
                      <span className="text-xs font-mono text-emerald-400">
                        {Math.round(downloadProgress.progress_percent)}%
                      </span>
                    )}
                </div>

                <div className="w-full bg-secondary/80 rounded-full h-2 overflow-hidden border border-border">
                  <div
                    className="bg-emerald-500 h-2 transition-all duration-300 rounded-full"
                    style={{
                      width: `${
                        downloadProgress.progress_percent !== undefined &&
                        downloadProgress.progress_percent !== null
                          ? Math.min(100, Math.max(5, downloadProgress.progress_percent))
                          : 100
                      }%`,
                    }}
                  />
                </div>

                <p className="text-[11px] text-muted-foreground">{downloadProgress.message}</p>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* LEFT COLUMN: Source, Software Engine & Version Catalogue */}
              <div className="lg:col-span-7 bg-card border border-border rounded-xl p-5 space-y-5">
                {/* Installation Source Mode */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span>Installation &amp; Source Mode</span>
                    <span className="text-[10px] text-muted-foreground">Select how to initialize this server</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreationMode("fresh")}
                      disabled={loading}
                      className={`flex flex-col items-center gap-1 p-3 rounded-xl border text-xs font-semibold transition-all ${
                        creationMode === "fresh"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-sm"
                          : "bg-secondary/40 text-muted-foreground hover:text-foreground border-border hover:bg-secondary/70"
                      }`}
                    >
                      <Server className="w-4 h-4 text-emerald-400" />
                      <span>Software Catalogue</span>
                      <span className="text-[10px] font-normal opacity-75">Automated builds</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCreationMode("zip")}
                      disabled={loading}
                      className={`flex flex-col items-center gap-1 p-3 rounded-xl border text-xs font-semibold transition-all ${
                        creationMode === "zip"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-sm"
                          : "bg-secondary/40 text-muted-foreground hover:text-foreground border-border hover:bg-secondary/70"
                      }`}
                    >
                      <Archive className="w-4 h-4 text-sky-400" />
                      <span>Upload ZIP</span>
                      <span className="text-[10px] font-normal opacity-75">Unpack server zip</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCreationMode("directory")}
                      disabled={loading}
                      className={`flex flex-col items-center gap-1 p-3 rounded-xl border text-xs font-semibold transition-all ${
                        creationMode === "directory"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-sm"
                          : "bg-secondary/40 text-muted-foreground hover:text-foreground border-border hover:bg-secondary/70"
                      }`}
                    >
                      <Folder className="w-4 h-4 text-amber-400" />
                      <span>Existing Folder</span>
                      <span className="text-[10px] font-normal opacity-75">Import local directory</span>
                    </button>
                  </div>

                  {creationMode === "zip" && (
                    <div className="pt-2 space-y-1.5 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-foreground flex items-center gap-1.5">
                          <Archive className="w-3.5 h-3.5 text-sky-400" />
                          Server ZIP Archive <span className="text-sky-400">*</span>
                        </label>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={async () => {
                            try {
                              const file = await api.pickLocalFile({
                                title: "Select Server ZIP Archive",
                                filterName: "ZIP Archives (*.zip)",
                                extensions: ["zip"],
                                directory: false,
                              });
                              if (file) {
                                setImportZipPath(file);
                                if (!name.trim()) {
                                  const base = file.split(/[\\/]/).pop()?.replace(/\.zip$/i, "") || "";
                                  if (base) setName(base.replace(/[-_]/g, " "));
                                }
                              }
                            } catch (err) {
                              console.error("Failed to select ZIP archive:", err);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 hover:text-sky-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Browse ZIP File...
                        </button>
                      </div>
                      <input
                        type="text"
                        disabled={loading}
                        placeholder="Click 'Browse ZIP File...' or enter full path"
                        value={importZipPath}
                        onChange={(e) => setImportZipPath(e.target.value)}
                        className="w-full bg-background/80 border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
                      />
                    </div>
                  )}

                  {creationMode === "directory" && (
                    <div className="pt-2 space-y-1.5 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-foreground flex items-center gap-1.5">
                          <Folder className="w-3.5 h-3.5 text-amber-400" />
                          Existing Server Directory <span className="text-amber-400">*</span>
                        </label>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={async () => {
                            try {
                              const folder = await api.pickLocalFile({
                                title: "Select Existing Minecraft Server Folder",
                                directory: true,
                              });
                              if (folder) {
                                setExistingDirPath(folder);
                                if (!name.trim()) {
                                  const base = folder.split(/[\\/]/).pop() || "";
                                  if (base) setName(base.replace(/[-_]/g, " "));
                                }
                              }
                            } catch (err) {
                              console.error("Failed to select server folder:", err);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-400 hover:text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Browse Server Folder...
                        </button>
                      </div>
                      <input
                        type="text"
                        disabled={loading}
                        placeholder="Click 'Browse Server Folder...' or enter folder path"
                        value={existingDirPath}
                        onChange={(e) => setExistingDirPath(e.target.value)}
                        className="w-full bg-background/80 border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                  )}
                </div>

                {/* Software Provider Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-emerald-400" />
                    Select Software Provider
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {softwareOptions.map((opt) => {
                      const isSelected = serverType === opt.type;
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          disabled={loading}
                          onClick={() => setServerType(opt.type)}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            isSelected
                              ? "bg-emerald-500/10 border-emerald-500/50 shadow-sm"
                              : "bg-secondary/30 border-border hover:border-muted-foreground/40 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold text-xs text-foreground">{opt.title}</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground uppercase font-mono">
                              {opt.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dynamic Minecraft Version Catalogue */}
                <div className="space-y-2.5 p-4 bg-secondary/20 border border-border rounded-xl">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <FileCode className="w-3.5 h-3.5 text-emerald-400" />
                      Minecraft Version Catalogue
                      {manifest?.latest?.release && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                          Latest: {manifest.latest.release}
                        </span>
                      )}
                    </label>
                    <div className="flex items-center gap-2">
                      {manifest?.is_stale && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          Offline Cache
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => loadVersions(true)}
                        disabled={manifestLoading || loading}
                        className="text-[11px] text-muted-foreground hover:text-emerald-400 flex items-center gap-1 transition-colors disabled:opacity-50"
                        title="Force refresh version catalogue from Mojang"
                      >
                        <RefreshCw className={`w-3 h-3 ${manifestLoading ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center bg-secondary/60 rounded-lg p-0.5 border border-border text-[11px]">
                      {(["release", "snapshot", "all"] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setVersionCategory(cat)}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors capitalize ${
                            versionCategory === cat
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                      <input
                        type="text"
                        placeholder="Search versions..."
                        value={versionSearch}
                        onChange={(e) => setVersionSearch(e.target.value)}
                        className="w-full bg-secondary/60 border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto p-1.5 bg-background/50 border border-border rounded-lg">
                    {manifestLoading && filteredVersions.length === 0 ? (
                      <div className="col-span-full py-6 text-center text-xs text-muted-foreground">
                        Fetching Mojang version manifest...
                      </div>
                    ) : (
                      filteredVersions.map((v) => {
                        const isLatest = manifest?.latest?.release === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={loading}
                            onClick={() => setMcVersion(v.id)}
                            className={`px-2 py-1.5 rounded text-xs font-mono text-left transition-colors flex items-center justify-between ${
                              mcVersion === v.id
                                ? "bg-emerald-500 text-background font-bold shadow-sm"
                                : "hover:bg-secondary/70 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <span className="truncate">{v.id}</span>
                            {isLatest ? (
                              <span
                                className={`text-[9px] px-1 rounded font-sans font-semibold ${
                                  mcVersion === v.id
                                    ? "bg-emerald-950/50 text-emerald-100"
                                    : "bg-emerald-500/20 text-emerald-300"
                                }`}
                              >
                                latest
                              </span>
                            ) : (
                              v.type === "release" && (
                                <span
                                  className={`text-[9px] px-1 rounded ${
                                    mcVersion === v.id
                                      ? "bg-emerald-900/60 text-emerald-200"
                                      : "bg-emerald-500/10 text-emerald-400"
                                  }`}
                                >
                                  rel
                                </span>
                              )
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Server Name, Build Resolution, Resources & Deploy */}
              <div className="lg:col-span-5 bg-card border border-border rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-4">
                  {/* Server Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span>Server Name</span>
                      <span className="text-[10px] text-muted-foreground font-normal">
                        Defaults to &quot;Minecraft Server&quot; if blank
                      </span>
                    </label>
                    <input
                      type="text"
                      disabled={loading}
                      placeholder="Minecraft Server"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full bg-secondary/60 border border-border rounded-lg px-3.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50 disabled:opacity-50"
                    />
                  </div>

                  {/* Software Resolution Status */}
                  {creationMode === "fresh" && (
                    <div className="p-3.5 bg-secondary/30 border border-border rounded-xl space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          Software Build Resolution
                        </span>
                        {resolvingBuild && (
                          <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                            <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" />
                            Resolving...
                          </span>
                        )}
                      </div>

                      {resolvedBuild && !resolvingBuild && (
                        <div className="space-y-1 pt-1 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Artifact:</span>
                            <span className="font-mono text-emerald-400 truncate">
                              {resolvedBuild.build_id} ({resolvedBuild.filename})
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Source:</span>
                            <span className="font-mono text-foreground truncate">
                              {new URL(resolvedBuild.download_url).hostname}
                            </span>
                          </div>
                          {resolvedBuild.checksum_value && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground">
                                {resolvedBuild.checksum_type?.toUpperCase()}:
                              </span>
                              <span className="font-mono text-muted-foreground truncate">
                                {resolvedBuild.checksum_value.slice(0, 16)}...
                              </span>
                            </div>
                          )}
                          <div className="flex items-center gap-1.5 text-emerald-400 pt-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Compatible build verified for Minecraft {mcVersion}</span>
                          </div>
                        </div>
                      )}

                      {buildError && !resolvingBuild && (
                        <div className="p-2.5 bg-rose-500/15 border border-rose-500/30 rounded text-rose-300 text-[11px] flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                          <div>
                            <p className="font-medium">Software Compatibility Error</p>
                            <p className="text-rose-200/80 mt-0.5">{buildError}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {renderResourcesAndConsent(mcVersion || manifest?.latest?.release || "1.21.4", "standard")}
                </div>

                {/* Submit Footer */}
                <div className="border-t border-border pt-4 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={handleCancelAndBack}
                    className="px-4 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading || (creationMode === "fresh" && (!resolvedBuild || !!buildError)) || !acceptEula}
                    className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-background font-bold text-xs rounded-xl flex items-center gap-2 shadow-md shadow-emerald-500/20 transition-all disabled:opacity-50"
                  >
                    {loading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Deploying Server...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Create Server</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
