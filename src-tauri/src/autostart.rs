use anyhow::{Result, anyhow};
#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::path::Path;

fn resolve_clean_exe_path() -> Result<String> {
    let exe = std::env::current_exe()
        .map_err(|e| anyhow!("Failed resolving current executable path: {}", e))?;
    let raw = exe.to_string_lossy().to_string();
    let cleaned = raw
        .strip_prefix(r"\\?\UNC\")
        .map(|s| format!(r"\\{}", s))
        .or_else(|| raw.strip_prefix(r"\\?\").map(|s| s.to_string()))
        .unwrap_or(raw);
    if cleaned.contains('\n') || cleaned.contains('\r') || cleaned.contains('"') {
        return Err(anyhow!("Executable path contains unsafe control/quote characters"));
    }
    Ok(cleaned)
}

pub fn format_windows_run_value(exe_path: &str) -> String {
    format!("\"{}\" --minimized", exe_path)
}

pub fn build_linux_desktop_entry(exe_path: &str) -> String {
    let escaped = exe_path
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('%', "%%");
    format!(
        "[Desktop Entry]\nType=Application\nVersion=1.0\nName=MCSet\nComment=Minecraft Server Management Background Service\nExec=\"{}\" --minimized\nTerminal=false\nCategories=Game;Utility;\nX-GNOME-Autostart-enabled=true\n",
        escaped
    )
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub fn build_macos_launch_agent_plist(exe_path: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key>\n  <string>com.mcset.desktop</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>{}</string>\n    <string>--minimized</string>\n  </array>\n  <key>RunAtLoad</key>\n  <true/>\n  <key>KeepAfterLastWindowClosed</key>\n  <true/>\n</dict>\n</plist>\n",
        xml_escape(exe_path)
    )
}

pub fn is_launch_at_login_supported() -> bool {
    cfg!(any(
        target_os = "windows",
        target_os = "linux",
        target_os = "macos"
    ))
}

pub fn is_launch_at_login_enabled() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let out = std::process::Command::new("reg.exe")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "MCSet",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        return out.map(|o| o.status.success()).unwrap_or(false);
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(cfg) = dirs::config_dir() {
            return cfg.join("autostart").join("mcset.desktop").is_file();
        }
        return false;
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = dirs::home_dir() {
            return home
                .join("Library")
                .join("LaunchAgents")
                .join("com.mcset.desktop.plist")
                .is_file();
        }
        return false;
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        false
    }
}

pub fn set_launch_at_login(enabled: bool) -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if enabled {
            let exe = resolve_clean_exe_path()?;
            let val = format_windows_run_value(&exe);
            let out = std::process::Command::new("reg.exe")
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "MCSet",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &val,
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| anyhow!("Failed running reg.exe: {}", e))?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Failed adding Windows startup entry: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
        } else if is_launch_at_login_enabled() {
            let out = std::process::Command::new("reg.exe")
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "MCSet",
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| anyhow!("Failed running reg.exe: {}", e))?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Failed removing Windows startup entry: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
        }
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let cfg = dirs::config_dir()
            .ok_or_else(|| anyhow!("Could not resolve XDG config directory"))?;
        let autostart_dir = cfg.join("autostart");
        let desktop_file = autostart_dir.join("mcset.desktop");
        if enabled {
            let exe = resolve_clean_exe_path()?;
            std::fs::create_dir_all(&autostart_dir)?;
            let content = build_linux_desktop_entry(&exe);
            std::fs::write(&desktop_file, content)?;
        } else if Path::new(&desktop_file).exists() {
            std::fs::remove_file(&desktop_file)?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let home = dirs::home_dir()
            .ok_or_else(|| anyhow!("Could not resolve user home directory"))?;
        let agents_dir = home.join("Library").join("LaunchAgents");
        let plist_file = agents_dir.join("com.mcset.desktop.plist");
        if enabled {
            let exe = resolve_clean_exe_path()?;
            std::fs::create_dir_all(&agents_dir)?;
            let content = build_macos_launch_agent_plist(&exe);
            std::fs::write(&plist_file, content)?;
        } else if Path::new(&plist_file).exists() {
            std::fs::remove_file(&plist_file)?;
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        let _ = enabled;
        Err(anyhow!("Launch at OS login is not supported on this platform"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_autostart_manifest_generators() {
        let win = format_windows_run_value(r"C:\Program Files\MCSet\mcset.exe");
        assert_eq!(win, "\"C:\\Program Files\\MCSet\\mcset.exe\" --minimized");

        let linux = build_linux_desktop_entry("/usr/bin/mcset");
        assert!(linux.contains("[Desktop Entry]"));
        assert!(linux.contains("Exec=\"/usr/bin/mcset\" --minimized"));
        assert!(linux.contains("X-GNOME-Autostart-enabled=true"));

        let mac = build_macos_launch_agent_plist("/Applications/MCSet & Tools/mcset");
        assert!(mac.contains("<string>/Applications/MCSet &amp; Tools/mcset</string>"));
        assert!(mac.contains("<string>--minimized</string>"));
        assert!(mac.contains("<key>RunAtLoad</key>"));
    }
}
