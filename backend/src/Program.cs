using System.Net.WebSockets;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using System;
using System.IO.Ports;
using ObdDashboard.Services;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

// Shared OBD service and serial port
var obdService = new ObdService();
SerialPort serialPort = null;
bool isInitialized = false;
object initializationLock = new object();

async Task InitializeObdConnection()
{
    if (isInitialized) return;
    
    // Use a semaphore to ensure thread safety
    await Task.Run(() =>
    {
        lock (initializationLock)
        {
            if (isInitialized) return;
            
            Console.WriteLine("Initializing OBD connection...");
            var portName = Environment.GetEnvironmentVariable("OBD_PORT") ?? "/virtual/usb1";
            
            if (!obdService.TryConnect(portName, out var serial))
            {
                throw new Exception("Failed to connect to ELM327");
            }
            
            if (!obdService.InitElm(serial))
            {
                serial.Close();
                throw new Exception("Failed to initialize ELM327");
            }
            
            serialPort = serial;
            isInitialized = true;
            Console.WriteLine("OBD connection initialized successfully");
        }
    });
}

// Report HTTP readiness even when no vehicle is connected.
app.MapGet("/health", () => new { status = "ok" });
app.UseWebSockets();

app.Map("/ws", async context =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = 400;
        return;
    }

    try
    {
        await InitializeObdConnection();
        
        using var webSocket = await context.WebSockets.AcceptWebSocketAsync();
        Console.WriteLine("WebSocket connection established");

        using var session = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        var client = new WebSocketService(webSocket);
        var commands = client.ReceiveCommands(session.Token);
        WebSocketCloseStatus closeStatus;
        try
        {
            while (!commands.IsCompleted && serialPort?.IsOpen == true)
            {
                var data = obdService.QueryLiveData(serialPort, client.SpeedUnit);
                if (commands.IsCompleted) break;

                await client.Send(data, session.Token);
                await Task.WhenAny(commands, Task.Delay(500, session.Token));
            }
        }
        finally
        {
            session.Cancel();
            closeStatus = await commands;
        }

        if (webSocket.State is WebSocketState.Open or WebSocketState.CloseReceived)
        {
            await webSocket.CloseOutputAsync(closeStatus, null, context.RequestAborted);
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"WebSocket error: {ex.Message}");
    }
    finally
    {
        Console.WriteLine("WebSocket connection closed");
    }
});

// Cleanup on application shutdown
app.Lifetime.ApplicationStopping.Register(() =>
{
    if (serialPort?.IsOpen == true)
    {
        serialPort.Close();
        Console.WriteLine("Serial port closed on application shutdown");
    }
});

app.Run(builder.Configuration["urls"] ?? "http://0.0.0.0:8000");