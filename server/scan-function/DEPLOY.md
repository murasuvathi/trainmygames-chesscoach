# Deploying the scoresheet reader (Google Cloud)

One small Cloud Function that passes a photo to Google Cloud Vision and returns the text row by row.
No key files: the function uses its own service account. Cost: the first 1,000 Vision images each month are free,
then about $1.50 per 1,000. The function is capped at 150 images a day (see `DAILY_CAP`).

Run these in Cloud Shell (https://shell.cloud.google.com) or any machine with `gcloud`, signed in to your project.

```bash
# 0. choose your project
gcloud config set project YOUR_PROJECT_ID

# 1. turn on the services
gcloud services enable cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com vision.googleapis.com

# 2. get the code (this repo) and deploy
git clone https://github.com/murasuvathi/trainmygames-chesscoach.git
cd trainmygames-chesscoach/server/scan-function
gcloud functions deploy chesscoach-scan \
  --gen2 --runtime=nodejs20 --region=us-central1 \
  --source=. --entry-point=scan --trigger-http --allow-unauthenticated \
  --max-instances=1 --memory=512Mi --timeout=60s \
  --set-env-vars=ALLOWED_ORIGINS=https://murasuvathi.github.io,DAILY_CAP=150,PER_IP_HOUR=12

# 3. the URL to give Claude / put in js/config.js
gcloud functions describe chesscoach-scan --gen2 --region=us-central1 --format='value(serviceConfig.uri)'
```

Then set `SCAN_URL` in `js/config.js` to that URL, commit and push.

## Protect your wallet (recommended)
* Billing -> Budgets & alerts -> create a budget of e.g. $5 with email alerts at 50% and 100%.
* `--max-instances=1` and `DAILY_CAP` limit how many photos can be read per day. Raise `DAILY_CAP` if many people will use the site.
* Only the Chess Coach site's address (`ALLOWED_ORIGINS`) can call it from a browser. Someone could still call the URL directly, which is what the daily cap is for.

## Test
```bash
curl -s -X POST "$URL" -H "Origin: https://murasuvathi.github.io" -H "Content-Type: application/json" \
  -d "{\"image\":\"$(base64 -w0 sheet.jpg)\"}"
```

## Update or remove
* Update: run the `gcloud functions deploy` command again.
* Remove: `gcloud functions delete chesscoach-scan --gen2 --region=us-central1`.
