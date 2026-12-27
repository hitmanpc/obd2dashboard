using System;
using System.Collections.Generic;
using System.Globalization;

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
            new(0, 0, "1", 100), new(3, 36, "2", 100), new(5, 56, "3", 100),
            new(9, 85, "4", 65), new(11, 90, "5", 20), new(13, 90, "6", 0),
            new(20, 53, "5", 0), new(23, 40, "4", 0), new(26, 26, "3", 0),
            new(29, 15, "2", 0), new(31, 7, "1", 0), new(33, 0, "1", 0)],
        ["passing"] = [
            new(0, 55, "6", 15), new(3, 55, "3", 85), new(7, 73, "4", 60),
            new(9, 78, "5", 15), new(11, 78, "6", 0), new(21, 55, "6", 15)],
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

    public static bool Supports(string name) => name != null && Routes.ContainsKey(name);

    public static Dictionary<string, string> Frame(string name, double seconds)
    {
        if (!Supports(name)) throw new ArgumentException("Unknown driving scenario.", nameof(name));
        if (!double.IsFinite(seconds) || seconds < 0) throw new ArgumentOutOfRangeException(nameof(seconds));

        var route = Routes[name];
        var t = seconds % route[^1].At;
        var i = Array.FindIndex(route, step => step.At > t);
        var a = route[i - 1];
        var b = route[i];
        double Blend(double start, double end) => start + (end - start) * (t - a.At) / (b.At - a.At);
        static string Format(double value) => value.ToString("0.#", CultureInfo.InvariantCulture);

        var speed = Blend(a.Mph, b.Mph);
        var coolant = Blend(a.Coolant, b.Coolant);
        var idle = a.Ignition == b.Ignition ? Blend(a.Idle, b.Idle) : a.Idle;
        // Illustrative RPM per mph. Shifts change the ratio independently of the selector.
        var ratio = a.Gear switch
        {
            "1" => 165, "2" => 108, "3" => 70, "4" => 46, "5" => 35, "6" => 28,
            "R" => 160, _ => 0
        };
        var rpm = Math.Max(idle, speed * ratio);
        return new()
        {
            ["Ignition"] = a.Ignition, ["GearSelector"] = ratio > 0 && a.Gear != "R" ? "D" : a.Gear,
            ["Gear"] = a.Gear, ["Speed"] = Format(speed), ["RPM"] = Format(Math.Round(rpm)),
            ["Throttle"] = a.Ignition == "RUN" ? Format(Blend(a.Throttle, b.Throttle)) : "0",
            ["CoolantTemp"] = Format(coolant),
            ["ModuleVoltage"] = a.Ignition switch { "START" => "10.4", "RUN" => "14.2", _ => "12.5" },
            ["OilPressure"] = Format(rpm == 0 ? 0 : Math.Min(75, 12 + rpm * 0.018)),
            ["TransTemp"] = Format(coolant * 1.5 + 32), ["EngineTemp"] = Format(coolant * 1.8 + 32),
            ["FuelLevel"] = "65", ["RangeToEmpty"] = "221"
        };
    }
}
