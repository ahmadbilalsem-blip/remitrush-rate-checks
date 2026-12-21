# RemitRush rate checks

This project tests fresh transfer-rate snapshots in an isolated runner. It checks for empty results, missing providers, invalid rates, expired quotes and incomplete route coverage. Only aggregate counts and status appear in logs. After validation, scheduled checks publish only the eligible public snapshot to the existing calculator storage. No site deployment is involved. The runner discards private journals and the private merged table.

## Checks

* **Public runner check** makes one request to the documented Wise comparison API daily at 10:05 UTC and when the check itself changes on main. It requires no credentials and only tests connectivity and response shape.
* **Validate rate snapshots** runs a comparison check at minute 35 of each hour. The daily check at 11:00 UTC combines direct quotes with comparison estimates. A successful run can include partial provider coverage. Review warnings for gaps.

The workflows use standard GitHub-hosted Ubuntu runners. GitHub can delay scheduled runs and disables public schedules after 60 days of repository inactivity. Check the Actions tab for actual runs and their outcomes.

## Access

Only trusted maintainers should have write access. They can change the workflow that handles secrets. Use the reader App described below or a fine-grained Contents read token limited to the input repository in `COLLECTOR_READ_TOKEN`. Rotate personal tokens before expiry. Never commit credentials, private files or collected rates. The input revision must be reviewed before changing it.

The public runner check and full collection are separate. A successful public runner check alone does not establish full collection or automatic scheduling.

## Running the checks

Once the read-only credential is in place, choose **Actions → Validate rate snapshots → Run workflow**. Use **daily** to test all configured routes, **hourly** for comparisons alone, or **sample** for a single route. The daily check fails if any route lacks a valid result after merging, or if an enabled direct provider returns nothing. Hourly estimates alone can cover fewer routes.

Set the repository variable `REMITNAV_PRIVATE_PRICES_ENABLED` to `false` to pause automatic checks. Manual tests remain available. Avoid running duplicate collectors. Set the variable back to `true` to resume scheduled checks.


## Live rate updates

Scheduled daily and hourly runs publish after validation when all four storage secrets are configured. Set `R2_ENDPOINT_URL` to the HTTPS Cloudflare R2 S3 endpoint without a bucket path. Store the production bucket name as `R2_BUCKET`. Use a dedicated Object Read & Write credential scoped to that bucket for `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Never use a global key. Only the publication and private history steps receive storage credentials.

Manual runs default to validation only. Select **daily** or **hourly** and check **Publish** to request a live update. Sample runs and the one-route connectivity check cannot publish. Missing storage credentials fail publication and access checks.

Daily runs require every configured route to have an eligible result. Hourly runs restore unexpired quotes and refresh eligible comparison estimates. The publisher checks the existing production snapshot before writing, validates the public data format, then switches the active manifest using a conditional write. It verifies the new snapshot ID against the live health endpoint and restores the previous manifest if verification fails. Confirm that the final publishing step succeeded and that the reported snapshot ID matches the [live health endpoint](https://remitrush.com/api/health). No private table, archive or website files are uploaded by this workflow.

## Reliability setup

1. Create a private GitHub App with webhooks disabled, repository Contents read only and no organization or account permissions. Install it only on the private input repository. In the public runner repository's Actions secrets, set `COLLECTOR_APP_CLIENT_ID` and `COLLECTOR_APP_PRIVATE_KEY` (full PEM). The workflow requests a fresh installation token per run. Keep the old token during migration. Run **Validate rate snapshots** with **credentials_only** selected and **publish** cleared. Confirm the App step succeeded and the log confirms App access and bucket reads before removing the backup. This test cannot verify write permission.
2. In Cloudflare, check the bucket credential's TTL. For expiring credentials set the Actions variable `R2_EXPIRES_ON` to the UTC expiration date in YYYY-MM-DD format. Rotate before expiry with overlapping keys. Pause scheduling and wait for current jobs to finish before changing both secrets, test read access, then resume. Revoke the previous key after the next verified scheduled publish. R2 does not expose the expiration through storage reads. For a non-expiring scoped key leave the variable empty and rotate periodically.
3. Enable failed Actions notifications in GitHub notification settings for the scheduling account. **Monitor live rate updates** runs twice an hour and reports stale snapshots (3 hours), overdue daily updates (27 hours), coverage and authentication warnings, and known expiration dates within two weeks. GitHub can delay or omit scheduled runs. A manual monitor run defaults to observation only. Automatic recovery can request one normal validated refresh after a missed schedule or temporary setup failure. It holds off for six hours after a recovery and avoids retries for access, data or publishing failures. Mondays at 08:23 UTC the reporting job writes aggregate results to STATUS.md. This requires Actions push access to main. Weekly reports provide regular activity but cannot guarantee GitHub will keep schedules active.

### Independent standby

Use a separate private GitHub App with only Actions read and write, webhooks disabled, installed only on this public repository. Never reuse the collector key. The deployed Worker checks GitHub at minutes 1 and 31 of each hour. Recovery is enabled in the checked-in configuration. For a new installation, temporarily set `RECOVERY_ENABLED` to the string `false` before deploying. Deploy the scheduled-only Worker using `npx wrangler deploy --dry-run` to check packaging, then `npx wrangler deploy` on the intended Workers Free account with one available cron trigger. Set Worker secrets `WATCH_CLIENT_ID` and `WATCH_PRIVATE_KEY` using the dashboard or Wrangler secret put. It has no website route or storage binding. Check scheduled logs for a successful inspection, then set `RECOVERY_ENABLED` to the string `true` in the Worker configuration and redeploy. Preserve this value across deployments. It re-enables only workflows GitHub disabled for inactivity and requests a monitor check after reactivation or a 90-minute monitoring gap. Manual pauses remain in effect. With both App secrets absent and recovery disabled, the Worker inspects public workflow activity anonymously. Check scheduled execution errors for inactivity or overdue monitoring. Repair requires the separate standby App.

Run `node --test tests/*.mjs` for simulated failure and recovery tests. Use `node ops/monitor.mjs` with authenticated GitHub CLI for a read-only production check. Standard public GitHub runners and the Workers Free allowance are intended for this setup. Check current service limits, storage operations and provider quotas separately.

## Rate history

After live verification a separate step saves a private compressed copy of eligible published observations. It checks the active snapshot and catches up missing history from the two retained predecessors. An archive failure does not undo a successful live publication. Check the history step and monitor annotations for warnings. A repeated observation timestamp can indicate a carried quote. Use the original observation time and ID for trend analysis. Private journals, keys and unapproved prices never belong in this repository.

To check or backfill the retained snapshots, manually run **Validate rate snapshots** with the **history** scope. Leave both publish and credentials-only unchecked. History skips provider collection and the live switch. It verifies the current live ID before copying any missing approved snapshots to the private archive. It cannot recover already deleted snapshots.
