#!/usr/bin/env python3
"""
Benchmark common dataset operations (load, filter, groupby, merge, describe).
Run from backend/dataset/:  python benchmark_operations.py
"""
import os
import time
from pathlib import Path

import pandas as pd

SCRIPT_DIR = Path(__file__).parent.resolve()


def time_it(name: str, fn, *args, **kwargs):
    start = time.perf_counter()
    result = fn(*args, **kwargs)
    elapsed = time.perf_counter() - start
    print(f"  {name}: {elapsed:.3f}s")
    return result, elapsed


def benchmark_csv(path: Path) -> dict:
    """Benchmark operations on a single CSV file."""
    results = {}
    print(f"\n--- {path.name} ({path.stat().st_size / 1024 / 1024:.2f} MB) ---")

    # Load
    df, t = time_it("pd.read_csv", pd.read_csv, path)
    results["load"] = t
    n_rows, n_cols = df.shape
    print(f"  shape: {n_rows} rows x {n_cols} cols")

    # Filter (first numeric col if any)
    num_cols = df.select_dtypes(include=["number"]).columns
    if len(num_cols) > 0:
        col = num_cols[0]
        _, t = time_it("filter (numeric)", lambda: df[df[col] > df[col].median()])
        results["filter"] = t

    # Groupby (use column with few unique values to avoid memory issues)
    cat_cols = df.select_dtypes(include=["object", "category"]).columns
    if len(cat_cols) > 0 and len(num_cols) > 0:
        by_col = None
        for c in cat_cols:
            if df[c].nunique() <= 1000:
                by_col = c
                break
        if by_col is None:
            by_col = num_cols[0]  # fallback: group by first numeric
        agg_col = num_cols[0]
        try:
            _, t = time_it("groupby + mean", lambda: df.groupby(by_col)[agg_col].mean())
            results["groupby"] = t
        except Exception:
            results["groupby"] = 0

    # Describe
    _, t = time_it("describe", df.describe)
    results["describe"] = t

    # Sort
    if len(num_cols) > 0:
        _, t = time_it("sort_values", lambda: df.sort_values(num_cols[0]))
        results["sort"] = t

    return results


def benchmark_merge(path1: Path, path2: Path, on_col: str | None = None) -> None:
    """Benchmark merge of two CSVs."""
    print(f"\n--- Merge: {path1.name} + {path2.name} ---")
    df1 = pd.read_csv(path1)
    df2 = pd.read_csv(path2)
    common = set(df1.columns) & set(df2.columns)
    join_col = on_col or (list(common)[0] if common else None)
    if join_col:
        time_it("merge (inner)", pd.merge, df1, df2, on=join_col, how="inner")
    else:
        print("  (no common column, skip merge)")


def main():
    os.chdir(SCRIPT_DIR)

    csv_files = [
        "Online-News-Popularity/OnlineNewsPopularity.csv",
        "Customer-Lifetime-Value/historical_transactions.csv",
        "Customer-Lifetime-Value/future_transactions.csv",
        "Demand-Forecasting/train.csv",
        "Demand-Forecasting/test.csv",
        "Telco-Customer-Churn/Telco-Customer-Churn.csv",
        "titanic/Titanic-Dataset.csv",
        "Food-Delivery-Time/Food_Delivery_Times.csv",
    ]

    # Add Online Retail if converted from xlsx
    if (Path("Customer-Lifetime-Value/Online Retail.csv")).exists():
        csv_files.append("Customer-Lifetime-Value/Online Retail.csv")

    all_results = []
    for rel in csv_files:
        path = Path(rel)
        if not path.exists():
            print(f"Skip (not found): {rel}")
            continue
        if path.suffix.lower() != ".csv":
            continue
        try:
            r = benchmark_csv(path)
            r["file"] = rel
            r["size_mb"] = path.stat().st_size / (1024 * 1024)
            all_results.append(r)
        except Exception as e:
            print(f"  Error: {e}")

    # Merge benchmark for Customer-Lifetime-Value
    hist = Path("Customer-Lifetime-Value/historical_transactions.csv")
    future = Path("Customer-Lifetime-Value/future_transactions.csv")
    if hist.exists() and future.exists():
        benchmark_merge(hist, future, on_col="CustomerID")

    # Summary table
    print("\n" + "=" * 60)
    print("SUMMARY (seconds)")
    print("=" * 60)
    rows = []
    for r in all_results:
        row = [r["file"].split("/")[-1][:25], f"{r['size_mb']:.2f}"]
        for k in ["load", "filter", "groupby", "describe", "sort"]:
            row.append(f"{r.get(k, 0):.3f}" if k in r else "-")
        rows.append(row)
    cols = ["file", "MB", "load", "filter", "groupby", "describe", "sort"]
    df_sum = pd.DataFrame(rows, columns=cols)
    print(df_sum.to_string(index=False))
    print("\nDone.")


if __name__ == "__main__":
    main()
