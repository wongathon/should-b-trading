# Should I Be Trading?

Bloomberg Terminal-style market dashboard for swing traders. The app aggregates live or latest-available market data, scores the environment, and outputs a clear trading decision: `YES`, `CAUTION`, or `NO`.

## Stack

- Frontend: React + Vite
- Backend: Express + TypeScript
- Shared logic: reusable scoring engine in `shared/`
- Refresh cadence: 45 seconds on the client, 30-second server cache

## What It Does

- Computes a `Market Quality Score` from volatility, momentum, trend, breadth, and macro/liquidity
- Computes a separate `Execution Window Score` for whether setups are actually working
- Surfaces a plain-English summary designed to read like a personal risk manager
- Flags macro event risk such as FOMC proximity
- Provides `Swing Trading` and `Day Trading` modes with tighter decision thresholds for day traders

## Data Inputs

Primary live feed uses a modular market data provider in server/providers/marketDataProvider.ts. By default it uses Stooq for equities and ETF history, FRED for VIX and 10-year Treasury series, and the Federal Reserve calendar page for FOMC event risk.

Live metrics included:

- VIX, VVIX, SPY, QQQ, TNX, DXY
- SPY vs 20d/50d/200d moving averages
- QQQ vs 50d moving average
- SPY 14-day RSI
- Sector ETF relative performance across all 11 S&P sectors
- Breadth proxies from a representative liquid stock universe
- Nasdaq new highs vs new lows proxy from a Nasdaq-heavy basket
- Execution-window behavior from a leadership basket

When some live data is unavailable, the backend degrades gracefully to partial live output or a fallback snapshot.

## Scoring Formula

Market Quality Score is a weighted average:

- Volatility: 25%
- Momentum: 25%
- Trend: 20%
- Breadth: 20%
- Macro/Liquidity: 10%

Decision thresholds:

- `80-100`: `YES`
- `60-79`: `CAUTION`
- `<60`: `NO`

Execution Window Score is shown separately and is not included in the weighted Market Quality Score.

## Run Locally

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
npm start
```

Vercel deploy:

```bash
npx vercel
```

Production deploy:

```bash
npx vercel --prod
```

Optional premium equity feeds:

```bash
export EQUITY_DATA_PROVIDER=polygon
export POLYGON_API_KEY=your_key_here
npm start
```

```bash
export EQUITY_DATA_PROVIDER=twelveData
export TWELVE_DATA_API_KEY=your_key_here
npm start
```

If no premium provider is configured, the app stays on the Stooq plus FRED default path.

For Vercel, add these environment variables in the project settings only if you want a premium equity provider:

- `EQUITY_DATA_PROVIDER=polygon` with `POLYGON_API_KEY`
- `EQUITY_DATA_PROVIDER=twelveData` with `TWELVE_DATA_API_KEY`

Server API:

- `GET /api/dashboard?mode=swing`
- `GET /api/dashboard?mode=day`

## Example Output

Example snapshot included in the fallback mode:

- Decision: `CAUTION`
- Market Quality Score: `68.4%`
- Execution Window Score: `67.6%`
- Summary: `This is a strong trend environment, but the evidence is uneven: breadth is expanding and volatility is manageable. Market quality is 68.4 and the execution window is 67.6. Setups are working inconsistently, so keep selectivity high.`

## API Recommendations

Free / low-cost:

- Stooq for daily equities and ETF history without API keys
- FRED for official macro series like VIX and 10-year yields
- Federal Reserve calendar page for FOMC timing
- FRED for macro series if you want a more official TNX/DXY replacement path
- Alpha Vantage or Twelve Data for backup quote feeds

Paid / production-grade:

- Polygon.io
- Intrinio
- Financial Modeling Prep
- Nasdaq Data Link
- Barchart

## Notes

- Breadth and execution metrics are intentionally modular and live in `server/marketDataService.ts` plus `shared/scoring.ts` so you can swap providers or tighten formulas quickly.
- The market data adapter lives in `server/providers/marketDataProvider.ts`; scoring does not need to change when you switch between Stooq, Polygon, or Twelve Data for equities.
- The current breadth implementation uses a representative universe proxy rather than full exchange-wide constituents. That keeps API load reasonable while preserving useful regime detection.
