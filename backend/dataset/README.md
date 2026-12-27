# Muse Datasets Overview

This repository contains several datasets categorized by their difficulty.

## Scripts

- **`downsample_to_5mb.py`** – (Deprecated) Shrinks originals in-place. Prefer `create_hacked_5mb.py` which keeps originals full size.
- **`create_hacked_5mb.py`** – Create `*_5mb/` folders (e.g. `titanic_5mb`, `Movie-Lens-100k_5mb`) with intentional data errors for testing. Run: `python create_hacked_5mb.py`
- **`benchmark_operations.py`** – Measure time for load, filter, groupby, describe, sort, merge. Run: `python benchmark_operations.py` Each dataset is suited for different machine learning tasks such as regression, classification, recommendation, and time series forecasting.

---

## 🟢 Easy

### 1. Titanic
- **Task Overview:** You are a historical data analyst. Your goal is to predict which passengers survived the sinking of the Titanic based on their personal traits (like age, gender, and ticket class).
- **Key Features:** `PassengerId`, `Pclass`, `Sex`, `Age`, `Fare`, `Embarked`, etc.
- **Target:** `Survived` (0 = No, 1 = Yes).

### 2. Food Delivery Time (`Food-Delivery-Time`)
- **Task Overview:** You work for a food delivery platform. Your goal is to predict exactly how many minutes it will take for a courier to deliver an order so the app can show a reliable ETA to the hungry customer.
- **Key Features:** `Distance_km`, `Weather`, `Traffic_Level`, `Vehicle_Type`, `Preparation_Time_min`, `Courier_Experience_yrs`.
- **Target:** `Delivery_Time_min` (minutes).

### 3. Demand Forecasting (`Demand-Forcasting`)
- **Task Overview:** You are an inventory manager for a retail chain. You need to forecast how many units of specific products will be sold in the future, so you can stock the right amount of items in your stores.
- **Key Features:** `date`, `store`, `item`.
- **Target:** `sales` (number of items sold).

---

## 🟡 Medium

### 4. Telco Customer Churn (`Telco-Customer-Churn`)
- **Task Overview:** You are a customer success manager at a telecommunications firm. Your job is to identify which customers are likely to cancel their subscriptions soon, so your team can proactively offer them retention deals.
- **Key Features:** `tenure`, `InternetService`, `Contract`, `MonthlyCharges`, `TotalCharges`, etc.
- **Target:** `Churn` (Yes/No).

### 5. Customer Lifetime Value (`Customer-Lifetime-Value`)
- **Task Overview:** You are an e-commerce data scientist. Your objective is to analyze past purchase behaviors to predict which customers will bring in the most revenue over their lifetime, helping the marketing team target VIPs.
- **Available Files:** Pre-split into `historical_transactions.csv` (observation window) and `future_transactions.csv` (prediction window).
- **Key Features:** `InvoiceNo`, `StockCode`, `Quantity`, `UnitPrice`, `CustomerID`, `Country`, `InvoiceDate`.
- **Target:** Derived (e.g., calculated future revenue per `CustomerID` using `future_transactions.csv`).

---

## 🔴 Hard

### 6. Movie-Lens 100k (`Movie-Lens-100k`)
- **Not included in this repository.** Its license does not allow redistribution. Download it from [GroupLens](https://grouplens.org/datasets/movielens/100k/) and unzip it into `backend/dataset/Movie-Lens-100k/`.
- **Task Overview:** You are an AI engineer at a streaming service. Your goal is to build a system that understands a user's taste and recommends movies they will love but haven't watched yet.
- **Key Features:**
  - `u.data`: User ratings and timestamps.
  - `u.item`: Movie metadata and genres.
  - `u.user`: User demographic information (age, gender, occupation, zip code).
- **Target:** Rating prediction (1-5 stars) for unseen movies.

### 7. Online News Popularity (`Online-News-Popularity`)
- **Task Overview:** You are a digital media strategist. You need to predict how viral an article will be (how many times it will be shared) before it gets published, based on its title, keywords, and content style.
- **Key Features:** 61 attributes including content uniqueness, data channels, NLP topic closeness (`LDA_00`-`04`), sentiment polarity, and URL patterns.
- **Target:** `shares` (number of times the article was shared).
