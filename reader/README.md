# Photo reader (Cloud Run function)

Reads cage-card photos with Claude for the colony app's **Add / Remove from photos**
(docs/FRAMEWORK.md §4). The browser sends a resized photo plus the user's Google token; the
function checks the user, asks Claude, and returns the reading. It stores nothing.

| File | What |
|---|---|
| `main.py` | the HTTP function `read_card`: token check, caps, CORS, the Claude call |
| `prompts.py` | what to read from a card (from v1's prompts) |
| `schemas.py` | the JSON shape of a reading (structured outputs); `app/domain/cards.js` reads it |
| `test_main.py` | tests with Google and Claude faked: `pip install -r requirements.txt pytest && pytest` |

**Status:** written, not yet deployed or run. Deploying waits on decisions listed in
docs/FRAMEWORK.md §10 (billing, the Anthropic account, who may use it, region).

## Deploying (once those are decided)

Run by the lab account, in project 676755413134, with the Google Cloud CLI:

1. Put the Anthropic API key in Secret Manager (never in the repo or a chat):
   `gcloud secrets create anthropic-api-key --data-file=-` and paste the key, then Ctrl+Z / Ctrl+D.
2. Deploy (replace `REGION`; keep `--max-instances=1` so the daily caps are lab-wide):

   ```
   gcloud functions deploy colony-reader --gen2 --runtime=python312 --region=REGION ^
     --source=reader --entry-point=read_card --trigger-http --allow-unauthenticated ^
     --max-instances=1 --memory=512Mi --timeout=120s ^
     --set-env-vars=GOOGLE_CLIENT_ID=676755413134-00ttdalmvio7fkp7eprvs27dcdb3om84.apps.googleusercontent.com,SHEET_ID=<colony Sheet ID> ^
     --set-secrets=ANTHROPIC_API_KEY=anthropic-api-key:latest
   ```

   `--allow-unauthenticated` lets browsers reach it; the function itself refuses anyone without a
   colony-app Google token who can edit the colony Sheet (or is in `ALLOWED_EMAILS`).
3. Put the printed URL in `app/config.js` as `READER_URL` and push.

Other settings (`DAILY_CAP`, `USER_DAILY_CAP`, `MODEL`, `EFFORT`, `FALLBACKS`, `ALLOWED_ORIGINS`)
are described at the top of `main.py`. The default model, `claude-opus-5-6`, needs the Anthropic
organization's data retention set to at least 30 days (it isn't available under zero data
retention). Set a monthly spend limit on the Anthropic account as the hard ceiling on cost.

## Trying the review screen without the function

Run `tools/serve.ps1` and open `http://localhost:8642/app/?reader=fake`: photos are "read" as
two made-up cards. Note that Apply still writes to the Sheet the app opens.
