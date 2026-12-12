import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, X } from "lucide-react";
import { AnimatedLogo } from "../animations/AnimatedLogo";

interface OperatorLoginModalProps {
  open: boolean;
  sessionExpired?: boolean;
  onClose: () => void;
  onLogin: (username: string, password: string) => Promise<void>;
}

export function OperatorLoginModal({ open, sessionExpired = false, onClose, onLogin }: OperatorLoginModalProps) {
  const [username, setUsername] = useState("operator");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(username, password);
      setPassword("");
      setShowPassword(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid username or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="operator-login-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 8 }}
            className="rg-card rg-surface-sky w-full max-w-md p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <AnimatedLogo size={42} pulse={false} />
                <div>
                  <h2 id="operator-login-title" className="font-display text-lg font-extrabold text-slate-900">
                    Operator Sign-In
                  </h2>
                  <p className="text-xs text-slate-500">
                    Protected access for alerts, simulator controls, and thresholds.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close sign-in dialog"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {sessionExpired && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Your previous operator session expired. Please sign in again.</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="rg-op-user" className="block text-xs font-semibold text-slate-700">
                  Operator Username
                </label>
                <input
                  id="rg-op-user"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="rg-op-pass" className="block text-xs font-semibold text-slate-700">
                  Operator Password
                </label>
                <div className="relative mt-1">
                  <input
                    id="rg-op-pass"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    placeholder="Enter your operator password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-10 pl-3.5 text-sm text-slate-900 outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-2 flex items-center px-1.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </p>
              )}

              <p className="text-[11px] leading-relaxed text-slate-500">
                Credentials are validated by the Flask backend. To reset local credentials, run{" "}
                <code className="rounded bg-white px-1 py-0.5 font-mono-num text-slate-700">
                  flask --app run.py reset-operator
                </code>{" "}
                in <code className="font-mono-num">backend/</code>.
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                  {submitting ? "Signing in..." : "Unlock Controls"}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
