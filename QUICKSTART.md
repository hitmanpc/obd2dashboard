# 🚗 OBD2 Dashboard - Quick Start (Raspberry Pi)

For a [standalone emulator on port 3001](docs/raspberry-pi-deployment.md#test-the-emulator-alongside-an-existing-installation), use the dedicated Compose file. It needs no USB adapter and can run alongside another dashboard.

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

Connect the adapter first. The default is `/dev/ttyUSB0`. To change it, run
`export OBD_DEVICE=/dev/ttyACM0` with your actual device before installing.

```bash
# Download outside the Git checkout
cd "$HOME"
curl -fsSL https://raw.githubusercontent.com/hitmanpc/obd2dashboard/main/deploy-pi.sh -o deploy-pi.sh
chmod +x deploy-pi.sh
./deploy-pi.sh
```

### 3. Access Your Dashboard
- Open browser and go to: `http://[your-pi-ip]:3000`
- Find your Pi IP with: `hostname -I`

## 🛠️ Management Commands

```bash
cd ~/Documents/obd2dashboard

# View logs
docker compose -f docker-compose.prod.yml logs -f

# Stop application
docker compose -f docker-compose.prod.yml down

# Start application
docker compose -f docker-compose.prod.yml up -d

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
