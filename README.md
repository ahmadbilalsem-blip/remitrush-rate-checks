# RemitRush rate checks

This project tests fresh transfer-rate snapshots in an isolated runner. It checks for empty results, missing providers, invalid rates, expired quotes and incomplete route coverage. Only aggregate counts and status appear in logs. After validation, scheduled checks publish only the eligible public snapshot to the existing calculator storage. No site deployment is involved. The runner discards private journals and the private merged table.

## Checks

* **Public runner check** makes one request to the documented Wise comparison API daily at 10:05 UTC and when the check itself changes on main. It requires no credentials and only tests connectivity and response shape.
* **Validate rate snapshots** runs a comparison check at minute 35 of each hour. The daily check at 11:00 UTC combines direct quotes with comparison estimates. A successful run can include partial provider coverage. Review warnings for gaps.

The workflows use standard GitHub-hosted Ubuntu runners. GitHub can delay scheduled runs and disables public schedules after 60 days of repository inactivity. Check the Actions tab for actual runs and their outcomes.

## Access

Only trusted maintainers should have write access. They can change the workflow that handles secrets. The full check needs a fine-grained read-only token limited to the input repository, stored as the Actions secret `COLLECTOR_READ_TOKEN`. Rotate it before expiry. Never commit credentials, private files or collected rates. The input revision must be reviewed before changing it.

The public runner check and full collection are separate. A successful public runner check alone does not establish full collection or automatic scheduling.

## Running the checks

Once the read-only credential is in place, choose **Actions → Validate rate snapshots → Run workflow**. Use **daily** to test all configured routes, **hourly** for comparisons alone, or **sample** for a single route. The daily check fails if any route lacks a valid result after merging, or if an enabled direct provider returns nothing. Hourly estimates alone can cover fewer routes.

Set the repository variable `REMITNAV_PRIVATE_PRICES_ENABLED` to `false` to pause automatic checks. Manual tests remain available. Avoid running duplicate collectors. Set the variable back to `true` to resume scheduled checks.


## Live rate updates

Scheduled daily and hourly runs publish after validation when all four storage secrets are configured. Set `R2_ENDPOINT_URL` to the HTTPS Cloudflare R2 S3 endpoint without a bucket path. Store the production bucket name as `R2_BUCKET`. Use a dedicated Object Read & Write credential scoped to that bucket for `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Never use a global key. The publishing step alone receives the storage credentials.

Manual runs default to validation only. Select **daily** or **hourly** and check **Publish** to request a live update. Sample runs and the one-route connectivity check cannot publish. A missing storage configuration causes a warning on scheduled validation and blocks a manual publish.

Daily runs require every configured route to have an eligible result. Hourly runs restore unexpired quotes and refresh eligible comparison estimates. The publisher checks the existing production snapshot before writing, validates the public data format, then switches the active manifest using a conditional write. It verifies the new snapshot ID against the live health endpoint and restores the previous manifest if verification fails. Confirm that the final publishing step succeeded and that the reported snapshot ID matches the [live health endpoint](https://remitrush.com/api/health). No private table, archive or website files are uploaded by this workflow.
