import React, { useEffect, useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { isTauriRuntime } from "../lib/api";

interface TitleBarProps {
  activeServerName?: string | null;
}

export const TitleBar: React.FC<TitleBarProps> = ({ activeServerName }) => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        setIsMaximized(await win.isMaximized().catch(() => false));
        unlisten = await win.onResized(async () => {
          setIsMaximized(await win.isMaximized().catch(() => false));
        });
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  if (!isTauriRuntime()) return null;

  const handleMinimize = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().minimize();
    } catch {}
  };

  const handleToggleMaximize = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized().catch(() => false));
    } catch {}
  };

  const handleClose = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch {}
  };

  return (
    <header
      data-tauri-drag-region
      className="h-8 w-full bg-[#070b12] border-b border-border/70 flex items-center justify-between select-none shrink-0 z-40"
    >
      <div
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="flex-1 h-full flex items-center gap-2.5 px-3 min-w-0"
      >
        {activeServerName ? (
          <span
            data-tauri-drag-region
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-medium text-emerald-300 truncate max-w-xs"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="truncate">{activeServerName}</span>
          </span>
        ) : null}
      </div>

      <div className="flex items-center h-full shrink-0">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize window"
          className="h-full w-11 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          aria-label={isMaximized ? "Restore window" : "Maximize window"}
          className="h-full w-11 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors"
        >
          {isMaximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close window"
          className="h-full w-11 flex items-center justify-center text-muted-foreground hover:text-white hover:bg-rose-600/90 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
