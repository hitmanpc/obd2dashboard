using System.Net.WebSockets;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using System;
using ObdDashboard.Services;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

await using var obdService = new ObdService();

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
        using var webSocket = await context.WebSockets.AcceptWebSocketAsync();
        Console.WriteLine("WebSocket connection established");

        using var session = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        var client = new WebSocketService(webSocket, context.Request.Query["unit"] == "km/h");
        var commands = client.ReceiveCommands(session.Token);
        WebSocketCloseStatus closeStatus;
        try
        {
            while (!commands.IsCompleted)
            {
                var poll = obdService.QueryLiveData();
                if (await Task.WhenAny(commands, poll) == commands) break;

                var data = (await poll).ToJson(client.SpeedUnit, obdService.Source);
                await client.Send(data, session.Token);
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

await app.RunAsync(builder.Configuration["urls"] ?? "http://0.0.0.0:8000");
