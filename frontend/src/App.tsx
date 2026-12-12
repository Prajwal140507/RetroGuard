import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { SplashScreen } from "./animations/SplashScreen";
import { OperatorLoginModal } from "./components/OperatorLoginModal";
import { LoadingSkeletonGrid } from "./components/UiStates";
import { useRetroGuardData } from "./hooks/useRetroGuardData";
import { AppLayout } from "./layouts/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import type { ScreenId } from "./types/retroguard";

const LiveMonitoringPage = lazy(() =>
  import("./pages/LiveMonitoringPage").then((m) => ({ default: m.LiveMonitoringPage }))
);
const HealthIntelligencePage = lazy(() =>
  import("./pages/HealthIntelligencePage").then((m) => ({ default: m.HealthIntelligencePage }))
);
const EnergyCostPage = lazy(() =>
  import("./pages/EnergyCostPage").then((m) => ({ default: m.EnergyCostPage }))
);
const AlertsPage = lazy(() =>
  import("./pages/AlertsPage").then((m) => ({ default: m.AlertsPage }))
);
const ControlPage = lazy(() =>
  import("./pages/ControlPage").then((m) => ({ default: m.ControlPage }))
);
const HistoryReportsPage = lazy(() =>
  import("./pages/HistoryReportsPage").then((m) => ({ default: m.HistoryReportsPage }))
);
const SimulatorLabPage = lazy(() =>
  import("./pages/SimulatorLabPage").then((m) => ({ default: m.SimulatorLabPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const AboutPage = lazy(() =>
  import("./pages/AboutPage").then((m) => ({ default: m.AboutPage }))
);
const PresentationPage = lazy(() =>
  import("./pages/PresentationPage").then((m) => ({ default: m.PresentationPage }))
);

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeScreen, setActiveScreen] = useState<ScreenId>("dashboard");
  const [presentationMode, setPresentationMode] = useState(false);
  const [pwaUpdateWaiting, setPwaUpdateWaiting] = useState<ServiceWorker | null>(null);
  const store = useRetroGuardData();

  useEffect(() => {
    const onSwUpdate = (e: Event) => {
      const custom = e as CustomEvent<ServiceWorker>;
      if (custom.detail) setPwaUpdateWaiting(custom.detail);
    };
    window.addEventListener("retroguard:sw-update", onSwUpdate);
    return () => window.removeEventListener("retroguard:sw-update", onSwUpdate);
  }, []);

  const applyPwaUpdate = () => {
    if (pwaUpdateWaiting) {
      pwaUpdateWaiting.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    }
  };

  const renderScreen = () => {
    switch (activeScreen) {
      case "dashboard":
        return <DashboardPage store={store} onNavigate={setActiveScreen} />;
      case "monitoring":
        return <LiveMonitoringPage store={store} />;
      case "health":
        return <HealthIntelligencePage store={store} />;
      case "energy":
        return <EnergyCostPage store={store} />;
      case "alerts":
        return <AlertsPage store={store} />;
      case "control":
        return <ControlPage store={store} />;
      case "history":
        return <HistoryReportsPage store={store} />;
      case "simulator":
        return <SimulatorLabPage store={store} />;
      case "settings":
        return <SettingsPage store={store} />;
      case "about":
        return <AboutPage />;
    }
  };

  return (
    <>
      <AnimatePresence>
        {showSplash && (
          <SplashScreen
            onComplete={() => setShowSplash(false)}
            backendConnected={store.backendConnected}
          />
        )}
      </AnimatePresence>

      {pwaUpdateWaiting && (
        <div className="fixed right-4 bottom-20 z-50 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-2.5 text-xs shadow-lg lg:bottom-4">
          <span className="font-semibold text-slate-800">App update available</span>
          <button
            type="button"
            onClick={applyPwaUpdate}
            className="rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white hover:bg-emerald-700"
          >
            Reload
          </button>
        </div>
      )}

      {presentationMode ? (
        <Suspense fallback={<div className="p-6"><LoadingSkeletonGrid count={6} /></div>}>
          <PresentationPage store={store} onExit={() => setPresentationMode(false)} />
        </Suspense>
      ) : (
        <AppLayout
          activeScreen={activeScreen}
          onNavigate={setActiveScreen}
          onEnterPresentation={() => setPresentationMode(true)}
          store={store}
        >
          <Suspense fallback={<LoadingSkeletonGrid count={4} />}>{renderScreen()}</Suspense>
        </AppLayout>
      )}

      <OperatorLoginModal
        open={store.authModalOpen}
        sessionExpired={store.sessionExpiredNotice}
        onClose={() => store.setAuthModalOpen(false)}
        onLogin={store.loginOperator}
      />
    </>
  );
}
