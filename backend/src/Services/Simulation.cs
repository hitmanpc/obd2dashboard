using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;

namespace ObdDashboard.Services;

public sealed record SimulationSettings(
    string Mode = "serial", int Speed = 0, int Rpm = 750, int Throttle = 0, int Fuel = 65,
    int Coolant = 90, decimal Voltage = 14.2m, string Selector = "P", int Gear = 1,
    string Ignition = "RUN", string[] Faults = null)
{
    public static readonly SimulationSettings Serial = new(Faults: []);

    public bool IsValid() =>
        (Mode is "manual" or "serial" || DrivingScenarios.Supports(Mode)) &&
        Speed is >= 0 and <= 180 && Rpm is >= 0 and <= 8000 &&
        Throttle is >= 0 and <= 100 && Fuel is >= 0 and <= 100 &&
        Coolant is >= -40 and <= 150 && Voltage is >= 0 and <= 20 &&
        Selector is "P" or "R" or "N" or "D" or "S" && Gear is >= 1 and <= 6 &&
        Ignition is "OFF" or "ACC" or "RUN" or "START" &&
        Faults is { Length: <= 9 } && Faults.All(f => f is "lowFuel" or "overheat" or
            "misfire" or "charging" or "stall" or "missingSpeed" or "missingCoolant" or
            "intermittent" or "signalLoss");

    public int RemainingSeconds { get; init; }
}

// A single clock and command for every subscriber. No serial writes, GPIO or persistent state.
public sealed class Simulation(TimeProvider clock)
{
    private readonly object _gate = new();
    private SimulationSettings _settings = SimulationSettings.Serial;
    private long _started;
    private const int Duration = 15 * 60;

    public static bool Enabled(string source, string port, string enabled) =>
        source == "simulated" && port == "/virtual/usb1" && enabled == "1";

    public SimulationSettings Apply(SimulationSettings settings)
    {
        if (!settings.IsValid()) throw new ArgumentException("Invalid emulator settings.");
        lock (_gate)
        {
            _started = clock.GetTimestamp();
            _settings = settings.Mode == "serial" ? SimulationSettings.Serial :
                settings with { Faults = settings.Faults.ToArray(), RemainingSeconds = Duration };
            return _settings;
        }
    }

    private SimulationSettings Current(out double seconds)
    {
        lock (_gate)
        {
            seconds = clock.GetElapsedTime(_started).TotalSeconds;
            if (seconds >= Duration) _settings = SimulationSettings.Serial;
            return _settings;
        }
    }

    public SimulationSettings Status()
    {
        var state = Current(out var elapsed);
        return state.Mode == "serial" ? state : state with { RemainingSeconds = Duration - (int)elapsed };
    }

    // false selects the normal adapter. true with no frame simulates a silent connection.
    public bool TryFrame(string unit, out string json)
    {
        json = null;
        var s = Current(out var seconds);
        if (s.Mode == "serial") return false;
        if (s.Faults.Contains("signalLoss")) return true;

        var fields = s.Mode == "manual" ? new Dictionary<string, string>
        {
            ["Speed"] = s.Speed.ToString(), ["RPM"] = s.Rpm.ToString(),
            ["Throttle"] = s.Throttle.ToString(), ["FuelLevel"] = s.Fuel.ToString(),
            ["CoolantTemp"] = s.Coolant.ToString(), ["ModuleVoltage"] = s.Voltage.ToString(CultureInfo.InvariantCulture),
            ["GearSelector"] = s.Selector, ["Gear"] = s.Selector is "D" or "S" ? s.Gear.ToString() : s.Selector,
            ["Ignition"] = s.Ignition
        } : DrivingScenarios.Frame(s.Mode, seconds);

        fields["Source"] = "simulated";
        fields["SimulationMode"] = s.Mode;
        fields["timestamp"] = clock.GetUtcNow().UtcDateTime.ToString("O");
        fields["SpeedUnit"] = unit;
        if (s.Faults.Contains("lowFuel"))
        {
            fields["FuelLevel"] = "5";
            fields["RangeToEmpty"] = "17";
        }
        if (s.Faults.Contains("overheat")) fields["CoolantTemp"] = "115";
        if (s.Faults.Contains("misfire")) fields["DiagnosticCode"] = "P0301";
        if (s.Faults.Contains("charging"))
        {
            fields["ChargingFault"] = "1";
            fields["ModuleVoltage"] = "11.4";
        }
        if (s.Faults.Contains("stall"))
        {
            fields["RPM"] = "0";
            fields["OilPressure"] = "0";
            if (!s.Faults.Contains("charging")) fields["ModuleVoltage"] = "12.5";
        }
        if (s.Faults.Contains("missingSpeed")) fields.Remove("Speed");
        if (s.Faults.Contains("missingCoolant") || (s.Faults.Contains("intermittent") && seconds % 6 >= 3))
            fields.Remove("CoolantTemp");

        if (unit == "km/h")
            foreach (var key in new[] { "Speed", "Odometer", "RangeToEmpty" })
                if (fields.TryGetValue(key, out var value))
                    fields[key] = (double.Parse(value, CultureInfo.InvariantCulture) * 1.609344)
                        .ToString("F1", CultureInfo.InvariantCulture);
        json = JsonSerializer.Serialize(fields);
        return true;
    }
}
