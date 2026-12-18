# 🚗 OBD2 Dashboard - Quick Start (Raspberry Pi)

Deploy your OBD2 Dashboard on Raspberry Pi in just a few commands!

## ⚡ Quick Install

### 1. Install Docker (one-time setup)
```bash
# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker,dialout $USER

# Install Docker Compose Plugin
sudo apt update
sudo apt install -y docker-compose-plugin git curl

# Reboot to apply changes
sudo reboot
```

### 2. Deploy the Application

Use a single checkout for both modes. For a fresh installation without
a USB adapter, run the installer with the emulator selected. With no mode
configured, existing installations continue to use vehicle mode.

```bash
# Download outside the Git checkout
cd "$HOME"
curl -fsSL https://raw.githubusercontent.com/hitmanpc/obd2dashboard/main/deploy-pi.sh -o deploy-pi.sh
chmod +x deploy-pi.sh
OBD_MODE=emulator ./deploy-pi.sh
cd ~/Documents/obd2dashboard
# For a fresh checkout only. Preserve any existing .env settings.
test -e .env || printf 'OBD_MODE=emulator\nOBD_DEVICE=/dev/ttyUSB0\n' > .env
```

For a real adapter, set `OBD_MODE=vehicle` and the correct `OBD_DEVICE`
in that same `.env` file and run `bash deploy-pi.sh --local`.
See [mode selection and verification](docs/raspberry-pi-deployment.md#dashboard-mode).

### 3. Access Your Dashboard
- Open browser and go to: `http://[your-pi-ip]:3000`
- Find your Pi IP with: `hostname -I`

## 🛠️ Management Commands

```bash
cd ~/Documents/obd2dashboard

# Use docker-compose.emulator.yml in emulator mode.
# View logs
docker compose -f docker-compose.prod.yml logs -f

# Stop application
docker compose -f docker-compose.prod.yml down

# Start application using the saved mode
bash deploy-pi.sh --local

# Update to latest version
./deploy-pi.sh
```

## 📱 Mobile Access

1. Find your Pi's IP: `hostname -I`
2. On your phone/tablet, browse to: `http://192.168.1.XXX:3000`
3. Add to home screen for app-like experience

## 🚨 Troubleshooting

### Can't access OBD2 device?
```bash
# Add user to dialout group
sudo usermod -aG dialout $USER
sudo reboot
```

### Docker permission denied?
```bash
sudo usermod -aG docker $USER
sudo reboot
```

### Can't connect to dashboard?
```bash
# Check if services are running
docker ps

# Check Pi's IP address
hostname -I

# Check firewall (if enabled)
sudo ufw status
```

---

**Full documentation**: [docs/raspberry-pi-deployment.md](docs/raspberry-pi-deployment.md)

**Need help?** Create an issue: https://github.com/hitmanpc/obd2dashboard/issues
