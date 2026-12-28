using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;

namespace ObdDashboard.Services;

// Every subscriber shares a playback position, independent of the real-time expiry clock.
public sealed class Simulation(TimeProvider clock)
{
    private readonly object _gate = new();
    private SimulationSettings _settings = SimulationSettings.Serial;
    private long _started;
    private DateTime _startedUtc;
    private double _offset;
    private const int Duration = 15 * 60;

    public static bool Enabled(string source, string port, string enabled) =>
        source == "simulated" && port == "/virtual/usb1" && enabled == "1";

    public SimulationSettings Apply(SimulationSettings settings)
    {
        if (!settings.IsValid()) throw new ArgumentException("Invalid emulator settings.");
        lock (_gate)
        {
            var now = clock.GetTimestamp();
            var elapsed = clock.GetElapsedTime(_started, now).TotalSeconds;
            _offset = elapsed < Duration && settings.OnlyPlaybackChanged(_settings) ? Position(elapsed) : 0;
            // The dashboard rejects replayed timestamps. Anchor a controlled session
            // to UTC once and advance it with real elapsed time, even during pause.
            _startedUtc = _settings.Mode == "serial" || elapsed >= Duration
                ? clock.GetUtcNow().UtcDateTime : _startedUtc.AddSeconds(elapsed);
            _started = now;
            _settings = settings.Mode == "serial" ? SimulationSettings.Serial :
                settings with { Faults = settings.Faults.ToArray(), Missing = settings.Missing.ToArray(),
                    RemainingSeconds = Duration };
            return _settings;
        }
    }

    private double Position(double elapsed) => _offset + (_settings.Paused ? 0 : elapsed * (double)_settings.Rate);

    private SimulationSettings Current(out double seconds, out int remaining, out DateTime sampled)
    {
        lock (_gate)
        {
            var elapsed = clock.GetElapsedTime(_started).TotalSeconds;
            if (elapsed >= Duration) _settings = SimulationSettings.Serial;
            remaining = _settings.Mode == "serial" ? 0 : Duration - (int)elapsed;
            seconds = Position(elapsed);
            sampled = _settings.Mode == "serial" ? default : _startedUtc.AddSeconds(elapsed);
            return _settings;
        }
    }

    public SimulationSettings Status()
    {
        var state = Current(out _, out var remaining, out _);
        return state with { RemainingSeconds = remaining };
    }

    // false selects the normal adapter. true with no frame simulates a silent connection.
    public bool TryFrame(string unit, out string json)
    {
        json = null;
        var s = Current(out var seconds, out _, out var sampled);
        if (s.Mode == "serial") return false;
        if (s.Faults.Contains("signalLoss")) return true;

        var fields = s.Mode == "manual" ? Manual(s) : DrivingScenarios.Frame(s.Mode, seconds, s);
        fields["Source"] = "simulated";
        fields["SimulationMode"] = s.Mode;
        fields["timestamp"] = sampled.ToString("O");
        fields["SpeedUnit"] = unit;
        ApplyFaults(fields, s, seconds);
        // Evaluate in the panel's native units before per-client metric conversion.
        fields["SimulationAlerts"] = SimulationWarnings.Evaluate(fields, s);

        if (unit == "km/h")
            foreach (var key in new[] { "Speed", "Odometer", "RangeToEmpty" })
                if (fields.TryGetValue(key, out var value))
                    fields[key] = (double.Parse(value, CultureInfo.InvariantCulture) * 1.609344)
                        .ToString("F1", CultureInfo.InvariantCulture);
        json = JsonSerializer.Serialize(fields);
        return true;
    }

    private static Dictionary<string, string> Manual(SimulationSettings s) => new()
    {
        ["Speed"] = s.Speed.ToString(), ["RPM"] = s.Rpm.ToString(),
        ["Throttle"] = s.Throttle.ToString(), ["FuelLevel"] = s.Fuel.ToString(),
        ["CoolantTemp"] = s.Coolant.ToString(), ["ModuleVoltage"] = s.Voltage.ToString(CultureInfo.InvariantCulture),
        ["GearSelector"] = s.Selector, ["Gear"] = s.Selector is "D" or "S" ? s.Gear.ToString() : s.Selector,
        ["Ignition"] = s.Ignition, ["OilPressure"] = s.OilPressure.ToString(),
        ["OilTemp"] = s.OilTemp.ToString(), ["HeadTemp"] = s.HeadTemp.ToString(),
        ["TransTemp"] = s.TransTemp.ToString(), ["ConverterSlip"] = s.Slip.ToString(),
        ["ConverterLocked"] = s.Slip == 0 && s.Speed > 0 && s.Selector is "D" or "S" ? "1" : "0",
        ["FuelRate"] = s.FuelRate.ToString(CultureInfo.InvariantCulture),
        ["RangeToEmpty"] = Math.Round(s.Fuel * 3.4).ToString(CultureInfo.InvariantCulture)
    };

    private static void ApplyFaults(Dictionary<string, string> fields, SimulationSettings s, double seconds)
    {
        bool Fault(string name) => s.Faults.Contains(name);
        void Ramp(string name, double start, double end)
        {
            var value = start + (end - start) * Math.Min(seconds / 12, 1);
            fields[name] = value.ToString("0.#", CultureInfo.InvariantCulture);
        }

        var codes = s.Codes.Split(',', StringSplitOptions.RemoveEmptyEntries).ToList();
        if (Fault("misfire")) codes.Add("P0301");
        if (Fault("lowFuel"))
        {
            fields["FuelLevel"] = "5";
            fields["RangeToEmpty"] = "17";
        }
        if (Fault("overheat")) Ramp("CoolantTemp", 110, 120);
        if (Fault("hotTransmission")) Ramp("TransTemp", 215, 270);
        if (Fault("hotOil")) Ramp("OilTemp", 245, 295);
        if (Fault("hotHead")) Ramp("HeadTemp", 230, 275);
        if (Fault("lowOilPressure")) Ramp("OilPressure", 18, 0);
        if (Fault("overspeed")) fields["RPM"] = "7600";
        if (Fault("slipping"))
        {
            fields["ConverterLocked"] = "0";
            Ramp("ConverterSlip", 850, 1800);
        }
        if (Fault("ratioError") && fields.TryGetValue("Gear", out var gear) &&
            gear is "1" or "2" or "3" or "4" or "5" or "6")
        {
            // Sixth gear is P0729 in Ford's 6R80 diagnostic table.
            codes.Add(gear == "6" ? "P0729" : "P073" + gear);
            fields["RatioFault"] = "1";
        }
        if (Fault("charging"))
        {
            fields["ChargingFault"] = "1";
            Ramp("ModuleVoltage", 12.5, 10);
        }
        if (Fault("stall"))
        {
            fields["RPM"] = fields["OilPressure"] = fields["FuelRate"] = "0";
            fields["ConverterLocked"] = "0";
            if (!Fault("charging")) fields["ModuleVoltage"] = "12.5";
        }
        if (Fault("transSensor"))
        {
            fields.Remove("TransTemp");
            codes.Add("P0711");
        }
        if (codes.Count > 0)
        {
            fields["DiagnosticCode"] = codes[0];
            fields["DiagnosticCodes"] = string.Join(",", codes.Distinct());
        }
        if (Fault("missingSpeed")) fields.Remove("Speed");
        if (Fault("missingCoolant") || (Fault("intermittent") && seconds % 6 >= 3))
            fields.Remove("CoolantTemp");
        foreach (var field in s.Missing) fields.Remove(field);
        if (!fields.ContainsKey("ConverterSlip")) fields.Remove("ConverterLocked");
        if (!fields.ContainsKey("FuelLevel")) fields.Remove("RangeToEmpty");
    }
}
