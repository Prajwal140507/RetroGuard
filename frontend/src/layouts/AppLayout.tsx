import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  HeartPulse,
  Home,
  IndianRupee,
  Info,
  Lock,
  Maximize2,
  MoreHorizontal,
  Power,
  RefreshCw,
  Settings as SettingsIcon,
  Unlock,
  X,
} from "lucide-react";
import { AnimatedLogo } from "../animations/AnimatedLogo";
import { ConnectivityBadges } from "../components/ConnectivityBadges";
import { NotificationBell } from "../components/NotificationBell";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import type { ScreenId } from "../types/retroguard";
import { formatTimestamp } from "../utils/formatters";

interface NavItem {
  id: ScreenId;
  label: string;
  shortLabel: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Home Dashboard", shortLabel: "Home", icon: Home },
  { id: "monitoring", label: "Live Monitoring", shortLabel: "Monitor", icon: Activity },
  { id: "health", label: "Health & Intelligence", shortLabel: "Health", icon: HeartPulse },
  { id: "energy", label: "Energy & Cost (₹)", shortLabel: "Energy", icon: IndianRupee },
  { id: "alerts", label: "Alerts & Notifications", shortLabel: "Alerts", icon: Bell },
  { id: "control", label: "Appliance Control", shortLabel: "Control", icon: Power },
  { id: "history", label: "History & Reports", shortLabel: "History", icon: FileSpreadsheet },
  { id: "simulator", label: "Virtual Arduino Lab", shortLabel: "Lab", icon: Cpu },
  { id: "settings", label: "Settings", shortLabel: "Settings", icon: SettingsIcon },
  { id: "about", label: "About RetroGuard", shortLabel: "About", icon: Info },
];

const MOBILE_PRIMARY_IDS: ScreenId[] = ["dashboard", "monitoring", "energy", "alerts"];

interface AppLayoutProps {
  activeScreen: ScreenId;
  onNavigate: (id: ScreenId) => void;
  onEnterPresentation: () => void;
  store: RetroGuardStore;
  children: ReactNode;
}

export function AppLayout({
  activeScreen,
  onNavigate,
  onEnterPresentation,
  store,
  children,
}: AppLayoutProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const deviceOnline = store.deviceStatus?.is_online ?? false;
  const isDemo = store.operatingMode === "simulator";
  const isStale = store.latest?.is_stale ?? true;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";

  const handleSelect = (id: ScreenId) => {
    onNavigate(id);
    setMoreOpen(false);
  };

  return (
    <div
      className={`min-h-screen bg-[#F8FAFC] text-slate-900 ${
        store.settings?.reduced_motion ? "rg-reduced-motion" : ""
      }`}
    >
      <a
        href="#rg-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-emerald-600 focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Collapsible Desktop Sidebar */}
      <aside
        aria-label="Sidebar"
        className={`no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200/80 bg-white/95 py-5 backdrop-blur-md transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? "w-20 px-2.5" : "w-68 px-4"
        }`}
      >
        <div className={`flex items-center ${sidebarCollapsed ? "justify-center" : "justify-between px-1"}`}>
          <div className="flex items-center gap-3 overflow-hidden">
            <AnimatedLogo size={40} pulse={deviceOnline} />
            {!sidebarCollapsed && (
              <div className="truncate">
                <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900">
                  RETRO<span className="text-emerald-600">GUARD</span>
                </h1>
                <p className="text-[11px] font-semibold tracking-wide text-blue-600">Monitor. Protect. Save.</p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="mx-auto mt-3 flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

        <nav className="mt-5 flex-1 space-y-1 overflow-y-auto pr-0.5" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelect(item.id)}
                className={`relative flex w-full items-center rounded-xl py-2.5 text-left text-sm font-medium transition ${
                  sidebarCollapsed ? "justify-center px-2" : "justify-between px-3"
                } ${active ? "font-semibold text-emerald-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavDesktop"
                    transition={{ type: "spring", stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-emerald-50 to-sky-50 ring-1 ring-emerald-200/70"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-emerald-600" : "text-slate-400"}`} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === "alerts" && store.unackActiveAlerts > 0 && (
                  <span className="relative z-10 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    {store.unackActiveAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-3 space-y-2">
          {!sidebarCollapsed && (
            <div
              role="group"
              aria-label="Data Source Mode"
              className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
            >
              <button
                type="button"
                onClick={() => store.switchOperatingMode("simulator")}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                  isDemo ? "bg-white text-violet-700 shadow-2xs ring-1 ring-violet-200" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Demo Mode
              </button>
              <button
                type="button"
                onClick={() => store.switchOperatingMode("hardware")}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                  !isDemo ? "bg-white text-emerald-700 shadow-2xs ring-1 ring-emerald-200" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Hardware
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onEnterPresentation}
            title="Open Fullscreen Presentation Mode"
            className={`flex w-full items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50/80 py-2 text-xs font-semibold text-violet-800 transition hover:bg-violet-100 ${
              sidebarCollapsed ? "px-2" : "px-3"
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Presentation Mode</span>}
          </button>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-2.5">
            {sidebarCollapsed ? (
              <button
                type="button"
                aria-label={store.operatorAuthenticated ? "Lock operator controls" : "Unlock operator controls"}
                onClick={store.operatorAuthenticated ? store.logoutOperator : () => store.setAuthModalOpen(true)}
                className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200"
              >
                {store.operatorAuthenticated ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5 text-emerald-600" />}
              </button>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-700">
                    {store.operatorAuthenticated ? `Operator: ${store.operatorUsername}` : "View-Only Session"}
                  </span>
                  {store.operatorAuthenticated ? (
                    <button
                      type="button"
                      onClick={store.logoutOperator}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200 hover:text-red-600"
                    >
                      <Lock className="h-3 w-3" /> Lock
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => store.setAuthModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      <Unlock className="h-3 w-3" /> Unlock
                    </button>
                  )}
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-500">Device: {store.deviceId}</p>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex min-h-screen flex-col pb-24 transition-[padding] duration-200 lg:pb-8 ${
          sidebarCollapsed ? "lg:pl-20" : "lg:pl-68"
        }`}
      >
        <header className="no-print sticky top-0 z-20 border-b border-slate-200/80 rg-glass px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 lg:hidden">
              <AnimatedLogo size={34} pulse={deviceOnline} />
              <div>
                <p className="font-display text-sm font-extrabold text-slate-900">
                  RETRO<span className="text-emerald-600">GUARD</span>
                </p>
                <p className="text-[10px] font-semibold text-blue-600">Monitor. Protect. Save.</p>
              </div>
            </div>

            <ConnectivityBadges
              backendConnected={store.backendConnected}
              deviceOnline={deviceOnline}
              isSyncing={store.isSyncing}
              isDemo={isDemo}
              isStale={isStale}
              isCachedFallback={store.isCachedFallback}
            />

            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-slate-500 sm:inline">
                Synced: {formatTimestamp(store.lastSyncedAt, tz)}
              </span>
              <button
                type="button"
                onClick={onEnterPresentation}
                title="Presentation Mode"
                aria-label="Open Presentation Mode"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 text-xs font-semibold text-violet-700 shadow-2xs transition hover:bg-violet-100 lg:hidden"
              >
                <Maximize2 className="h-3.5 w-3.5" /> Present
              </button>
              <button
                type="button"
                onClick={() => store.refreshNow()}
                aria-label="Refresh telemetry now"
                title="Refresh telemetry"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:border-blue-300 hover:text-blue-600 active:scale-95"
              >
                <RefreshCw className={`h-4 w-4 ${store.isSyncing ? "animate-spin text-blue-600" : ""}`} />
              </button>
              <NotificationBell count={store.unackActiveAlerts} onClick={() => handleSelect("alerts")} />
            </div>
          </div>
        </header>

        <div id="rg-main-content" className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6">
          <div aria-live="polite">
            {!store.browserOnline && (
              <div className="mb-4">
                <StatusBanner
                  tone="warning"
                  title="Browser Offline"
                  message="No internet/network connection detected by browser. Cached UI shell remains viewable; live telemetry paused."
                />
              </div>
            )}

            {!store.backendConnected && !store.isInitialLoading && (
              <div className="mb-4">
                <StatusBanner
                  tone="error"
                  title="Backend API Unreachable"
                  message={`${store.lastError || "Check that the Flask backend is running on port 5000."}${
                    store.isCachedFallback ? " Displaying previously cached offline snapshot (labelled stale/cached)." : ""
                  }`}
                />
              </div>
            )}
          </div>

          <AnimatePresence mode="wait">
            <motion.main
              key={activeScreen}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: store.settings?.reduced_motion ? 0.01 : 0.2, ease: "easeOut" }}
            >
              {children}
            </motion.main>
          </AnimatePresence>
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {MOBILE_PRIMARY_IDS.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const Icon = item.icon;
            const active = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelect(id)}
                className={`relative flex min-h-12 flex-col items-center justify-center rounded-xl py-1.5 text-[11px] font-medium transition ${
                  active ? "font-semibold text-emerald-700" : "text-slate-500"
                }`}
              >
                {active && (
                  <motion.span layoutId="activeNavMobile" className="absolute inset-0 rounded-xl bg-emerald-50" />
                )}
                <span className="relative z-10">
                  <Icon className="h-5 w-5" />
                  {id === "alerts" && store.unackActiveAlerts > 0 && (
                    <span className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                      {store.unackActiveAlerts}
                    </span>
                  )}
                </span>
                <span className="relative z-10 mt-0.5">{item.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            className={`relative flex min-h-12 flex-col items-center justify-center rounded-xl py-1.5 text-[11px] font-medium ${
              !MOBILE_PRIMARY_IDS.includes(activeScreen)
                ? "bg-emerald-50 font-semibold text-emerald-700"
                : "text-slate-500"
            }`}
          >
            <MoreHorizontal className="h-5 w-5" />
            <span className="mt-0.5">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Drawer */}
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMoreOpen(false)}
            className="fixed inset-0 z-40 flex items-end bg-slate-900/35 backdrop-blur-xs lg:hidden"
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl bg-white p-5 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-900">All RetroGuard Sections</h2>
                <button
                  type="button"
                  aria-label="Close sections menu"
                  onClick={() => setMoreOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {NAV_ITEMS.filter((n) => !MOBILE_PRIMARY_IDS.includes(n.id)).map((item) => {
                  const Icon = item.icon;
                  const active = activeScreen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left text-xs font-semibold transition ${
                        active
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-50/70 text-slate-700"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <span className="font-semibold text-slate-700">
                  Source: {isDemo ? "Demo (Virtual Arduino)" : "Hardware (UNO R4 WiFi)"}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      store.switchOperatingMode("simulator");
                      setMoreOpen(false);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      isDemo ? "bg-violet-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"
                    }`}
                  >
                    Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      store.switchOperatingMode("hardware");
                      setMoreOpen(false);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      !isDemo ? "bg-emerald-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"
                    }`}
                  >
                    Hardware
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <span className="font-semibold text-slate-700">
                  {store.operatorAuthenticated ? `Signed in: ${store.operatorUsername}` : "Operator Controls Locked"}
                </span>
                {store.operatorAuthenticated ? (
                  <button
                    type="button"
                    onClick={store.logoutOperator}
                    className="rounded-lg bg-white px-3 py-1 font-semibold text-red-600 ring-1 ring-slate-200"
                  >
                    Lock
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      store.setAuthModalOpen(true);
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white"
                  >
                    Sign In
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
