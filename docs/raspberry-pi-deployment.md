# Raspberry Pi deployment

Use 64-bit Raspberry Pi OS, Git, curl, Docker Engine and Docker Compose V2
with support for `up --wait --wait-timeout`. See the [quick start](../QUICKSTART.md)
for installation. On a trusted LAN, the dashboard listens on port 3000 and the
backend on port 8000. These services have no authentication. Keep them off the public internet.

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
To update later, run the following from the Pi.

```bash
cd ~/Documents/obd2dashboard
bash ./deploy-pi.sh
```

Use `bash ./deploy-pi.sh --local` to build a specific checkout without fetching
main. Add `--force-recreate` to replace unchanged containers.

## Verify and manage production

Use the standalone production file for every command. Bare `docker compose up`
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

## GitHub Actions

The self-hosted workflow runs the installer on the Pi when main changes.
The manual SSH workflow also deploys main. Its runner needs a network route
to the Pi, GitHub secret `PI_SSH_PRIVATE_KEY` and a verified SSH known_hosts
entry in `PI_KNOWN_HOSTS` matching the supplied hostname or IP. Verify the
host fingerprint on the Pi before saving the entry. A hosted runner cannot
normally reach a private LAN address or resolve a local mDNS name.
