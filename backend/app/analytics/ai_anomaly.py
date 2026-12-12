"""Experimental AI-based anomaly detection module using scikit-learn Isolation Forest.

Important Scope & Safety Boundaries:
- Trained exclusively on reproducible simulated low-voltage DC motor data.
- Evaluated on a separate simulated evaluation split (no overlap with training).
- Simulated evaluation metrics do NOT represent real-world appliance fault accuracy.
- Kept strictly independent from conventional threshold-based monitoring and
  never permitted to control physical electrical hardware.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

logger = logging.getLogger("retroguard.ai_anomaly")

MODEL_VERSION = "1.0.0-sim-iforest"
ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
DEFAULT_MODEL_PATH = ARTIFACTS_DIR / "isolation_forest_v1.joblib"

FEATURE_NAMES = [
    "voltage",
    "current",
    "temperature",
    "vibration",
    "power_w",
    "voltage_dev_from_5v",
    "thermal_load_ratio",
]

TRAINING_DISCLAIMER = (
    "Experimental Isolation Forest trained solely on reproducible simulated demonstration data. "
    "Simulated evaluation metrics do not represent real-world appliance fault detection accuracy."
)


def extract_features(
    voltage: float,
    current: float,
    temperature: float,
    vibration: float,
    power_w: float | None = None,
) -> list[float]:
    """Derive 7 numerical features from raw sensor readings."""
    computed_power = power_w if power_w is not None else float(voltage) * float(current)
    v_dev = abs(float(voltage) - 5.0)
    thermal_load = float(temperature) / max(computed_power + 0.5, 0.5)
    return [
        float(voltage),
        float(current),
        float(temperature),
        float(vibration),
        float(computed_power),
        float(v_dev),
        float(thermal_load),
    ]


def _sample_normal_rows(rng: np.random.Generator, count: int) -> np.ndarray:
    """Generate reproducible normal DC motor operating states (ON, light load, standby OFF)."""
    rows: list[list[float]] = []
    for idx in range(count):
        mode = idx % 10
        if mode == 0:
            # Normal standby OFF state (5V rail present, zero load, ambient cooling)
            v = float(rng.normal(5.00, 0.04))
            c = float(max(0.0, rng.normal(0.0, 0.005)))
            t = float(rng.normal(26.8, 0.6))
            vib = float(max(0.001, rng.normal(0.003, 0.0015)))
        else:
            # Normal running DC motor envelope
            v = float(rng.normal(5.00, 0.05))
            c = float(np.clip(rng.normal(0.26, 0.03), 0.16, 0.40))
            t = float(np.clip(rng.normal(30.0, 1.5), 25.0, 36.5))
            vib = float(np.clip(rng.normal(0.075, 0.015), 0.02, 0.14))
        rows.append(extract_features(v, c, t, vib))
    return np.asarray(rows, dtype=np.float64)


def _sample_abnormal_rows(rng: np.random.Generator, count: int) -> tuple[np.ndarray, list[str]]:
    """Generate diverse abnormal simulated fault scenarios strictly for held-out evaluation."""
    rows: list[list[float]] = []
    labels: list[str] = []
    fault_types = [
        "overvoltage",
        "undervoltage",
        "overcurrent",
        "overheating",
        "abnormal_vibration",
        "multiple_abnormalities",
    ]
    for idx in range(count):
        fault = fault_types[idx % len(fault_types)]
        if fault == "overvoltage":
            v, c, t, vib = rng.uniform(5.75, 6.4), rng.uniform(0.28, 0.42), rng.uniform(32.0, 38.0), rng.uniform(0.08, 0.14)
        elif fault == "undervoltage":
            v, c, t, vib = rng.uniform(3.4, 4.15), rng.uniform(0.18, 0.28), rng.uniform(27.0, 31.0), rng.uniform(0.05, 0.10)
        elif fault == "overcurrent":
            v, c, t, vib = rng.uniform(4.75, 4.95), rng.uniform(0.92, 1.35), rng.uniform(37.0, 44.0), rng.uniform(0.15, 0.24)
        elif fault == "overheating":
            v, c, t, vib = rng.uniform(4.92, 5.08), rng.uniform(0.30, 0.45), rng.uniform(47.0, 60.0), rng.uniform(0.09, 0.16)
        elif fault == "abnormal_vibration":
            v, c, t, vib = rng.uniform(4.92, 5.08), rng.uniform(0.28, 0.40), rng.uniform(31.0, 38.0), rng.uniform(0.35, 0.72)
        else:
            v, c, t, vib = rng.uniform(5.8, 6.3), rng.uniform(0.95, 1.30), rng.uniform(48.0, 58.0), rng.uniform(0.45, 0.75)

        rows.append(extract_features(float(v), float(c), float(t), float(vib)))
        labels.append(fault)
    return np.asarray(rows, dtype=np.float64), labels


def generate_training_and_evaluation_splits(
    train_normal_count: int = 450,
    eval_normal_count: int = 150,
    eval_abnormal_count: int = 150,
) -> dict[str, Any]:
    """Build strictly separated reproducible training and evaluation datasets."""
    train_rng = np.random.default_rng(42)
    eval_norm_rng = np.random.default_rng(999)
    eval_abn_rng = np.random.default_rng(2026)

    X_train = _sample_normal_rows(train_rng, train_normal_count)
    X_eval_norm = _sample_normal_rows(eval_norm_rng, eval_normal_count)
    X_eval_abn, fault_tags = _sample_abnormal_rows(eval_abn_rng, eval_abnormal_count)

    X_eval = np.vstack([X_eval_norm, X_eval_abn])
    # Ground truth: 0 = normal, 1 = anomaly
    y_eval = np.concatenate([np.zeros(eval_normal_count, dtype=int), np.ones(eval_abnormal_count, dtype=int)])

    return {
        "X_train": X_train,
        "X_eval": X_eval,
        "y_eval": y_eval,
        "eval_fault_tags": (["normal"] * eval_normal_count) + fault_tags,
    }


def train_and_save_model(model_path: Path = DEFAULT_MODEL_PATH) -> dict[str, Any]:
    """Train Isolation Forest on simulated normal samples, evaluate on held-out split, and save."""
    splits = generate_training_and_evaluation_splits()
    X_train = splits["X_train"]
    X_eval = splits["X_eval"]
    y_eval = splits["y_eval"]

    pipeline = Pipeline(
        [
            ("scaler", StandardScaler()),
            (
                "iforest",
                IsolationForest(
                    n_estimators=150,
                    contamination=0.03,
                    random_state=42,
                ),
            ),
        ]
    )
    pipeline.fit(X_train)

    # Evaluate strictly on held-out simulated samples
    raw_preds = pipeline.predict(X_eval)  # +1 normal, -1 anomaly
    y_pred = np.where(raw_preds == -1, 1, 0)
    tn, fp, fn, tp = confusion_matrix(y_eval, y_pred, labels=[0, 1]).ravel()

    feature_means = np.mean(X_train, axis=0)
    feature_stds = np.maximum(np.std(X_train, axis=0), 1e-4)
    feature_stats = {
        name: {"mean": round(float(m), 4), "std": round(float(s), 4)}
        for name, m, s in zip(FEATURE_NAMES, feature_means, feature_stds)
    }

    trained_at = datetime.now(timezone.utc).isoformat()
    bundle = {
        "pipeline": pipeline,
        "model_version": MODEL_VERSION,
        "algorithm": "scikit-learn IsolationForest + StandardScaler",
        "trained_at": trained_at,
        "feature_names": FEATURE_NAMES,
        "feature_stats": feature_stats,
        "training_summary": {
            "dataset_type": "reproducible_simulated_dc_motor",
            "train_normal_samples": int(len(X_train)),
            "eval_normal_samples": int(np.sum(y_eval == 0)),
            "eval_abnormal_samples": int(np.sum(y_eval == 1)),
            "contamination": 0.03,
            "n_estimators": 150,
            "seed_train": 42,
            "seed_eval_normal": 999,
            "seed_eval_abnormal": 2026,
            "disclaimer": TRAINING_DISCLAIMER,
        },
        "evaluation_metrics": {
            "simulated_evaluation_only": True,
            "precision": round(float(precision_score(y_eval, y_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_eval, y_pred, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y_eval, y_pred, zero_division=0)), 4),
            "false_positive_rate": round(float(fp / max(1, fp + tn)), 4),
            "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        },
    }

    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, model_path)
    logger.info("Trained and persisted Isolation Forest bundle at %s", model_path)
    return bundle


_CACHED_BUNDLE: dict[str, Any] | None = None
_CACHED_PATH: Path | None = None


def clear_model_cache() -> None:
    global _CACHED_BUNDLE, _CACHED_PATH
    _CACHED_BUNDLE = None
    _CACHED_PATH = None


def load_model_bundle(
    model_path: Path = DEFAULT_MODEL_PATH,
    allow_auto_train: bool = True,
) -> dict[str, Any] | None:
    """Load persisted Isolation Forest bundle safely, returning None on failure."""
    global _CACHED_BUNDLE, _CACHED_PATH
    if _CACHED_BUNDLE is not None and _CACHED_PATH == model_path and model_path.exists():
        return _CACHED_BUNDLE

    try:
        if not model_path.exists():
            if not allow_auto_train:
                return None
            bundle = train_and_save_model(model_path)
        else:
            bundle = joblib.load(model_path)

        if not isinstance(bundle, dict) or "pipeline" not in bundle or "feature_stats" not in bundle:
            raise ValueError("Invalid AI model artifact structure.")

        _CACHED_BUNDLE = bundle
        _CACHED_PATH = model_path
        return bundle
    except Exception as exc:
        logger.warning("AI anomaly model unavailable (%s); continuing with threshold analytics.", exc)
        return None


def get_model_metadata(
    model_path: Path = DEFAULT_MODEL_PATH,
    allow_auto_train: bool = True,
) -> dict[str, Any]:
    """Return metadata & simulated evaluation metrics for UI display without exposing internals."""
    bundle = load_model_bundle(model_path=model_path, allow_auto_train=allow_auto_train)
    if bundle is None:
        return {
            "available": False,
            "model_version": "unavailable",
            "algorithm": "scikit-learn IsolationForest",
            "trained_at": None,
            "training_summary": {"disclaimer": TRAINING_DISCLAIMER},
            "evaluation_metrics": None,
        }
    return {
        "available": True,
        "model_version": bundle["model_version"],
        "algorithm": bundle["algorithm"],
        "trained_at": bundle["trained_at"],
        "feature_names": bundle["feature_names"],
        "training_summary": bundle["training_summary"],
        "evaluation_metrics": bundle["evaluation_metrics"],
    }


def predict_anomaly(
    *,
    voltage: float | None,
    current: float | None,
    temperature: float | None,
    vibration: float | None,
    power_w: float | None = None,
    data_quality: str = "valid",
    model_path: Path = DEFAULT_MODEL_PATH,
    allow_auto_train: bool = True,
) -> dict[str, Any]:
    """Run anomaly inference with explainable z-score sensor deviation context."""
    if data_quality != "valid" or any(v is None for v in (voltage, current, temperature, vibration)):
        return {
            "available": False,
            "is_anomaly": False,
            "behavior_label": "Unavailable",
            "anomaly_score": None,
            "raw_decision_score": None,
            "model_version": MODEL_VERSION,
            "contributing_deviations": [],
            "explanation": "AI inference skipped because one or more sensor channels are missing or invalid.",
        }

    bundle = load_model_bundle(model_path=model_path, allow_auto_train=allow_auto_train)
    if bundle is None:
        return {
            "available": False,
            "is_anomaly": False,
            "behavior_label": "Unavailable",
            "anomaly_score": None,
            "raw_decision_score": None,
            "model_version": "unavailable",
            "contributing_deviations": [],
            "explanation": "AI anomaly model is currently unavailable; threshold-based monitoring remains active.",
        }

    vec = np.asarray(
        [extract_features(float(voltage), float(current), float(temperature), float(vibration), power_w)],
        dtype=np.float64,
    )
    pipeline: Pipeline = bundle["pipeline"]
    pred = int(pipeline.predict(vec)[0])  # +1 normal, -1 anomaly
    decision_score = float(pipeline.decision_function(vec)[0])
    # Map Isolation Forest decision_function (typical normal > 0, anomaly < 0) to 0-100 risk score
    anomaly_score = round(max(0.0, min(100.0, (0.14 - decision_score) * 210.0)), 1)
    is_anomaly = pred == -1

    # Explainable sensor deviations against simulated normal training baseline
    stats: dict[str, dict[str, float]] = bundle["feature_stats"]
    primary_labels = {
        "voltage": ("Voltage", "V"),
        "current": ("Current", "A"),
        "temperature": ("Temperature", "°C"),
        "vibration": ("Dynamic Vibration", "g"),
        "power_w": ("Power", "W"),
    }
    deviations = []
    for idx, fname in enumerate(bundle["feature_names"]):
        if fname not in primary_labels:
            continue
        val = float(vec[0, idx])
        mean = stats[fname]["mean"]
        std = max(stats[fname]["std"], 1e-4)
        z = (val - mean) / std
        if abs(z) >= 2.0 or is_anomaly:
            label, unit = primary_labels[fname]
            deviations.append(
                {
                    "feature": fname,
                    "label": label,
                    "unit": unit,
                    "value": round(val, 4),
                    "baseline_mean": round(mean, 4),
                    "z_score": round(z, 2),
                    "direction": "above_baseline" if z >= 0 else "below_baseline",
                }
            )
    deviations.sort(key=lambda d: abs(d["z_score"]), reverse=True)
    top_deviations = deviations[:4]

    if is_anomaly and top_deviations:
        top = top_deviations[0]
        explanation = (
            f"Unusual operating pattern detected (score {anomaly_score}/100). "
            f"Primary deviation: {top['label']} at {top['value']} {top['unit']} "
            f"(simulated normal baseline ~{top['baseline_mean']} {top['unit']})."
        )
    elif is_anomaly:
        explanation = f"Unusual operating pattern detected (anomaly score {anomaly_score}/100)."
    else:
        explanation = f"Operating readings align with the simulated normal baseline (anomaly score {anomaly_score}/100)."

    return {
        "available": True,
        "is_anomaly": is_anomaly,
        "behavior_label": "Unusual Behaviour" if is_anomaly else "Normal Behaviour",
        "anomaly_score": anomaly_score,
        "raw_decision_score": round(decision_score, 4),
        "model_version": bundle["model_version"],
        "contributing_deviations": top_deviations,
        "explanation": explanation,
    }


def serialize_deviations(deviations: list[dict]) -> str:
    return json.dumps(deviations)
