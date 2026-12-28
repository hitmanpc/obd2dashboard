# Release candidate checks

Use **Actions → CI → Run workflow** on the candidate branch. Record the run URL
and full commit SHA in [#37](https://github.com/hitmanpc/obd2dashboard/issues/37).
The manual CI run uses GitHub-hosted machines and does not publish or deploy.
Avoid creating a version tag to test CI. A tag matching `v*.*.*` calls this
same suite and then starts publication automatically on success.

Check these results against the candidate SHA.

- Backend tests, virtual serial recovery and the simulated snapshot replay pass.
- Frontend build and tests pass with Node 22, matching the Docker build.
- The emulator stack serves moving simulated WebSocket readings.
- Production containers build and run on both hosted AMD64 and native ARM64.
  Inspect the architecture, image IDs and HTTP probes in both logs. These
  checks use `/dev/null` in place of a USB adapter.

Before tagging, complete the [Pi install and rollback checks](raspberry-pi-deployment.md),
[kiosk checks](kiosk.md) and vehicle validation. Record tested adapter firmware,
PID support and known limitations alongside the [telemetry reference](telemetry.md).
Published images are rebuilt by Buildx. Verify their registry digests and both
architectures separately in [#38](https://github.com/hitmanpc/obd2dashboard/issues/38).

## Runner compatibility

The workflows pin JavaScript actions to full commits. When refreshing pins,
verify the upstream action runtime, release notes and runner requirements.
[Checkout v7](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/README.md)
runs on Node 24 and requires runner 2.327.1 or newer. The Pi checkout keeps
credential persistence disabled. Check the runner version in the latest
self-hosted job's setup log before updating the Pi workflow.

## Dependency audit

The weekly **Dependency Updates** workflow prints the full npm audit. It fails
for any finding in a shipped dependency or a critical one in a development tool.
React, React DOM and web-vitals ship in the browser bundle. The production image
serves static files from nginx without Node or `node_modules`.

The remaining findings come from development tools pinned by `react-scripts` 5
(webpack-dev-server and SVG tooling). Their fixes need major versions that
`react-scripts` 5 does not support, so clearing them means replacing it. The
`overrides` in `frontend/package.json` can be removed with it. Until then, run
`npm start` only on a trusted network.
