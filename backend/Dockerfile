FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY ObdDashboard.csproj ./
RUN dotnet restore
COPY src/ ./src/
RUN dotnet publish -c Release --no-restore -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/publish .
ENTRYPOINT ["dotnet", "ObdDashboard.dll"]

FROM runtime AS development
RUN apt-get update && apt-get install -y --no-install-recommends socat \
    && rm -rf /var/lib/apt/lists/*
# Retry the bridge if the emulator is still starting or restarts.
ENTRYPOINT ["sh", "-c", "mkdir -p /virtual; (while true; do socat PTY,link=/virtual/usb1,raw,echo=0 TCP:obd_emulator:35000; sleep 1; done) & exec dotnet ObdDashboard.dll"]

FROM runtime AS production
