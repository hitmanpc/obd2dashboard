using System;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace ObdDashboard.Services
{
    public sealed class WebSocketService(WebSocket socket, bool metric = false)
    {
        private volatile string _speedUnit = metric ? "km/h" : "mph";
        public string SpeedUnit => _speedUnit;

        public async Task<WebSocketCloseStatus> ReceiveCommands(CancellationToken cancellationToken)
        {
            var buffer = new byte[128];
            int length = 0;
            while (socket.State == WebSocketState.Open)
            {
                var result = await socket.ReceiveAsync(buffer.AsMemory(length), cancellationToken);
                if (result.MessageType == WebSocketMessageType.Close)
                    return socket.CloseStatus ?? WebSocketCloseStatus.NormalClosure;

                length += result.Count;
                if (length == buffer.Length)
                    return WebSocketCloseStatus.MessageTooBig;

                if (!result.EndOfMessage) continue;
                if (result.MessageType == WebSocketMessageType.Text &&
                    buffer.AsSpan(0, length).SequenceEqual("toggle_speed_unit"u8))
                {
                    _speedUnit = _speedUnit == "mph" ? "km/h" : "mph";
                }
                length = 0;
            }
            return WebSocketCloseStatus.NormalClosure;
        }

        public async Task Send(string message, CancellationToken cancellationToken)
        {
            var buffer = Encoding.UTF8.GetBytes(message);
            await socket.SendAsync(buffer, WebSocketMessageType.Text, true, cancellationToken);
        }
    }
}
