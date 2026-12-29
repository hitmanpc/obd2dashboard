# 🚗 OBD2 Dashboard
# ---------------------------------------------------------------------------#
#
#   [![CI](https://github.com/hitmanpc/obd2dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/hitmanpc/obd2dashboard/actions/workflows/ci.yml)
#
# ---------------------------------------------------------------------------

## 📋 Overview

**OBD2 Dashboard** is a real-time vehicle monitoring application that provides live insights into your vehicle's performance using OBD2 data. Built with .NET 8.0 backend and React frontend, it features a Mustang-themed dashboard with WebSocket-based real-time updates.

## ✨ Features

- 📊 Real-time vehicle diagnostics via WebSocket
- 🎨 Mustang-themed interactive dashboard with custom gauges
- 🏎️ RPM, speed and coolant gauges with explicit missing readings
- Switch between MPH and KM/H with the dashboard button. Each WebSocket connection starts in mph.
- 🔌 Direct ELM327 OBD2 adapter support
- 🐳 Docker containerized deployment
- 📱 Raspberry Pi deployment support
- 🔧 OBD2 emulator with [interactive controls, driving scenarios and simulated faults](docs/emulator-scenarios.md)

## 🛠️ Prerequisites

- ![.NET](https://img.shields.io/badge/.NET-8.0-purple) for backend
- ![Node.js](https://img.shields.io/badge/Node.js-22.13+-green) for frontend
- ![React](https://img.shields.io/badge/React-18+-lightblue) with TypeScript
- ![Python](https://img.shields.io/badge/Python-3.10+-blue) for emulator and telemetry checks
- [![OBD2 Emulator](https://img.shields.io/badge/ELM327-emulator-blue)](https://github.com/Ircama/ELM327-emulator) (optional, for testing)
- [socat](http://www.dest-unreach.org/socat/) (for virtual serial port emulation)
- Docker & Docker Compose (for containerized deployment)
- ELM327-compatible OBD2 adapter (for real vehicle connection)

## 🏗️ Architecture

- **Backend**: .NET 8.0 C# with WebSocket communication for real-time data streaming
- **Frontend**: React 18 with TypeScript and custom dashboard components
- **Communication**: AT command manager for OBD2 protocol handling
- **Deployment**: Docker Compose for containerized services
- **Target Platforms**: Linux (x64, ARM), Raspberry Pi, Windows (development)

## 📦 Setup and Installation

### Quick Start with Docker Compose

1. **Clone the repository**
```bash
git clone https://github.com/hitmanpc/obd2dashboard.git
cd obd2dashboard
```

2. **Start all services** (backend, frontend, and emulator)
```bash
docker compose up --build -d
```

3. **Access the dashboard**
- Frontend: http://localhost:3000
- Backend WebSocket: ws://localhost:8000/ws

### Stop Services

```bash
docker compose down
```

### Production Deployment

Connect the USB adapter and use the standalone production stack with Nginx:
```bash
bash ./deploy-pi.sh --local
```

### Raspberry Pi Deployment

See the [Quick Start Guide](QUICKSTART.md) for streamlined Raspberry Pi deployment, or [detailed Raspberry Pi deployment docs](docs/raspberry-pi-deployment.md) for step-by-step instructions.

```bash
# Run outside the checkout on Raspberry Pi
cd "$HOME"
curl -fsSL https://raw.githubusercontent.com/hitmanpc/obd2dashboard/main/deploy-pi.sh -o deploy-pi.sh
chmod +x deploy-pi.sh
./deploy-pi.sh
```

## 🚀 Development Setup

### Running Backend Locally (without Docker)

1. **Navigate to backend directory**
```bash
cd backend
```

2. **Build the project**
```bash
dotnet build
```

3. **Run the application**
```bash
dotnet run
```

Or use the VS Code tasks:
- Press `Ctrl+Shift+B` to build
- Use "watch" task for auto-reload during development

### Running Frontend Locally (without Docker)

1. **Navigate to frontend directory**
```bash
cd frontend
```

2. **Install dependencies**
```bash
npm install
```

3. **Start development server**
```bash
npm start
```

The frontend will be available at http://localhost:3000

## 🧪 Running with OBD2 Emulator (No Vehicle Required)

### Start OBD2 Emulator

Before starting the application, start the OBD2 emulator to simulate vehicle data:

```bash
cd emulator
python -m elm -n 35000 --daemon
```

You should see: `ELM327-emulator daemon service STARTED on /dev/pts/<x>`

**Check emulator status:**
```bash
ps aux | grep elm
```

**Stop emulator:**
```bash
kill <pid>
```

### Using Virtual Serial Port (tcp2UsbScript.sh)

To create a virtual serial port mapped to the emulator:

```bash
cd emulator
./tcp2UsbScript.sh
```

This script will:
- Start the ELM327 emulator as a daemon on TCP port 35000
- Create a virtual serial port at `/virtual/usb1` using socat
- Monitor and auto-restart the emulator if it crashes
- Clean up processes on exit

## 🔌 Connecting to Real OBD2 Adapter

1. **Connect your ELM327 OBD2 adapter** via USB to your computer/Raspberry Pi
2. **Find the device**: `ls /dev/ttyUSB*` or `ls /dev/ttyACM*`
3. **Set the OBD_PORT environment variable**:
   ```bash
   export OBD_PORT=/dev/ttyUSB0
   ```
4. **For production Docker**, set the host device with `export OBD_DEVICE=/dev/ttyUSB0` and run `bash ./deploy-pi.sh --local`.

## ✅ Verify Installation

### Check Backend
Open your browser and navigate to:
```
http://localhost:8000/health
```

Expect `{"status":"ok"}` when the HTTP server is ready. Check WebSocket telemetry separately.

### Check Frontend
Open your browser and navigate to:
```
http://localhost:3000
```

The design preview shows simulated readings. The dashboard displays a dash for each unavailable instrument. See [gauge sources and units](docs/telemetry.md).

![Mustang Dashboard](/docs/design/dashboard-preview.png)

## 🔧 Configuration

### Backend Configuration

**Main files:**
- [`backend/src/Program.cs`](backend/src/Program.cs) - Application entry point and WebSocket setup
- [`backend/src/Services/ObdService.cs`](backend/src/Services/ObdService.cs) - OBD2 communication service
- [`backend/src/Commands/AtCommands.cs`](backend/src/Commands/AtCommands.cs) - AT command definitions
- [`backend/appsettings.json`](backend/appsettings.json) - Application configuration

**Environment Variables:**
- `OBD_PORT` selects the serial port. The default is `/virtual/usb1`.
- `OBD_SOURCE` overrides the source label. Set it to `simulated` when using an emulator on a custom port. The default is `simulated` on `/virtual/usb1` and `live` elsewhere.

### Frontend Configuration

**Main files:**
- [`frontend/src/components/MustangDashboard.tsx`](frontend/src/components/MustangDashboard.tsx) - Main dashboard UI
- [`frontend/src/hooks/useWebSocket.ts`](frontend/src/hooks/useWebSocket.ts) - WebSocket connection hook
- [`frontend/src/types/index.ts`](frontend/src/types/index.ts) - TypeScript type definitions

**Customize the dashboard:**
- Modify gauge components in [`frontend/src/components/`](frontend/src/components/)
- Update styling in `*.css` files
- Configure OBD PIDs in backend configuration

### OBD2 PID Configuration

Configure which OBD2 parameters to query in:
- [`backend/src/Configuration/ObdPidConfiguration.cs`](backend/src/Configuration/ObdPidConfiguration.cs)

## 🛠️ Troubleshooting

### OBD2 Connection Issues

- ❗ **Cannot connect to OBD2 adapter**
  - Verify device is connected: `ls /dev/ttyUSB*` or `ls /dev/ttyACM*`
  - Check permissions: `ls -l /dev/ttyUSB0`
  - Add user to dialout group: `sudo usermod -aG dialout $USER && sudo reboot`
  - Verify OBD_PORT environment variable is correct

- ❗ **Emulator not working**
  - Ensure Python ELM327 emulator is installed: `pip install ELM327-emulator`
  - Check if emulator is running: `ps aux | grep elm`
  - Verify virtual serial port exists: `ls /virtual/usb1`
  - Ensure socat is installed: `sudo apt-get install socat`

### Backend Issues

- ❗ **Backend won't start**
  - Verify .NET 8.0 SDK is installed: `dotnet --version`
  - Check for port conflicts on port 8000
  - Review logs: `docker compose logs obd_backend`
  - Ensure serial port device is accessible

- ❗ **WebSocket connection failed**
  - Check backend is running and accessible
  - Verify firewall allows WebSocket connections
  - Ensure CORS is properly configured for your domain

### Frontend Issues

- ❗ **Dashboard not loading**
  - Verify Node.js is installed: `node --version`
  - Clear npm cache: `npm cache clean --force`
  - Delete node_modules and reinstall: `rm -rf node_modules && npm install`
  - Check for port conflicts on port 3000

- ❗ **No data displayed**
  - Verify WebSocket connection in browser console
  - Check backend logs for OBD2 communication errors
  - Ensure OBD2 adapter/emulator is responding

### Docker Issues

- ❗ **Permission denied**
  - Add user to docker group: `sudo usermod -aG docker $USER`
  - Reboot system: `sudo reboot`

- ❗ **Cannot access devices in container**
  - Verify OBD_DEVICE in docker-compose.prod.yml
  - Use `--privileged` flag if necessary (not recommended for production)

### Raspberry Pi Specific

- ❗ **Insufficient memory**
  - Increase swap size
  - Use production build instead of development: `bash ./deploy-pi.sh --local`

- ❗ **Slow performance**
  - Ensure using ARM-optimized images
  - Consider pre-building on faster machine and deploying image

For more help, check the [Raspberry Pi deployment guide](docs/raspberry-pi-deployment.md) or create an issue on GitHub.

## 📁 Project Structure

```
obd2dashboard/
├── backend/              # .NET 8.0 C# backend
│   ├── src/
│   │   ├── Program.cs              # Application entry point
│   │   ├── Commands/               # AT command definitions
│   │   ├── Communication/          # OBD2 communication layer
│   │   ├── Configuration/          # OBD PID configurations
│   │   └── Services/               # ObdService, WebSocketService
│   ├── appsettings.json           # App configuration
│   └── ObdDashboard.csproj        # .NET project file
├── frontend/             # React TypeScript frontend
│   ├── src/
│   │   ├── components/            # Dashboard UI components
│   │   │   └── MustangDashboard.tsx
│   │   ├── hooks/                 # React hooks (WebSocket)
│   │   └── types/                 # TypeScript definitions
│   └── package.json
├── emulator/             # OBD2 emulator for testing
│   ├── tcp2UsbScript.sh          # Virtual serial port setup
│   └── Dockerfile
├── docs/                 # Documentation
│   └── raspberry-pi-deployment.md
├── docker-compose.yml    # Development setup
├── docker-compose.prod.yml        # Production setup
├── deploy-pi.sh          # Raspberry Pi deployment script
└── README.md
```

## 🤝 Contributing

We welcome contributions! Here's how to get started:

1. 🍴 **Fork the repository**
2. 🌿 **Create a feature branch**
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. 💾 **Commit your changes**
   ```bash
   git commit -m "Add your feature description"
   ```
4. 📤 **Push to the branch**
   ```bash
   git push origin feature/your-feature-name
   ```
5. 🔀 **Create a Pull Request**

### Development Guidelines

- Follow C# coding conventions for backend (.NET guidelines)
- Use TypeScript and follow React best practices for frontend
- Write meaningful commit messages
- Test your changes with both emulator and real OBD2 adapter (if possible)
- Update documentation as needed

## 📄 License

This project is licensed under the [MIT License](./LICENSE). You are free to use, modify, and distribute this software, provided you give appropriate credit.

## 🔗 Resources

- [ELM327 Command Reference](https://www.elmelectronics.com/wp-content/uploads/2017/01/ELM327DS.pdf)
- [OBD2 PIDs Wikipedia](https://en.wikipedia.org/wiki/OBD-II_PIDs)
- [ELM327 Emulator](https://github.com/Ircama/ELM327-emulator)
- [.NET 8.0 Documentation](https://learn.microsoft.com/en-us/dotnet/)
- [React Documentation](https://react.dev/)

## 📞 Contact

**Email**: don@donbowman.info  
**Issues**: https://github.com/hitmanpc/obd2dashboard/issues

---

**Built with ❤️ for car enthusiasts and developers**