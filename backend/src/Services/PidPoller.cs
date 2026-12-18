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
        private readonly int _optionalIntervalMs;
        private long _lastOptional;
        private int _timeouts;

        public bool HasSupportedPids => _fast.Length + _optional.Count > 0;

        public PidPoller(Func<string, string> query, TimeProvider clock)
        {
            _query = query;
            _clock = clock;
            var enabled = DiscoverPids().ToArray();
            _fast = enabled.Where(pid => pid.Name is "RPM" or "Speed").ToArray();
            _optional = new Queue<ObdPid>(enabled.Except(_fast));
            // Reduce the cooldown as the queue grows so four readings can
            // tolerate serial overhead within the three-second cache lifetime.
            _optionalIntervalMs = 1000 / Math.Max(2, _optional.Count);
            _lastOptional = _clock.GetTimestamp();
        }

        private IEnumerable<ObdPid> DiscoverPids()
        {
            var configured = ObdPidConfiguration.GetEnabledPids()
                .Select(pid => (Pid: pid, Number: Convert.ToInt32(pid.Command[2..], 16))).ToArray();
            int highest = configured.Max(entry => (int?)entry.Number) ?? 0;
            for (int block = 0; block < highest; block += 32)
            {
                var mask = PidResponse.SupportedPids(Request($"01{block:X2}"), block);
                // Preserve the base PID fallback for adapters without discovery.
                // Extended readings require explicit support in their own block.
                if (mask == null && block != 0) yield break;
                foreach (var (pid, number) in configured)
                {
                    int offset = number - block;
                    if (offset is < 1 or > 32) continue;
                    if (!mask.HasValue || (mask.Value & (1u << (32 - offset))) != 0)
                        yield return pid;
                }
                // The lowest bit advertises the next support bitmap.
                if ((mask.GetValueOrDefault() & 1) == 0) yield break;
            }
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
                (_fast.Length == 0 || _clock.GetElapsedTime(_lastOptional).TotalMilliseconds >= _optionalIntervalMs))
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
