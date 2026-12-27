#!/usr/bin/env python3
"""
Create dataset_5mb/ with hacked versions of datasets, each injecting common data errors.
Run from backend/dataset/:  python create_hacked_5mb.py
"""
import numpy as np
import pandas as pd
from pathlib import Path

SCRIPT_DIR = Path(__file__).parent.resolve()
OUT_DIR = SCRIPT_DIR
SEED = 42
TARGET_MB = 5
TARGET_BYTES = TARGET_MB * 1024 * 1024


def downsample_df_if_needed(df: pd.DataFrame, src_path: Path) -> pd.DataFrame:
    """Downsample to ~5MB only when source exceeds target. Originals stay full size."""
    if src_path.stat().st_size <= TARGET_BYTES:
        return df
    # Approximate bytes per row
    tmp = SCRIPT_DIR / ".tmp_sample_check.csv"
    df.head(100).to_csv(tmp, index=False)
    bytes_per_row = tmp.stat().st_size / 100
    tmp.unlink(missing_ok=True)
    target_rows = int(TARGET_BYTES * 0.9 / bytes_per_row)
    target_rows = min(target_rows, len(df))
    return df.sample(n=target_rows, random_state=SEED)


def inject_missing(df: pd.DataFrame, col: str, pct: float = 0.05) -> pd.DataFrame:
    """1. Missing: Replace with NaN."""
    df = df.copy()
    n = int(len(df) * pct)
    idx = df.sample(n=n, random_state=SEED).index
    df.loc[idx, col] = np.nan
    return df


def inject_missing_empty_string(df: pd.DataFrame, col: str, pct: float = 0.03) -> pd.DataFrame:
    """1b. Missing: Empty string instead of NaN."""
    df = df.copy()
    if df[col].dtype == object or df[col].dtype.name == "string":
        n = int(len(df) * pct)
        idx = df.sample(n=n, random_state=SEED).index
        df.loc[idx, col] = ""
    return df


def inject_missing_placeholder(df: pd.DataFrame, col: str, placeholder=-999, pct: float = 0.03) -> pd.DataFrame:
    """1c. Missing: Placeholder value (-999, N/A)."""
    df = df.copy()
    if pd.api.types.is_numeric_dtype(df[col]):
        n = int(len(df) * pct)
        idx = df.sample(n=n, random_state=SEED).index
        df.loc[idx, col] = placeholder
    return df


def inject_duplicates(df: pd.DataFrame, n_dup: int = 5) -> pd.DataFrame:
    """2. Duplicates: Append exact duplicate rows."""
    df = df.copy()
    dup_rows = df.sample(n=min(n_dup, len(df)), random_state=SEED)
    return pd.concat([df, dup_rows], ignore_index=True)


def inject_type_numeric_as_string(df: pd.DataFrame, col: str, pct: float = 0.05) -> pd.DataFrame:
    """3. Type: Numeric column as string."""
    df = df.copy()
    if pd.api.types.is_numeric_dtype(df[col]):
        n = int(len(df) * pct)
        idx = df.sample(n=n, random_state=SEED).index
        df.loc[idx, col] = df.loc[idx, col].astype(str)
    return df


def inject_date_format_mix(df: pd.DataFrame, col: str, pct: float = 0.05) -> pd.DataFrame:
    """3b. Format: Mixed date formats (YYYY-MM-DD vs MM/DD/YYYY)."""
    df = df.copy()
    if col not in df.columns:
        return df
    n = int(len(df) * pct)
    idx = df.sample(n=n, random_state=SEED).index
    for i in idx:
        val = df.at[i, col]
        if pd.notna(val) and str(val) != "":
            try:
                dt = pd.to_datetime(val)
                df.at[i, col] = dt.strftime("%m/%d/%Y")  # US format
            except Exception:
                pass
    return df


def inject_outliers(df: pd.DataFrame, col: str, pct: float = 0.02, multiplier: float = 100) -> pd.DataFrame:
    """4. Outliers: Extreme values."""
    df = df.copy()
    if pd.api.types.is_numeric_dtype(df[col]):
        n = max(1, int(len(df) * pct))
        idx = df.sample(n=n, random_state=SEED).index
        df.loc[idx, col] = df[col].median() * multiplier
    return df


def inject_outlier_negative(df: pd.DataFrame, col: str, pct: float = 0.02) -> pd.DataFrame:
    """4b. Outliers: Negative where should be positive."""
    df = df.copy()
    if pd.api.types.is_numeric_dtype(df[col]) and (df[col] >= 0).all():
        n = max(1, int(len(df) * pct))
        idx = df.sample(n=n, random_state=SEED).index
        df.loc[idx, col] = -abs(df.loc[idx, col].values)
    return df


def inject_inconsistency(df: pd.DataFrame, col: str, pct: float = 0.1) -> pd.DataFrame:
    """5. Inconsistency: Case/naming variations (Male/male/MALE)."""
    df = df.copy()
    if df[col].dtype == object and df[col].nunique() <= 20:
        uniques = df[col].dropna().unique()
        if len(uniques) >= 1:
            n = int(len(df) * pct)
            idx = df.sample(n=n, random_state=SEED).index
            for i in idx:
                val = df.at[i, col]
                if pd.notna(val) and str(val):
                    s = str(val)
                    df.at[i, col] = s.upper() if hash(s) % 3 == 0 else (s.lower() if hash(s) % 3 == 1 else s.capitalize())
    return df


def inject_logical_error(df: pd.DataFrame, col_a: str, col_b: str, pct: float = 0.03) -> pd.DataFrame:
    """6. Logical: Swap so col_a > col_b when it shouldn't be."""
    df = df.copy()
    if col_a in df.columns and col_b in df.columns:
        if pd.api.types.is_numeric_dtype(df[col_a]) and pd.api.types.is_numeric_dtype(df[col_b]):
            n = int(len(df) * pct)
            idx = df[df[col_a] < df[col_b]].sample(n=min(n, len(df)), random_state=SEED).index
            if len(idx) > 0:
                df.loc[idx, col_a], df.loc[idx, col_b] = df.loc[idx, col_b].values, df.loc[idx, col_a].values
    return df


def inject_skew_imbalance(df: pd.DataFrame, col: str, target_class, pct_keep: float = 0.1) -> pd.DataFrame:
    """8. Skew: Undersample majority to create extreme class imbalance."""
    df = df.copy()
    if col in df.columns:
        minority = df[df[col].astype(str) == str(target_class)]
        majority = df[df[col].astype(str) != str(target_class)]
        if len(minority) > 0 and len(majority) > 0:
            n_keep = max(1, int(len(majority) * pct_keep))
            maj_sampled = majority.sample(n=n_keep, random_state=SEED)
            return pd.concat([minority, maj_sampled], ignore_index=True)
    return df


def hack_titanic(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    df = inject_missing(df, "Age", 0.08)
    df = inject_missing(df, "Cabin", 0.15)
    df = inject_missing_placeholder(df, "Fare", placeholder=-999, pct=0.03)
    df = inject_duplicates(df, n_dup=10)
    df = inject_inconsistency(df, "Sex", 0.12)
    df = inject_outliers(df, "Age", pct=0.02, multiplier=10)
    df = inject_type_numeric_as_string(df, "Pclass", pct=0.05)
    df = inject_skew_imbalance(df, "Survived", target_class=1, pct_keep=0.4)  # 8. Skew
    df.to_csv(dst, index=False)


def hack_demand_forecasting(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    df = inject_missing(df, "sales", 0.04)
    df = inject_duplicates(df, n_dup=20)
    df = inject_date_format_mix(df, "date", 0.08)
    df = inject_outlier_negative(df, "sales", 0.02)
    df = inject_outliers(df, "sales", pct=0.01, multiplier=50)
    df.to_csv(dst, index=False)


def hack_customer_lifetime(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    df = inject_missing(df, "CustomerID", 0.05)
    df = inject_missing_empty_string(df, "Description", 0.03)
    df = inject_outlier_negative(df, "Quantity", 0.02)
    df = inject_outliers(df, "UnitPrice", pct=0.02, multiplier=100)
    df = inject_inconsistency(df, "Country", 0.1)
    df = inject_duplicates(df, n_dup=15)
    df = inject_date_format_mix(df, "InvoiceDate", 0.05)
    df.to_csv(dst, index=False)


def hack_telco_churn(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    df = inject_missing_empty_string(df, "PaymentMethod", 0.03)
    df = inject_inconsistency(df, "Churn", 0.15)
    df = inject_inconsistency(df, "gender", 0.1)
    n = int(len(df) * 0.04)
    idx = df.sample(n=n, random_state=SEED).index
    df["TotalCharges"] = df["TotalCharges"].astype(object)
    df.loc[idx, "TotalCharges"] = " "  # 5. Type: space instead of number
    df = inject_outliers(df, "MonthlyCharges", pct=0.02, multiplier=20)
    df = inject_duplicates(df, n_dup=8)
    df.to_csv(dst, index=False)


def hack_online_news(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    num_cols = df.select_dtypes(include=[np.number]).columns
    if len(num_cols) > 0:
        df = inject_missing(df, num_cols[0], 0.05)
        df = inject_outliers(df, num_cols[0], pct=0.02, multiplier=100)
    shares_col = [c for c in df.columns if "shares" in c.lower()]
    if shares_col:
        df = inject_missing_placeholder(df, shares_col[0], placeholder=-1, pct=0.03)
    df = inject_duplicates(df, n_dup=10)
    df.to_csv(dst, index=False)


def hack_food_delivery(src: Path, dst: Path) -> None:
    df = pd.read_csv(src)
    df = downsample_df_if_needed(df, src)
    df = inject_missing(df, "Courier_Experience_yrs", 0.06)
    df = inject_inconsistency(df, "Weather", 0.12)
    df = inject_inconsistency(df, "Vehicle_Type", 0.08)
    df = inject_outliers(df, "Delivery_Time_min", pct=0.02, multiplier=5)
    df = inject_outlier_negative(df, "Distance_km", 0.01)
    df = inject_duplicates(df, n_dup=5)
    df.to_csv(dst, index=False)


def main():
    OUT_DIR.mkdir(exist_ok=True)
    configs = [
        ("titanic/Titanic-Dataset.csv", "titanic_5mb", hack_titanic),
        ("Demand-Forecasting/train.csv", "Demand-Forecasting_5mb", hack_demand_forecasting),
        ("Demand-Forecasting/test.csv", "Demand-Forecasting_5mb", None),  # copy only
        ("Customer-Lifetime-Value/historical_transactions.csv", "Customer-Lifetime-Value_5mb", hack_customer_lifetime),
        ("Customer-Lifetime-Value/future_transactions.csv", "Customer-Lifetime-Value_5mb", None),
        ("Telco-Customer-Churn/Telco-Customer-Churn.csv", "Telco-Customer-Churn_5mb", hack_telco_churn),
        ("Online-News-Popularity/OnlineNewsPopularity.csv", "Online-News-Popularity_5mb", hack_online_news),
        ("Food-Delivery-Time/Food_Delivery_Times.csv", "Food-Delivery-Time_5mb", hack_food_delivery),
    ]

    for rel, subdir, hack_fn in configs:
        src = SCRIPT_DIR / rel
        dst_dir = OUT_DIR / subdir
        dst_dir.mkdir(parents=True, exist_ok=True)
        dst = dst_dir / src.name
        if not src.exists():
            print(f"Skip (not found): {rel}")
            continue
        if hack_fn:
            print(f"Hacking {rel} -> {subdir}/")
            hack_fn(src, dst)
        else:
            print(f"Copying {rel} -> {subdir}/")
            df = pd.read_csv(src)
            df = downsample_df_if_needed(df, src)
            df.to_csv(dst, index=False)

    # Copy Movie-Lens and downsample to ~5MB (originals stay full size)
    ml_src = SCRIPT_DIR / "Movie-Lens-100k"
    ml_dst = OUT_DIR / "Movie-Lens-100k_5mb"
    if ml_src.exists():
        import shutil
        if ml_dst.exists():
            shutil.rmtree(ml_dst)
        shutil.copytree(ml_src, ml_dst)
        total_mb = sum(f.stat().st_size for f in ml_dst.iterdir() if f.is_file()) / (1024 * 1024)
        if total_mb > TARGET_MB:
            u_data = ml_dst / "u.data"
            if u_data.exists():
                df = pd.read_csv(u_data, sep="\t", header=None, names=["user", "item", "rating", "ts"])
                df = df.sample(n=min(80000, len(df)), random_state=SEED)
                df.to_csv(u_data, sep="\t", header=False, index=False)
            for stem in ["u2", "u3", "u4", "u5", "ua", "ub"]:
                for ext in [".base", ".test"]:
                    (ml_dst / (stem + ext)).unlink(missing_ok=True)
        print("Copied Movie-Lens-100k -> Movie-Lens-100k_5mb/")

    # Write error catalog
    catalog = """# *_5mb – 含資料錯誤的 ~5MB 版本

- **`*_5mb/`**：僅此版本會縮小到 ~5MB，且**內含刻意注入的資料錯誤**，供測試資料品質檢查。
- **原始資料夾**（titanic/, Demand-Forecasting/ 等）：維持完整大小，不縮小、不修改。

## Error Types Injected

| Dataset | Missing | Placeholder | Duplicates | Type/Format | Outliers | Inconsistency | Skew |
|---------|---------|-------------|------------|-------------|----------|---------------|------|
| **Titanic** | Age (8%), Cabin (15%) | Fare = -999 (3%) | 10 rows | Pclass as string (5%) | Age×10 (2%) | Sex: male/Male/MALE (12%) | Survived 40% maj |
| **Demand-Forecasting** | sales (4%) | - | 20 rows | date: MM/DD/YYYY mix (8%) | sales×50, negative (2%) | - | - |
| **Customer-Lifetime-Value** | CustomerID (5%), Description empty (3%) | - | 15 rows | InvoiceDate format mix (5%) | UnitPrice×100, Quantity<0 (2%) | Country case (10%) | - |
| **Telco-Customer-Churn** | PaymentMethod empty (3%) | - | 8 rows | TotalCharges = " " (4%) | MonthlyCharges×20 (2%) | Churn/gender case (15%/10%) | - |
| **Online-News-Popularity** | numeric col (5%), shares=-1 (3%) | shares=-1 | 10 rows | - | numeric×100 (2%) | - | - |
| **Food-Delivery-Time** | Courier_Experience_yrs (6%) | - | 5 rows | - | Delivery_Time×5, Distance<0 (2%/1%) | Weather, Vehicle_Type (12%/8%) | - |

## Error Categories

1. **Missing**: NaN, empty string `""`, placeholder `-999` / `-1`
2. **Duplicates**: Exact duplicate rows appended
3. **Type/Format**: Numeric as string, mixed date formats
4. **Outliers**: Extreme values, negative where invalid
5. **Inconsistency**: Case variations (Male/male/MALE)
6. **Logical**: (Not heavily used to avoid corrupting joins)
7. **Skew**: (Optional; can add via oversampling)

## Usage

```bash
# Use *_5mb/ folders in your pipeline to test data quality checks
python -c "import pandas as pd; df = pd.read_csv('dataset/titanic_5mb/Titanic-Dataset.csv'); print(df.isna().sum())"
```
"""
    (OUT_DIR / "ERROR_CATALOG_5mb.md").write_text(catalog, encoding="utf-8")
    print("\nWrote ERROR_CATALOG_5mb.md")
    print("Done.")


if __name__ == "__main__":
    main()
