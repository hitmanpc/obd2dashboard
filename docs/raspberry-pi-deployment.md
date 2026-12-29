# Raspberry Pi deployment

Use 64-bit Raspberry Pi OS, Git, curl, Docker Engine and Docker Compose V2
with support for `up --wait --wait-timeout`. See the [quick start](../QUICKSTART.md)
for installation. On a trusted LAN, the dashboard listens on port 3000 and the
backend on port 8000. These services have no authentication. Keep them off the public internet.

## Dashboard mode

Use one checkout in `~/Documents/obd2dashboard`. Save these settings in
its untracked `.env` file for emulator testing. Preserve unrelated settings.

```dotenv
OBD_MODE=emulator
OBD_DEVICE=/dev/ttyUSB0
```

Run `bash deploy-pi.sh --local` after changing the file. Both modes serve
the built dashboard at `http://<pi-ip>:3000`. The installer uses Compose to
read the configuration. Exported environment variables override the file.

| OBD_MODE | Compose file | Expected result |
| --- | --- | --- |
| `emulator` | `docker-compose.emulator.yml` | Simulated data through a virtual serial link, no USB devices. Port 8000 is loopback only. |
| `vehicle` (default) | `docker-compose.prod.yml` | Live adapter data. The emulator is stopped and never substitutes for a missing adapter. |

For vehicle mode, connect the adapter, set `OBD_MODE=vehicle` and select
the device below. The installer runs a temporary Node container that checks
the dashboard, the WebSocket source, advancing samples and the unit switch.
It reports failure after 45 seconds without readings. Check the ignition,
device mapping and backend logs. Missing readings stay unavailable.
Prebuilt image tags apply only to vehicle deployments.

For emulator recovery testing use the following commands with the dashboard
open. Confirm readings clear and return without a browser reload.

```bash
docker compose -f docker-compose.emulator.yml stop obd_emulator
docker compose -f docker-compose.emulator.yml start obd_emulator
docker compose -f docker-compose.emulator.yml run --rm -T check
```

## Choose the adapter

Connect the adapter before starting production. Find it with
`ls -l /dev/serial/by-id/ /dev/ttyUSB* /dev/ttyACM*`. The default host device is
`/dev/ttyUSB0`. To use a different host path, export it before deploying.

```bash
export OBD_DEVICE=/dev/ttyACM0
```

For a persistent setting, add `OBD_DEVICE=/dev/ttyACM0` to the checkout's
local `.env` file. The container always sees the selected device at
`/dev/ttyUSB0`. For GPIO UART, enable the serial interface and disable the
serial login console in raspi-config before selecting `/dev/serial0`.

## Install and update

Download the installer **outside** the checkout. Git needs an empty destination
for the initial clone. If migrating an existing installation, stop the old stack
from its original directory before switching paths. Keep your local settings.

```bash
cd "$HOME"
curl -fsSL https://raw.githubusercontent.com/hitmanpc/obd2dashboard/main/deploy-pi.sh -o deploy-pi.sh
bash ./deploy-pi.sh
```

The installer clones or fast-forwards main in `~/Documents/obd2dashboard`.
It builds the checked-out revision before replacing containers. To use a
published pair of compatible images instead, export `IMAGE_TAG` with their
shared tag before running the script. The script exits on pull or build failure.

The [Pi workflow](https://github.com/hitmanpc/obd2dashboard/actions/workflows/deploy-local.yml)
builds the emulator mode backend and frontend on GitHub for each commit on main.
The Pi downloads both before replacing containers. Later starts reuse them while
the checkout matches. In desktop mode the Pi downloads them without starting
anything. The simulated adapter image is still built on the Pi. Running the
script by hand at a commit without downloaded images builds everything on the Pi.

To update later, run the following from the Pi.

```bash
cd ~/Documents/obd2dashboard
bash ./deploy-pi.sh
```

Use `bash ./deploy-pi.sh --local` to build a specific checkout without fetching
main. Add `--force-recreate` to replace unchanged containers.

## Verify and manage production

The commands below use vehicle mode. Substitute `docker-compose.emulator.yml` for emulator mode. Bare `docker compose up`
loads the development emulator. Stop one stack before starting the other.

```bash
cd ~/Documents/obd2dashboard
docker compose -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:3000/ >/dev/null
hostname -I
```

The health endpoint reports HTTP readiness independently of the adapter.
Open `http://<pi-ip>:3000` from another device. Check for changing readings
and WebSocket frames on `/ws`. Reboot the Pi and repeat these checks. Docker
must start at boot and the mapped adapter must be available.

The production frontend proxies `/ws` through Nginx on the same origin.
For the optional HTTPS proxy, provide `ssl/cert.pem` and `ssl/key.pem` and
run `docker compose -f docker-compose.prod.yml --profile with-nginx up -d`.
Use the same profile for management commands when enabled.

```bash
docker compose -f docker-compose.prod.yml logs --tail=50
docker compose -f docker-compose.prod.yml restart obd_backend
docker compose -f docker-compose.prod.yml down
```

If the stack fails, check the selected device, Docker and dialout group membership,
free space (`df -h`), memory (`docker stats`) and port conflicts (`ss -ltn`).
After adding groups, sign in again. If the dashboard loads without data, check
the serial connection and the backend logs before relying on measurements.

## Roll back

Record the working commit with `git rev-parse HEAD` before updating. To restore
a previous version that supports this deployment script, start from a clean
checkout and substitute the recorded commit below. Unset any image tag so
the build uses that revision.

```bash
cd ~/Documents/obd2dashboard
unset IMAGE_TAG
git switch --detach <working-commit>
bash ./deploy-pi.sh --local
```

Verify both endpoints and telemetry again. Run `git switch main` before the
next normal update. For prebuilt images, use the last tested tag with its
matching Compose configuration.

## ARM64 verification record for #31

On a fresh Pi with the USB adapter attached, run the installer from outside
the checkout. Repeat it from the clean main checkout. Reboot and check
recovery **before** running any deployment commands. Finally, use the rollback
steps above with a known working revision or tag different from the one under
test. If none is available, record rollback as untested.

Before switching revisions, copy the verifier outside the checkout so it is
available even when rolling back to an older release.

```bash
cd ~/Documents/obd2dashboard
cp verify-pi.sh "$HOME/verify-pi.sh"
```

At each stage run the following from the checkout under test. Change
`fresh` to `repeat`, `reboot` or `rollback` to save separate records.

```bash
cd ~/Documents/obd2dashboard
set -o pipefail
bash "$HOME/verify-pi.sh" 2>&1 | tee "$HOME/dashboard-fresh.log"
```

This read-only check reports the configured mode, OS, checkout revision, device mapping,
running image IDs, container start times and both HTTP probes. It exits
nonzero for a failed probe, unhealthy container or architecture mismatch.
The checkout revision alone cannot identify a prebuilt image. Compare the
image IDs across stages. The `--ci` option expects an amd64 CI host and images.

Confirm ARM64 on the host and both images. From a second LAN device, use the
browser's Network panel to check that `/ws` upgrades with HTTP 101 and receives
successive frames with advancing timestamps and actual adapter readings.
Record pass, fail or untested for each check and note any manual intervention.

| Stage | Revision and image IDs | Both healthy and HTTP probes pass | LAN page and USB telemetry | Notes |
| --- | --- | --- | --- | --- |
| Fresh install | | | | |
| Repeat deployment | | | | |
| Automatic recovery after reboot | | | | |
| Rollback | | | | |

## Migrating the existing test installation

Use the **Deploy to Raspberry Pi (Self-Hosted)** workflow on main. Choose
`inspect` to check the current deployment branch, test containers and kiosk
dependencies. An automatic push leaves a running `react_frontend_test`
alone until the one-time migration is requested.

Use `migrate-emulator` only for the existing three-container test setup.
It requires a clean tracked checkout, a main branch that can fast-forward
and all three named test containers. It records the branch, revision,
existing configuration and image IDs under
`~/.local/state/obd2dashboard/test-install`. The installer sets
`OBD_MODE=emulator` in the permanent checkout and downloads the backend and
frontend images GitHub built for that commit. Only the simulator is built on
the Pi. The three test containers stop once every image is ready. A failed
cutover restores the previous branch, settings and test containers. Running
`migrate-pi.sh` by hand without `PREBUILT_REGISTRY` builds everything on the Pi.

To undo a successful migration, select `restore-tests` before removing the
old containers or switching to vehicle mode. This restores the saved settings
and starts the old containers. Normal updates use `deploy` and never perform
a migration. Avoid editing the checkout during deployment.

For a planned rollback exercise, freeze deployments and capture the current
revision, health checks and image IDs first. Run `inspect` and confirm all
three stopped test containers are still present. Confirm the migration
backup is intact on the Pi. During the agreed outage, run `restore-tests`,
check LAN telemetry from the old stack and record recovery time. The restore
archives the backup beside the active directory with a timestamp and a unique
suffix. Keep that archive. To return, check
that all three test containers are running and run `migrate-emulator`
again from the same main revision. Verify the permanent checkout, emulator
mode, no USB mapping, simulated readings and the stopped test containers.
If migration fails, inspect the restored stack before retrying.

### Automated recovery checks

Run `bash tests/migrate-pi.sh` from the repository root. This uses temporary
Git repositories and a simulated Docker command to exercise build, pull,
startup and telemetry failures. It also checks explicit rollback, preserved
archives and migration back to the permanent emulator.

The CI emulator job uses a disposable Compose project called
`obd-recovery-ci`. After the initial deployment, `tests/emulator-recovery.py`
stops only its simulated adapter, checks that all readings clear and starts
the adapter again. The same dashboard WebSocket must receive fresh RPM and
speed in km/h. The test refuses to run without the dedicated project name.
Reserve this test for a disposable host with ports 3000 and 8000 free.
Keep the physical rollback and reboot checks on the ARM64 verification record.

## GitHub Actions

The [self-hosted workflow](../.github/workflows/deploy-local.yml) skips a
`main` push when every changed path is Markdown, under `docs/`, or a skill's
`agents/openai.yaml` metadata file. CI still runs. A mixed push triggers the
usual deployment. Manual operations remain available. After a skipped push,
compare the Pi checkout with the last deployed revision when checking health.

The self-hosted workflow targets a Linux ARM64 runner and records the
verification output after the installer updates main. A running deployment
finishes before the next starts. New pushes replace any older pending update
in the same concurrency group. If runs stay queued, check the runner status
under Settings → Actions → Runners.
The manual SSH workflow also deploys main. Its runner needs a network route
to the Pi, GitHub secret `PI_SSH_PRIVATE_KEY` and a verified SSH known_hosts
entry in `PI_KNOWN_HOSTS` matching the supplied hostname or IP. Verify the
host fingerprint on the Pi before saving the entry. A hosted runner cannot
normally reach a private LAN address or resolve a local mDNS name.

## Display startup

See [kiosk setup and recovery](kiosk.md) for fullscreen launch on desktop login.
