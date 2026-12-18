using System;
using System.IO;
using System.IO.Ports;
using System.Threading.Tasks;
using ObdDashboard.Communication;

namespace ObdDashboard.Services
{
    public sealed class ObdService : IAsyncDisposable
    {
        private readonly AtCommandManager _commands = new();
        private readonly object _initializationLock = new();
        private readonly string _portName = Environment.GetEnvironmentVariable("OBD_PORT") ?? "/virtual/usb1";
        public string Source { get; }
        private SerialPort _serial;
        private PidPoller _poller;
        private Task<TelemetryFrame> _pending;

        public ObdService()
        {
            Source = Environment.GetEnvironmentVariable("OBD_SOURCE") switch
            {
                "simulated" => "simulated",
                "live" => "live",
                _ => _portName == "/virtual/usb1" ? "simulated" : "live"
            };
        }

        public Task<TelemetryFrame> QueryLiveData()
        {
            // Share one in-flight poll among clients. Only that worker owns the
            // port, initialization and recovery. No polling without subscribers.
            lock (_initializationLock)
            {
                if (_pending == null || _pending.IsCompleted)
                    _pending = Task.Run(PollAsync);
                return _pending;
            }
        }

        private async Task<TelemetryFrame> PollAsync()
        {
            try
            {
                if (_serial == null)
                {
                    _serial = new SerialPort(_portName, 38400) { ReadTimeout = 500, WriteTimeout = 500 };
                    _serial.Open();
                    if (!_commands.TestConnection(_serial) || !_commands.InitializeElm327(_serial))
                        throw new IOException("Failed to initialize ELM327");
                }

                _poller ??= new PidPoller(command => _commands.QueryPid(_serial, command), TimeProvider.System);
                var frame = _poller.Poll();
                if (frame.Values.Count > 0)
                    return frame;

                // Reprobe an empty support mask without spinning on a sleeping ECU.
                if (!_poller.HasSupportedPids)
                    _poller = null;
                await Task.Delay(500);
                return frame;
            }
            catch (Exception ex) when (ex is IOException or TimeoutException or InvalidOperationException
                or UnauthorizedAccessException or ArgumentException)
            {
                Console.WriteLine($"OBD connection failed on {_portName}: {ex.Message}");
                ClosePort();
                await Task.Delay(1000);
                return new TelemetryFrame(DateTime.UtcNow, new());
            }
        }

        private void ClosePort()
        {
            _poller = null;
            try { _serial?.Dispose(); }
            catch (IOException ex) { Console.WriteLine($"Error closing serial port: {ex.Message}"); }
            _serial = null;
        }

        public async ValueTask DisposeAsync()
        {
            if (_pending != null)
                await _pending;
            ClosePort();
        }
    }
}
