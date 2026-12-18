using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using ObdDashboard.Communication;
using ObdDashboard.Configuration;

namespace ObdDashboard.Services
{
    // Raw values are shared, but the requested speed unit belongs to each WebSocket.
    public sealed record TelemetryFrame(DateTime Timestamp, Dictionary<ObdPid, byte[]> Values)
    {
        public string ToJson(string speedUnit, string source)
        {
            var fields = new Dictionary<string, string>
            {
                ["timestamp"] = Timestamp.ToString("o"),
                ["SpeedUnit"] = speedUnit,
                ["Source"] = source
            };
            foreach (var (pid, bytes) in Values)
                fields[pid.Name] = pid.Parser(bytes, speedUnit);
            return JsonSerializer.Serialize(fields);
        }
    }

    public sealed class PidPoller
    {
        private readonly Func<string, string> _query;
        private readonly ObdPid[] _fast;
        private readonly Queue<ObdPid> _optional;
        private readonly Dictionary<ObdPid, (byte[] Data, long Time)> _cached = new();
        private readonly TimeProvider _clock;
        private long _lastOptional;
        private int _timeouts;

        public bool HasSupportedPids => _fast.Length + _optional.Count > 0;

        public PidPoller(Func<string, string> query, TimeProvider clock)
        {
            _query = query;
            _clock = clock;
            var mask = PidResponse.SupportedPids(Request("0100"));
            // A missing bitmap is unknown. Still require a valid reply for every reading.
            var enabled = ObdPidConfiguration.GetEnabledPids()
                .Where(pid => !mask.HasValue || IsSupported(pid, mask.Value)).ToArray();
            _fast = enabled.Where(pid => pid.Name is "RPM" or "Speed").ToArray();
            _optional = new Queue<ObdPid>(enabled.Except(_fast));
            _lastOptional = _clock.GetTimestamp();
        }

        private static bool IsSupported(ObdPid pid, uint mask)
        {
            int number = Convert.ToInt32(pid.Command[2..], 16);
            return number is >= 1 and <= 32 && (mask & (1u << (32 - number))) != 0;
        }

        private string Request(string command)
        {
            try
            {
                string response = _query(command);
                _timeouts = 0;
                return response;
            }
            catch (TimeoutException) when (++_timeouts < 2)
            {
                // One late reply need not reset the adapter. Repeated silence does.
                return string.Empty;
            }
        }

        public TelemetryFrame Poll()
        {
            // The first frame is fast-only. Rotate at most one optional request
            // before fresh fast data, with a cooldown even when that request times out.
            if (_optional.Count > 0 &&
                (_fast.Length == 0 || _clock.GetElapsedTime(_lastOptional).TotalMilliseconds >= 500))
            {
                var pid = _optional.Dequeue();
                _optional.Enqueue(pid);
                var bytes = PidResponse.Parse(Request(pid.Command), pid);
                _lastOptional = _clock.GetTimestamp();
                if (bytes == null)
                    _cached.Remove(pid);
                else
                    _cached[pid] = (bytes, _lastOptional);
            }

            var values = new Dictionary<ObdPid, byte[]>();
            foreach (var pid in _fast)
            {
                var bytes = PidResponse.Parse(Request(pid.Command), pid);
                if (bytes != null)
                    values[pid] = bytes;
            }
            foreach (var (pid, sample) in _cached)
                if (_clock.GetElapsedTime(sample.Time).TotalSeconds < 3)
                    values[pid] = sample.Data;

            return new TelemetryFrame(_clock.GetUtcNow().UtcDateTime, values);
        }
    }
}
