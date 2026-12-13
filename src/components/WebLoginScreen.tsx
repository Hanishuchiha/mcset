import React, { useEffect, useState } from "react";
import { Shield, Lock, Loader2, AlertTriangle, Server, UserPlus } from "lucide-react";
import { webAuth } from "../lib/api";
import { WebSessionUser } from "../types";

interface WebLoginScreenProps {
  onSignedIn: (user: WebSessionUser) => void;
}

export const WebLoginScreen: React.FC<WebLoginScreenProps> = ({ onSignedIn }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [backendUnreachable, setBackendUnreachable] = useState(false);

  useEffect(() => {
    webAuth
      .status()
      .then((st) => {
        setNeedsSetup(st.needs_setup);
        setBackendUnreachable(false);
      })
      .catch(() => {
        setBackendUnreachable(true);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = needsSetup
        ? await webAuth.setupAdmin(username.trim(), password)
        : await webAuth.login(username.trim(), password);
      onSignedIn({
        id: resp.user.id,
        username: resp.user.username,
        role: resp.user.role,
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-background text-foreground flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-border bg-secondary/40 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-foreground">MCSet LAN Web Dashboard</h1>
            <p className="text-xs text-muted-foreground">
              {needsSetup
                ? "First-time LAN setup: create a local Admin account (stored in SQLite)"
                : "Sign in with your local RBAC credentials to monitor and control servers"}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {backendUnreachable && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>MCSet Desktop Backend Not Connected</span>
              </div>
              <p className="text-[11px] text-amber-200/85">
                You opened the raw Vite dev server (<code className="font-mono">:1420</code>) without the Tauri app running. Run <code className="font-mono">npm run tauri dev</code> to open the desktop app directly (no login required), or enable <strong>LAN Web Dashboard</strong> in Settings and visit port <code className="font-mono">8765</code>.
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Username</label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full bg-secondary/70 border border-border rounded-lg px-3.5 py-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full bg-secondary/70 border border-border rounded-lg px-3.5 py-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-background font-bold text-sm rounded-xl shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : needsSetup ? (
              <UserPlus className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {loading
                ? needsSetup
                  ? "Creating Admin..."
                  : "Signing In..."
                : needsSetup
                ? "Create Local Admin Account"
                : "Sign In to Dashboard"}
            </span>
          </button>

          <div className="pt-2 border-t border-border/60 flex items-start gap-2 text-[11px] text-muted-foreground">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Protected with JWT session tokens and role-based access control (Viewer, Operator, Admin). Manage users on the host PC under <strong>Settings &rarr; LAN Web Dashboard</strong>.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
};
