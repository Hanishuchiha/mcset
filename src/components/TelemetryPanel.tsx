import React, { useEffect, useState } from "react";
import { Activity, Cpu, HardDrive, RefreshCw, Gauge } from "lucide-react";
import { ServerTelemetryPoint } from "../types";
import { api } from "../lib/api";

interface TelemetryPanelProps {
  serverId: string;
  maxRamMb: number;
  isRunning: boolean;
}

const Sparkline: React.FC<{
  values: number[];
  maxVal: number;
  stroke: string;
  fill: string;
}> = ({ values, maxVal, stroke, fill }) => {
  const w = 220;
  const h = 44;
  const safeMax = Math.max(maxVal, 1);

  if (values.length === 0) {
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-11 opacity-40" aria-hidden="true">
        <line x1="0" y1={h - 4} x2={w} y2={h - 4} stroke={stroke} strokeWidth="1.5" strokeDasharray="4 4" />
      </svg>
    );
  }

  const pts = values.map((v, idx) => {
    const x = values.length === 1 ? w : (idx / (values.length - 1)) * w;
    const clamped = Math.min(Math.max(v, 0), safeMax);
    const y = h - 4 - (clamped / safeMax) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${pts.join(" L ")}`;
  const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-11" aria-hidden="true">
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({
  serverId,
  maxRamMb,
  isRunning,
}) => {
  const [points, setPoints] = useState<ServerTelemetryPoint[]>([]);
  const [probingTps, setProbingTps] = useState(false);

  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    setPoints([]);
    api
      .getTelemetryHistory(serverId)
      .then((hist) => {
        if (active && Array.isArray(hist)) {
          setPoints(hist.slice(-60));
        }
      })
      .catch(() => {});

    api
      .subscribeServerTelemetry(serverId, (pt) => {
        if (!active) return;
        setPoints((prev) => {
          const next = [...prev, pt];
          return next.length > 60 ? next.slice(next.length - 60) : next;
        });
      })
      .then((cleanup) => {
        unsub = cleanup;
      });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [serverId]);

  const latest = points[points.length - 1];
  const ramValues = points.map((p) => p.memory_used_mb);
  const cpuValues = points.map((p) => p.cpu_percent);
  const tpsValues = points.map((p) => p.tps ?? 20.0);

  const curRam = latest ? latest.memory_used_mb : 0;
  const curCpu = latest ? latest.cpu_percent : 0;
  const curTps = latest?.tps ?? (isRunning ? 20.0 : null);
  const curMspt = latest?.mspt ?? null;

  const tpsColor =
    curTps === null
      ? "text-muted-foreground"
      : curTps >= 19.0
      ? "text-emerald-400"
      : curTps >= 16.0
      ? "text-amber-400"
      : "text-rose-400";

  const handleProbeTps = async () => {
    setProbingTps(true);
    try {
      await api.triggerTpsProbe(serverId);
    } catch {
      // Ignored if console isn't accepting input yet
    } finally {
      window.setTimeout(() => setProbingTps(false), 600);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {/* Memory Card */}
      <div className="bg-card/90 border border-border rounded-xl p-3.5 space-y-2 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
            JVM RAM Usage
          </span>
          <span className="font-mono text-xs font-bold text-foreground">
            {isRunning ? `${Math.round(curRam)} MB` : "0 MB"}{" "}
            <span className="text-muted-foreground font-normal">/ {maxRamMb} MB</span>
          </span>
        </div>
        <Sparkline
          values={ramValues}
          maxVal={Math.max(maxRamMb, 512)}
          stroke="#10b981"
          fill="rgba(16, 185, 129, 0.14)"
        />
      </div>

      {/* CPU Card */}
      <div className="bg-card/90 border border-border rounded-xl p-3.5 space-y-2 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            CPU Utilization
          </span>
          <span className="font-mono text-xs font-bold text-sky-300">
            {isRunning ? `${curCpu.toFixed(1)}%` : "0.0%"}
          </span>
        </div>
        <Sparkline
          values={cpuValues}
          maxVal={100}
          stroke="#38bdf8"
          fill="rgba(56, 189, 248, 0.14)"
        />
      </div>

      {/* TPS & MSPT Card */}
      <div className="bg-card/90 border border-border rounded-xl p-3.5 space-y-2 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-amber-400" />
            TPS / MSPT
          </span>
          <div className="flex items-center gap-2">
            <span className={`font-mono text-xs font-bold ${tpsColor}`}>
              {curTps !== null ? `${curTps.toFixed(1)} TPS` : "Idle"}
              {curMspt !== null ? ` · ${curMspt.toFixed(1)}ms` : ""}
            </span>
            {isRunning && (
              <button
                type="button"
                onClick={handleProbeTps}
                disabled={probingTps}
                title="Query /tps in server console to refresh tick rate"
                className="p-1 rounded border border-border bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${probingTps ? "animate-spin text-emerald-400" : ""}`} />
              </button>
            )}
          </div>
        </div>
        <Sparkline
          values={tpsValues}
          maxVal={20}
          stroke="#f59e0b"
          fill="rgba(245, 158, 11, 0.14)"
        />
        {!isRunning && (
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Activity className="w-3 h-3" />
            <span>Start server to stream live telemetry</span>
          </div>
        )}
      </div>
    </div>
  );
};
