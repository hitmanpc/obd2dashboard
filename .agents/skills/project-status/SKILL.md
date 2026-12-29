---
name: project-status
description: Summarize OBD2 Dashboard progress, open issues and PRs, CI, and Pi health when starting a session or reviewing remaining work.
---

Run read-only checks from the repository root. Use Central time for the report.

```bash
TZ=America/Chicago date
git status -sb
gh issue list --limit 100
gh pr list --limit 100
gh run list --branch main --workflow ci.yml --limit 3
gh run list --branch main --workflow deploy-local.yml --limit 8
```

Compare the latest main commit with the last successful deployment and
verification logs. Inspect the operation and checkout printed by the Pi.
A successful status job or image build alone does not establish deployment.
Documentation-only changes may leave the Pi on a previous commit.

Distinguish the last recorded check from current health. Use a read-only
probe if reachable. Report missing access or stale evidence explicitly.
Group next steps by local work, bench hardware, vehicle and owner decisions.
Keep private device details out of public output.
