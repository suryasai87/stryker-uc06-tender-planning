# Created workspace resources (UC06 Tender Planning & Tracking)

Workspace: https://fevm-serverless-stable-bico5u.cloud.databricks.com (profile `fevm-serverless-stable-bico5u`).
Everything below was created by this build and is prefixed / named with `stryker-uc06-tender-planning` or its schema.
Nothing else was created, modified or deleted (shared Lakebase project `stryker-demo` and its `production` branch
were only used, not changed; no branches or projects were created).

| Type | Name / id | Link |
|---|---|---|
| Databricks App | `stryker-uc06-tender-planning` (SP client id `25d026bc-ee9c-4a66-9b47-bffb76a40b57`) | https://stryker-uc06-tender-planning-7474646946702553.aws.databricksapps.com · https://fevm-serverless-stable-bico5u.cloud.databricks.com/apps/stryker-uc06-tender-planning |
| Job (serverless, schedule PAUSED) | `stryker-uc06-tender-planning-build` (id 190498347776716) | https://fevm-serverless-stable-bico5u.cloud.databricks.com/jobs/190498347776716 |
| UC schema | `serverless_stable_bico5u_catalog.stryker_uc06_tender_planning` (24 tables: 11 bronze, 8 silver, 5 gold) | https://fevm-serverless-stable-bico5u.cloud.databricks.com/explore/data/serverless_stable_bico5u_catalog/stryker_uc06_tender_planning |
| UC grants | app SP: USE CATALOG on `serverless_stable_bico5u_catalog`; USE SCHEMA + SELECT on the schema | (same schema page, Permissions tab) |
| Lakebase Postgres schema | `stryker_uc06_tender_planning` in `databricks_postgres` on `projects/stryker-demo/branches/production` — created and owned by the app SP (17 tables: 10 workflow + 6 `srv_*` serving copies + `schema_migrations`) | https://fevm-serverless-stable-bico5u.cloud.databricks.com/lakebase/projects/stryker-demo |
| Lakebase role | `dbrx-apps-25d026bc-ee9c-4a66-9b47-bffb76a40b57` (LAKEBASE_OAUTH_V1) — created automatically by the app's `postgres` resource binding | (project roles page) |
| Bundle state / files | `/Workspace/Users/suryasai.turaga@databricks.com/.bundle/stryker_uc06_tender_planning/dev` | https://fevm-serverless-stable-bico5u.cloud.databricks.com/#workspace/Users/suryasai.turaga@databricks.com/.bundle/stryker_uc06_tender_planning/dev |

No Genie space, volume, dashboard or secret scope was created (none needed). Notification adapters (SMTP, Teams
webhook) are not configured, so messages are recorded as SIMULATED in the Lakebase outbox.

Teardown (only these): `databricks bundle destroy --profile fevm-serverless-stable-bico5u` (app + job), then
`DROP SCHEMA serverless_stable_bico5u_catalog.stryker_uc06_tender_planning CASCADE` and, as the schema owner,
`DROP SCHEMA stryker_uc06_tender_planning CASCADE` in Lakebase.
