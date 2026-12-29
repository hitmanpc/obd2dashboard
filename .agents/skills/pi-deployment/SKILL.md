---
name: pi-deployment
description: Plan or perform an approved Raspberry Pi deployment, Chromium kiosk refresh or post-deploy verification for this dashboard.
---

Check the target revision, PR checks, latest deploy-local.yml runs and
current desktop/kiosk state. Consult `docs/raspberry-pi-deployment.md` and
`docs/kiosk.md`. Confirm authorization for each merge and interruption.
Do not reboot or change vehicle mode as a recovery shortcut.

1. For a merge, monitor the automatic main push run by SHA. Documentation-only
   pushes skip deployment. Avoid dispatching a duplicate deploy. Respect desktop
   mode and check whether the workflow actually replaced the containers.
2. For a requested manual operation use `deploy-local.yml` on main and specify
   the operation explicitly. A launcher update requires an approved
   `refresh-kiosk`. Check for an existing supervisor before retrying a failure.
3. For an active kiosk, verify with
   `gh workflow run deploy-local.yml --ref main -f operation=verify-kiosk`.
   Match the new run by event and time. Read the verification logs for checkout,
   mode, device mappings, HTTP probes, advancing traffic and fullscreen placement.
4. If verification fails, collect read-only diagnostics and report the failed
   step before any further interruption. Distinguish remote checks from owner
   confirmation of visible gauges.
