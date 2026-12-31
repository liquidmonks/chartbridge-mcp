# Google Health API v4 setup

ChartBridge reads wearable and wellness vitals (heart rate, resting heart rate, SpO2, weight, sleep, steps) from the [Google Health API](https://developers.google.com/health) using your **own** Google Cloud project.

## 1. Create OAuth credentials

1. In Google Cloud Console, create (or pick) a project and enable the **Google Health API**.
2. Configure the **OAuth consent screen**. Add yourself as a test user while the app is in testing.
3. Create an **OAuth client ID** of type **Desktop app**.
4. Put the values in `.env`:

```ini
GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<desktop-app secret>
GOOGLE_REDIRECT_URI=http://127.0.0.1:4124/callback
```

Google documents Desktop-app client secrets as non-confidential, but keep them out of git anyway (`.env` is ignored).

## 2. Scopes requested (read-only)

- `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
- `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
- `https://www.googleapis.com/auth/googlehealth.sleep.readonly`

ChartBridge **does not** send `include_granted_scopes=true`. That way, legacy Google Fit grants can't get mixed into the token and cause `403` errors on the data plane.

## 3. Sign in and sync

```bash
node dist/index.js auth google
node dist/index.js sync
```

## 4. Multiple profiles (optional)

To connect a second Google Health account alongside your primary profile without touching existing data:

1. Add the secondary profile to `.env` (e.g. `CHARTBRIDGE_PROFILES=dahlia:Dahlia`).
2. If your Google Cloud OAuth consent screen is in **Testing** mode, add the secondary account's email under **Audience → Test users**.
3. Sign in and sync for that profile:

```bash
node dist/index.js auth google --profile dahlia
node dist/index.js sync --profile dahlia
```

MCP tools accept an optional `profile` parameter (e.g. `get_live_vitals({ profile: "dahlia" })`), and `list_profiles` lists all configured/connected profiles.

## Notes on data types

- Raw points come from `GET https://health.googleapis.com/v4/users/me/dataTypes/{type}/dataPoints`, filtered to a time range.
- These types are **rollup-only**: `floors`, `total-calories`, `active-minutes`, `calories-in-heart-rate-zone`, `time-in-heart-rate-zone`, `daily-heart-rate-zones`. ChartBridge never calls `list` on them; the client only offers `:dailyRollUp` for those types.
- Response field shapes are covered by **synthetic fixtures** only. If you hit an unmapped field on a real account, please open an issue describing the *shape*, with values replaced by fake ones. Never include real data.
