# *_5mb – 含資料錯誤的 ~5MB 版本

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
