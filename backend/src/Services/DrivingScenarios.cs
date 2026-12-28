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
            new(0, 0, "P", 0, "START", 230, 18), new(1, 0, "P", 12, "RUN", 1150, 18),
            new(2, 0, "P", 10, "RUN", 1580, 19), new(6, 0, "P", 7, "RUN", 1260, 25),
            new(12, 0, "P", 6, "RUN", 1100, 36), new(32, 0, "P", 4, "RUN", 875, 75),
            new(48, 0, "P", 3, "RUN", 770, 92), new(60, 0, "P", 0, "RUN", 750, 93)],
        ["city"] = [
            new(0, 0, "1", 0), new(2, 0, "1", 35), new(5, 13, "2", 35),
            new(8, 23, "3", 25), new(12, 34, "4", 15), new(18, 34, "4", 0),
            new(21, 23, "3", 0), new(23, 14, "2", 0), new(25, 7, "1", 0), new(28, 0, "1", 0)],
        ["highway"] = [
            new(0, 65, "6", 17), new(8, 68, "6", 25), new(16, 70, "6", 12),
            new(24, 65, "6", 17)],
        ["acceleration"] = [
            new(0, 0, "1", 0), new(1, 8, "1", 100), new(3, 35, "2", 100), new(6, 63, "3", 100),
            new(9, 85, "4", 65), new(11, 90, "5", 20), new(13, 90, "6", 0),
            new(18, 65, "6", 0), new(20, 53, "5", 0), new(23, 40, "4", 0), new(26, 26, "3", 0),
            new(29, 15, "2", 0), new(31, 7, "1", 0), new(33, 0, "1", 0)],
        ["passing"] = [
            new(0, 65, "6", 17), new(2, 65, "6", 17), new(3, 65, "3", 85), new(7, 73, "4", 60),
            new(9, 78, "5", 15), new(11, 78, "6", 0), new(21, 65, "6", 17)],
        ["traffic"] = [
            new(0, 0, "1", 0), new(15, 0, "1", 0, Coolant: 104), new(18, 0, "1", 14, Coolant: 104),
            new(22, 8, "1", 0, Coolant: 102), new(26, 0, "1", 0, Coolant: 98),
            new(30, 0, "1", 0)],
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

    // One sample per playback second, with independent thermal lag. Precompute
    // the trip so browser count, seeking and playback speed never affect temperatures.
    private readonly record struct Heat(double Head, double Oil, double Transmission);
    private static readonly Dictionary<string, Heat[]> Temperatures =
        Routes.Keys.Append("sequence").ToDictionary(name => name, BuildTemperatures);

    private static Heat[] BuildTemperatures(string name)
    {
        (string Name, Step[] Steps)[] trip = name == "sequence" ? Sequence : [(name, Routes[name])];
        int period = trip.Sum(leg => leg.Steps[^1].At - leg.Steps[0].At);
        var samples = new Heat[period + 1];
        var cold = name is "sequence" or "cold";
        var heat = cold ? new Heat(64.4, 64.4, 64.4) : new Heat(207, 205, 180);
        // Repeating warm routes begin at thermal equilibrium across the loop boundary.
        for (int cycle = 0; cycle < (cold ? 1 : 20); cycle++)
        {
            int at = 0;
            samples[at] = heat;
            foreach (var (_, steps) in trip)
            for (int i = 1; i < steps.Length; i++)
            {
                var a = steps[i - 1];
                var b = steps[i];
                for (int second = a.At; second < b.At; second++)
                {
                    var pct = (second + 0.5 - a.At) / (b.At - a.At);
                    var coolantF = (a.Coolant + pct * (b.Coolant - a.Coolant)) * 1.8 + 32;
                    var load = (a.Throttle + pct * (b.Throttle - a.Throttle)) / 100;
                    if (a.Ignition == "RUN")
                    {
                        // Head follows combustion load first. Oil lags, especially
                        // transmission fluid while parked with the converter unloaded.
                        var trans = a.Gear == "P" ? 135 : 173 + load * 50 + (a.Mph < 10 ? 10 : 0);
                        heat = new(
                            heat.Head + (coolantF + 9 + load * 17 - heat.Head) * 0.48,
                            heat.Oil + (coolantF + 6 + load * 31 - heat.Oil) * 0.075,
                            heat.Transmission + (Math.Min(trans, coolantF + 15) - heat.Transmission) * 0.046);
                    }
                    else if (a.Ignition != "START")
                        heat = new(heat.Head + (coolantF + 15 - heat.Head) * 0.07,
                            heat.Oil - 0.18, heat.Transmission - 0.12);
                    samples[++at] = heat;
                }
            }
        }
        return samples;
    }

    private static double Smooth(double x)
    {
        x = Math.Clamp(x, 0, 1);
        return x * x * (3 - 2 * x);
    }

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

    // Reserve 300 RPM of slip below the overspeed warning on short gearing.
    private const double UpshiftRpm = 6150;
    private static int GearAt(Step step, double speed, double shaftPerMph)
    {
        if (!int.TryParse(step.Gear, out var gear)) return 0;
        while (gear < 6 && speed * shaftPerMph * ForwardRatios[gear] > UpshiftRpm) gear++;
        return gear;
    }

    private static (int From, double At, double Speed) LastShift(
        string route, Step a, Step b, int gear, double shaftPerMph)
    {
        var previous = Routes[route].LastOrDefault(step => step.At < a.At);
        int from = GearAt(previous, a.Mph, shaftPerMph);
        if (GearAt(a, a.Mph, shaftPerMph) == gear)
        {
            if (from != gear) return (from, a.At, a.Mph);
            // An early shift may still be in progress across a scheduled change.
            if (GearAt(previous, previous.Mph, shaftPerMph) == gear) return (0, 0, 0);
            (a, b) = (previous, a);
        }

        // Solve for the exact speed crossing in the linear segment, so seeking
        // or changing playback speed doesn't alter the shift or its duration.
        from = b.Mph > a.Mph ? gear - 1 : gear + 1;
        var mph = UpshiftRpm / (shaftPerMph * ForwardRatios[Math.Min(from, gear)]);
        return (from, a.At + (mph - a.Mph) * (b.At - a.At) / (b.Mph - a.Mph), mph);
    }

    public static Dictionary<string, string> Frame(string name, double seconds) =>
        Frame(name, seconds, SimulationSettings.Serial);

    public static Dictionary<string, string> Frame(string name, double seconds, SimulationSettings settings)
    {
        if (!Supports(name)) throw new ArgumentException("Unknown driving scenario.", nameof(name));
        if (!double.IsFinite(seconds) || seconds < 0) throw new ArgumentOutOfRangeException(nameof(seconds));

        var (scenario, a, b, t, rate, gallons) = Sample(name, seconds);
        var series = Temperatures[name];
        var phase = seconds % (series.Length - 1);
        var index = (int)phase;
        var start = series[index];
        var end = series[index + 1];
        double Thermal(double from, double to) => from + (to - from) * (phase - index);
        double Blend(double start, double end) => start + (end - start) * (t - a.At) / (b.At - a.At);
        static string Format(double value) => value.ToString("0.##", CultureInfo.InvariantCulture);

        var speed = Blend(a.Mph, b.Mph);
        var coolant = Blend(a.Coolant, b.Coolant);
        var idle = a.Ignition == b.Ignition ? Blend(a.Idle, b.Idle) : a.Idle;
        var throttle = a.Ignition == "RUN" ? Blend(a.Throttle, b.Throttle) : 0;
        var braking = a.Mph > b.Mph && throttle == 0;

        // Wheel rpm = inches/minute divided by rolling circumference. Shift early if
        // a shorter axle or smaller tire would over-rev the scheduled forward gear.
        var shaftPerMph = 1056 / (Math.PI * (double)settings.TireDiameter) * (double)settings.AxleRatio;
        var gear = GearAt(a, speed, shaftPerMph);
        var drive = gear > 0;
        var turbine = speed * shaftPerMph * (a.Gear == "R" ? 3.40 : ForwardRatios[gear]);
        var coupled = drive || a.Gear == "R";
        var shift = drive ? LastShift(scenario, a, b, gear, shaftPerMph) : default;
        var sinceShift = shift.From > 0 ? t - shift.At : double.PositiveInfinity;
        if (sinceShift < 0.55)
        {
            var oldTurbine = shift.Speed * shaftPerMph * ForwardRatios[shift.From];
            turbine = oldTurbine + (turbine - oldTurbine) * Smooth(sinceShift / 0.55);
        }
        var clutch = gear < 3 ? 0 : Smooth((speed - 25) / 7) * Smooth((turbine - 950) / 300)
            * Smooth((50 - throttle) / 15) * Smooth((sinceShift - 0.55) / 0.65);
        var locked = clutch == 1;
        var launch = idle + throttle * 12 * (1 - Smooth(speed / 10));
        var slip = coupled ? (1 - clutch) * Math.Max(throttle * 3, launch - turbine) : 0;
        var rpm = coupled ? turbine + slip : idle;
        var pressure = rpm == 0 ? 0 : Math.Min(80, 14 + rpm * 0.015 + Math.Max(0, 93 - coolant) * 0.3);
        var voltage = a.Ignition switch { "START" => 10.4, "RUN" => 14.2, _ => 12.5 };
        if (scenario == "cold")
        {
            if (a.Ignition == "START")
            {
                rpm = 175 + 65 * Smooth(t / 0.6);
                voltage = 10.8 - 0.9 * Math.Sin(Math.PI * t);
                pressure = 30 * Smooth(t);
            }
            else
            {
                voltage = 12.6 + 1.6 * Smooth((t - 1) / 2);
                pressure = 30 + (pressure - 30) * Smooth((t - 1) / 0.6);
            }
        }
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
            ["ModuleVoltage"] = Format(voltage), ["OilPressure"] = Format(pressure),
            ["HeadTemp"] = Format(Thermal(start.Head, end.Head)),
            ["OilTemp"] = Format(Thermal(start.Oil, end.Oil)),
            ["TransTemp"] = Format(Thermal(start.Transmission, end.Transmission)),
            ["EngineTemp"] = Format(tempF), ["FuelRate"] = Format(rate),
            ["FuelLevel"] = Format(fuel * 100 / 16), ["RangeToEmpty"] = Format(fuel * 21.25)
        };
        if (a.Ignition == "OFF") frame["SimulationOffSeconds"] = t.ToString(CultureInfo.InvariantCulture);
        return frame;
    }
}
