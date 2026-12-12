import { useState } from "react";
import { motion } from "motion/react";
import { Activity, Cpu, Database, Flame, GraduationCap, Server, Smartphone, Users, Zap } from "lucide-react";
import { AnimatedLogo } from "../animations/AnimatedLogo";

const ARCH_NODES = [
  {
    id: "sensor",
    title: "Sensors / Virtual Arduino",
    icon: Cpu,
    detail:
      "During initial development, Python Virtual Arduino generates realistic V, A, °C, and dynamic RMS vibration (excluding static 1g gravity). Later, Arduino UNO R4 WiFi (or Minima + gateway) sends the exact same JSON.",
  },
  {
    id: "api",
    title: "Flask REST API",
    icon: Server,
    detail:
      "Validates telemetry schemas, enforces X-Device-Key & operator bearer auth, prevents duplicate sample_id counting, computes power & timestamp energy, and runs explainable health scoring.",
  },
  {
    id: "db",
    title: "SQLAlchemy Database",
    icon: Database,
    detail:
      "Portable schema running locally on SQLite with Alembic migrations and ready for PostgreSQL on Render cloud deployment.",
  },
  {
    id: "ui",
    title: "React + TypeScript PWA",
    icon: Smartphone,
    detail:
      "Mobile-first bright light UI with Motion animations, Recharts live telemetry graphs, simulation lab controls, CSV/print reports, and offline cache labelling.",
  },
];

export function AboutPage() {
  const [selectedNode, setSelectedNode] = useState(ARCH_NODES[0]);

  return (
    <div className="space-y-5">
      <section className="rg-card rg-surface-mint p-6">
        <div className="flex flex-wrap items-center gap-4">
          <AnimatedLogo size={56} pulse />
          <div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900">RETROGUARD</h2>
            <p className="text-sm font-semibold text-blue-600">
              Retrofit Module for Appliance Health and Energy Monitoring — Monitor. Protect. Save.
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
              <GraduationCap className="h-4 w-4 text-emerald-600" />
              The National Institute of Engineering (NIE), Mysuru
            </p>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-700">
          RetroGuard demonstrates how an affordable retrofit IoT module can track voltage, current, housing temperature,
          dynamic vibration, power, energy (Wh/kWh), and electricity cost in Indian Rupees (₹) for appliances such as
          refrigerators, washing machines, fans, and low-voltage demonstration DC motors.
        </p>
      </section>

      {/* Interactive Architecture Diagram */}
      <section className="rg-card p-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          Interactive System Architecture (Click any stage)
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ARCH_NODES.map((node, idx) => {
            const Icon = node.icon;
            const active = selectedNode.id === node.id;
            return (
              <motion.button
                key={node.id}
                type="button"
                whileHover={{ y: -2 }}
                onClick={() => setSelectedNode(node)}
                className={`rounded-2xl border p-4 text-left transition ${
                  active
                    ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200"
                    : "border-slate-200 bg-slate-50/70 hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon className={`h-5 w-5 ${active ? "text-emerald-600" : "text-slate-500"}`} />
                  <span className="font-mono-num text-[11px] font-bold text-slate-400">0{idx + 1}</span>
                </div>
                <p className="mt-2 font-display text-sm font-bold text-slate-900">{node.title}</p>
              </motion.button>
            );
          })}
        </div>
        <div className="mt-4 rounded-2xl border border-sky-100 bg-sky-50/70 p-4 text-xs leading-relaxed text-slate-700">
          <strong className="text-slate-900">{selectedNode.title}: </strong>
          {selectedNode.detail}
        </div>
      </section>

      {/* Sensors Explained */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rg-card p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Monitored Parameters</h3>
          <ul className="mt-3 space-y-2.5 text-xs text-slate-600">
            <li className="flex gap-2">
              <Zap className="h-4 w-4 shrink-0 text-blue-600" />
              <span>
                <strong>Voltage (V) &amp; Current (A):</strong> Used to detect supply over/undervoltage, motor overload,
                and compute instantaneous power <code className="font-mono-num">P = V × I</code>.
              </span>
            </li>
            <li className="flex gap-2">
              <Flame className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                <strong>Temperature (°C):</strong> Tracks thermal rise above configurable demonstration thresholds to warn
                of overheating or blocked airflow.
              </span>
            </li>
            <li className="flex gap-2">
              <Activity className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Vibration (g RMS):</strong> Measures dynamic acceleration magnitude (excluding static 1 g Earth
                gravity) to observe mechanical imbalance or loose mounts.
              </span>
            </li>
          </ul>
        </div>

        <div className="rg-card p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Limitations &amp; Future Roadmap</h3>
          <ul className="mt-3 list-disc space-y-2 pl-4 text-xs text-slate-600">
            <li>Designed for supervised low-voltage DC motor demonstration; not certified for direct mains switching.</li>
            <li>Threshold- and trend-based diagnostics do not claim to detect every fault or predict remaining lifespan.</li>
            <li>Arduino UNO R4 WiFi connects directly over HTTPS; UNO R4 Minima requires a local serial/Wi-Fi gateway.</li>
            <li>Future hardware validation, PostgreSQL cloud deployment, and optional ML anomaly evaluation are planned next.</li>
          </ul>
        </div>
      </section>

      {/* Team Placeholders */}
      <section className="rg-card rg-surface-lavender p-5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-violet-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">
            Project Team — NIE Mysuru (Placeholders)
          </h3>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { role: "Software & Full-Stack Lead", name: "[Team Member 1 — Pending]" },
            { role: "Hardware & Arduino Lead", name: "[Team Member 2 — Pending]" },
            { role: "Sensors & Testing", name: "[Team Member 3 — Pending]" },
            { role: "Faculty Guide", name: "[Faculty Mentor — NIE Mysuru]" },
          ].map((m) => (
            <div key={m.role} className="rounded-xl border border-violet-100 bg-white/90 p-3 text-xs">
              <p className="font-semibold text-violet-700">{m.role}</p>
              <p className="mt-1 font-medium text-slate-700">{m.name}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
