#!/usr/bin/env python3
"""
DEPRECATED: This script overwrites original datasets. Use create_hacked_5mb.py instead,
which reads originals (kept full size) and writes downsampled+errored versions to *_5mb/ folders.

Downsample large datasets to ~5MB. Run from backend/dataset/:  python downsample_to_5mb.py
"""
import os
import random
from pathlib import Path

import pandas as pd

TARGET_MB = 5
TARGET_BYTES = TARGET_MB * 1024 * 1024
SCRIPT_DIR = Path(__file__).parent.resolve()


def get_file_size_mb(path: Path) -> float:
    return path.stat().st_size / (1024 * 1024)


def downsample_csv(path: Path, target_bytes: int, seed: int = 42) -> Path:
    """Sample rows to achieve target file size. Returns path to saved file."""
    df = pd.read_csv(path)
    if path.stat().st_size <= target_bytes:
        return path

    # Approximate bytes per row
    sample_path = path.with_suffix(".sample_check.csv")
    df.head(100).to_csv(sample_path, index=False)
    bytes_per_row = sample_path.stat().st_size / 100
    sample_path.unlink()

    target_rows = int(target_bytes * 0.9 / bytes_per_row)  # 90% of target to be safe
    target_rows = min(target_rows, len(df))

    rng = random.Random(seed)
    indices = rng.sample(range(len(df)), target_rows)
    sampled = df.iloc[sorted(indices)]

    out_path = path.with_suffix(path.suffix + ".tmp")
    sampled.to_csv(out_path, index=False)
    actual_size = out_path.stat().st_size
    if actual_size > target_bytes:
        # Need fewer rows
        ratio = target_bytes / actual_size
        new_count = int(len(sampled) * ratio * 0.95)
        sampled = sampled.head(new_count)
        sampled.to_csv(out_path, index=False)
    out_path.replace(path)
    return path


def downsample_excel(path: Path, target_bytes: int, seed: int = 42) -> Path:
    """Downsample Excel file to CSV under target size."""
    df = pd.read_excel(path)
    if path.stat().st_size <= target_bytes:
        return path

    # Save as CSV for size check
    csv_path = path.with_suffix(".csv")
    df.to_csv(csv_path, index=False)
    current_size = csv_path.stat().st_size
    if current_size <= target_bytes:
        return csv_path

    bytes_per_row = current_size / len(df)
    target_rows = int(target_bytes * 0.9 / bytes_per_row)
    target_rows = min(target_rows, len(df))

    rng = random.Random(seed)
    indices = rng.sample(range(len(df)), target_rows)
    sampled = df.iloc[sorted(indices)]
    sampled.to_csv(csv_path, index=False)
    return csv_path


def downsample_movielens(base_dir: Path, target_total_mb: float = 5) -> None:
    """MovieLens: keep u.data, u.item, u.user; downsample u*.base and u*.test."""
    # u.data is main ratings - 100k rows, ~1.9MB
    # u*.base and u*.test are splits - we can remove most and keep one small split
    total_current = sum(f.stat().st_size for f in base_dir.iterdir() if f.is_file())
    if total_current <= target_total_mb * 1024 * 1024:
        return

    u_data = base_dir / "u.data"
    if u_data.exists():
        df = pd.read_csv(u_data, sep="\t", header=None, names=["user", "item", "rating", "ts"])
        target_rows = int(80000)  # ~1.5MB for u.data
        if len(df) > target_rows:
            sampled = df.sample(n=target_rows, random_state=42)
            sampled.to_csv(u_data, sep="\t", header=False, index=False)

    # Remove u1-u5, ua, ub .base and .test to save space (keep only u1 for demo)
    for stem in ["u1", "u2", "u3", "u4", "u5", "ua", "ub"]:
        for ext in [".base", ".test"]:
            f = base_dir / (stem + ext)
            if f.exists() and stem != "u1":
                f.unlink()


def main():
    os.chdir(SCRIPT_DIR)
    random.seed(42)

    configs = [
        ("Online-News-Popularity/OnlineNewsPopularity.csv", "csv"),
        ("Customer-Lifetime-Value/historical_transactions.csv", "csv"),
        ("Customer-Lifetime-Value/future_transactions.csv", "csv"),
        ("Demand-Forecasting/train.csv", "csv"),
        ("Demand-Forecasting/test.csv", "csv"),  # already small, but check
        ("Telco-Customer-Churn/Telco-Customer-Churn.csv", "csv"),
    ]

    for rel_path, kind in configs:
        path = Path(rel_path)
        if not path.exists():
            print(f"Skip (not found): {rel_path}")
            continue
        size_before = get_file_size_mb(path)
        if size_before <= TARGET_MB:
            print(f"OK {rel_path}: {size_before:.2f} MB (already under {TARGET_MB}MB)")
            continue
        print(f"Downsampling {rel_path} ({size_before:.2f} MB -> ~{TARGET_MB} MB)...")
        downsample_csv(path, TARGET_BYTES)
        size_after = get_file_size_mb(path)
        print(f"  -> {size_after:.2f} MB")

    # Excel
    excel_path = Path("Customer-Lifetime-Value/Online Retail.xlsx")
    if excel_path.exists():
        size_before = get_file_size_mb(excel_path)
        if size_before > TARGET_MB:
            print(f"Downsampling {excel_path} ({size_before:.2f} MB)...")
            downsample_excel(excel_path, TARGET_BYTES)
            csv_out = excel_path.with_suffix(".csv")
            if csv_out.exists():
                print(f"  -> saved as {csv_out} ({get_file_size_mb(csv_out):.2f} MB)")
                excel_path.unlink()
                print(f"  -> removed original xlsx")
        else:
            print(f"OK {excel_path}: {size_before:.2f} MB")

    # MovieLens
    ml_dir = Path("Movie-Lens-100k")
    if ml_dir.exists():
        total_before = sum(f.stat().st_size for f in ml_dir.iterdir() if f.is_file()) / (1024 * 1024)
        if total_before > TARGET_MB:
            print(f"Downsampling Movie-Lens-100k ({total_before:.2f} MB total)...")
            downsample_movielens(ml_dir)
            total_after = sum(f.stat().st_size for f in ml_dir.iterdir() if f.is_file()) / (1024 * 1024)
            print(f"  -> {total_after:.2f} MB")

    print("Done.")


if __name__ == "__main__":
    main()
