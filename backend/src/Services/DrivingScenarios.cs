using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace ObdDashboard.Services;

/// <summary>Looping display fixtures, independent of the serial adapter and vehicle calibration.</summary>
public static class DrivingScenarios
{
    // Interpolate speed and throttle. A gear or ignition change takes effect at the keyframe.
    private readonly record struct Step(int At, int Mph, string Gear, int Throttle,
        string Ignition = "RUN", int Idle = 750, int Coolant = 93);

    private static readonly Dictionary<string, Step[]> Routes = new()
    {
        ["cold"] = [
            new(0, 0, "P", 0, "START", 230, 18), new(1, 0, "P", 12, "RUN", 1550, 18),
            new(12, 0, "P", 6, "RUN", 1100, 36), new(60, 0, "P", 3, "RUN", 750, 90)],
        ["city"] = [
            new(0, 0, "1", 0), new(2, 0, "1", 35), new(5, 13, "2", 35),
            new(8, 23, "3", 25), new(12, 34, "4", 15), new(18, 34, "4", 0),
            new(21, 23, "3", 0), new(23, 14, "2", 0), new(25, 7, "1", 0), new(28, 0, "1", 0)],
        ["highway"] = [
            new(0, 65, "6", 17), new(8, 68, "6", 25), new(16, 70, "6", 12),
            new(24, 65, "6", 17)],
        ["acceleration"] = [
            new(0, 0, "1", 100), new(3, 36, "2", 100), new(6, 65, "3", 100),
            new(9, 85, "4", 65), new(11, 90, "5", 20), new(13, 90, "6", 0),
            new(18, 65, "6", 0), new(20, 53, "5", 0), new(23, 40, "4", 0), new(26, 26, "3", 0),
            new(29, 15, "2", 0), new(31, 7, "1", 0), new(33, 0, "1", 0)],
        ["passing"] = [
            new(0, 65, "6", 15), new(3, 65, "3", 85), new(7, 73, "4", 60),
            new(9, 78, "5", 15), new(11, 78, "6", 0), new(21, 65, "6", 15)],
        ["traffic"] = [
            new(0, 0, "1", 0, Coolant: 95), new(18, 0, "1", 14, Coolant: 104),
            new(22, 8, "1", 0, Coolant: 102), new(26, 0, "1", 0, Coolant: 98),
            new(30, 0, "1", 0, Coolant: 95)],
        ["parking"] = [
            new(0, 0, "P", 0), new(2, 0, "R", 8), new(4, 4, "R", 0),
            new(6, 0, "N", 0), new(8, 0, "1", 9), new(11, 5, "1", 0),
            new(13, 0, "P", 0), new(16, 0, "P", 0)],
        ["shutdown"] = [
            new(0, 0, "P", 0, "OFF", 0), new(19, 0, "P", 0, "ACC", 0),
            new(22, 0, "P", 0, "START", 230), new(23, 0, "P", 8, "RUN", 1250),
            new(25, 0, "P", 3), new(29, 0, "P", 3)]
    };

    // Insert highway and passing at the 65 mph point, then finish braking before parking.
    private static readonly (string Name, Step[] Steps)[] Sequence = [
        ("cold", Routes["cold"]), ("city", Routes["city"]), ("traffic", Routes["traffic"]),
        ("acceleration", Routes["acceleration"].Where(s => s.At <= 18).ToArray()),
        ("highway", Routes["highway"]), ("passing", Routes["passing"]),
        ("acceleration", Routes["acceleration"].Where(s => s.At >= 18).ToArray()),
        ("parking", Routes["parking"]), ("shutdown", Routes["shutdown"])
    ];

    // Ford 2016 F-150 technical specifications, page 1, six-speed SelectShift.
    private static readonly double[] ForwardRatios = [0, 4.17, 2.34, 1.52, 1.14, 0.86, 0.69];

    public static bool Supports(string name) => name != null && (name == "sequence" || Routes.ContainsKey(name));

    // Integrate the piecewise-linear gallons/hour profile from playback time. Replaying
    // a frame for another browser cannot burn extra fuel, even across route boundaries.
    private static (string Name, Step A, Step B, double At, double Rate, double Gallons) Sample(
        string name, double seconds)
    {
        (string Name, Step[] Steps)[] trip = name == "sequence" ? Sequence : [(name, Routes[name])];
        int period = trip.Sum(leg => leg.Steps[^1].At - leg.Steps[0].At);
        var loops = Math.Floor(seconds / period);
        var t = seconds % period;
        double consumed = 0, cycle = 0;
        (string Name, Step A, Step B, double At, double Rate) current = default;
        foreach (var (route, steps) in trip)
        {
            for (int i = 1; i < steps.Length; i++)
            {
                var a = steps[i - 1];
                var b = steps[i];
                var duration = b.At - a.At;
                // Fuel cut on closed-throttle deceleration until near idle.
                double Rate(double throttle) => a.Ignition switch
                {
                    "START" => 0.8,
                    "RUN" when a.Mph > b.Mph && b.Mph >= 14 && throttle == 0 => 0,
                    "RUN" => 0.4 + throttle * (0.09 + 0.002 * throttle),
                    _ => 0
                };
                var start = Rate(a.Throttle);
                var end = Rate(a.Ignition == b.Ignition ? b.Throttle : a.Throttle);
                var elapsed = Math.Clamp(t, 0, duration);
                var rate = start + (end - start) * elapsed / duration;
                if (t >= 0 && t < duration) current = (route, a, b, a.At + t, rate);
                consumed += (start + rate) * elapsed / 7200;
                cycle += (start + end) * duration / 7200;
                t -= duration;
            }
        }
        return (current.Name, current.A, current.B, current.At, current.Rate, loops * cycle + consumed);
    }

    public static Dictionary<string, string> Frame(string name, double seconds) =>
        Frame(name, seconds, SimulationSettings.Serial);

    public static Dictionary<string, string> Frame(string name, double seconds, SimulationSettings settings)
    {
        if (!Supports(name)) throw new ArgumentException("Unknown driving scenario.", nameof(name));
        if (!double.IsFinite(seconds) || seconds < 0) throw new ArgumentOutOfRangeException(nameof(seconds));

        var (scenario, a, b, t, rate, gallons) = Sample(name, seconds);
        double Blend(double start, double end) => start + (end - start) * (t - a.At) / (b.At - a.At);
        static string Format(double value) => value.ToString("0.##", CultureInfo.InvariantCulture);

        var speed = Blend(a.Mph, b.Mph);
        var coolant = Blend(a.Coolant, b.Coolant);
        var idle = a.Ignition == b.Ignition ? Blend(a.Idle, b.Idle) : a.Idle;
        var throttle = a.Ignition == "RUN" ? Blend(a.Throttle, b.Throttle) : 0;
        var braking = a.Mph > b.Mph && throttle == 0;

        // Wheel rpm = inches/minute divided by rolling circumference. Shift early if
        // a shorter axle or smaller tire would over-rev the scheduled forward gear.
        var shaft = speed * 1056 / (Math.PI * (double)settings.TireDiameter) * (double)settings.AxleRatio;
        var drive = int.TryParse(a.Gear, out var gear);
        while (drive && gear < 6 && shaft * ForwardRatios[gear] > 6500) gear++;
        var turbine = shaft * (a.Gear == "R" ? 3.40 : ForwardRatios[gear]);
        var locked = gear >= 3 && speed >= 30 && turbine >= 1100 && throttle <= 40;
        var coupled = drive || a.Gear == "R";
        var rpm = !coupled ? idle : locked ? turbine : Math.Max(idle + throttle * 12, turbine + throttle * 3);
        var slip = coupled ? rpm - turbine : 0;
        var warm = Math.Clamp((coolant - 18) / 75, 0, 1);
        var tempF = coolant * 1.8 + 32;
        // Illustrative 16 US gal tank starting at 65%, with 21.25 miles/gal for range.
        var fuel = Math.Max(0, 16 * 0.65 - gallons);
        var frame = new Dictionary<string, string>
        {
            ["Scenario"] = scenario, ["Ignition"] = a.Ignition, ["GearSelector"] = drive ? "D" : a.Gear,
            ["Gear"] = drive ? gear.ToString(CultureInfo.InvariantCulture) : a.Gear,
            ["Speed"] = Format(speed), ["RPM"] = Format(Math.Round(rpm)), ["Throttle"] = Format(throttle),
            ["ConverterLocked"] = locked ? "1" : "0", ["ConverterSlip"] = Format(Math.Round(slip)),
            ["Braking"] = braking ? "1" : "0", ["CoolantTemp"] = Format(coolant),
            ["ModuleVoltage"] = a.Ignition switch { "START" => "10.4", "RUN" => "14.2", _ => "12.5" },
            ["OilPressure"] = Format(rpm == 0 ? 0 : Math.Min(80, 14 + rpm * 0.015 + (1 - warm) * 22)),
            ["HeadTemp"] = Format(tempF + warm * 8 + throttle * 0.06),
            ["OilTemp"] = Format(64 + warm * warm * 141 + Math.Max(0, coolant - 93) + throttle * 0.05),
            ["TransTemp"] = Format(64 + warm * warm * 116 + Math.Max(0, coolant - 93) + slip * 0.003),
            ["EngineTemp"] = Format(tempF), ["FuelRate"] = Format(rate),
            ["FuelLevel"] = Format(fuel * 100 / 16), ["RangeToEmpty"] = Format(fuel * 21.25)
        };
        if (a.Ignition == "OFF") frame["SimulationOffSeconds"] = t.ToString(CultureInfo.InvariantCulture);
        return frame;
    }
}
