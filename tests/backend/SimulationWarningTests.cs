using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using ObdDashboard.Services;
using Xunit;

namespace ObdDashboard.Tests;

public class SimulationWarningTests
{
    private sealed class Clock : TimeProvider
    {
        public int Seconds;
        public override long GetTimestamp() => Seconds * TimestampFrequency;
    }
    private readonly Clock _clock = new();
    private readonly Simulation _simulation;
    private static readonly SimulationSettings Manual = new("manual", Faults: []);

    public SimulationWarningTests() => _simulation = new(_clock);

    private Dictionary<string, string> Frame(string unit = "mph")
    {
        Assert.True(_simulation.TryFrame(unit, out var frame));
        return JsonSerializer.Deserialize<Dictionary<string, string>>(frame);
    }

    private static string[] Alerts(Dictionary<string, string> frame) =>
        JsonSerializer.Deserialize<Dictionary<string, string>[]>(frame["SimulationAlerts"])
            .Select(a => $"{a["severity"]}: {a["message"]}").ToArray();

    [Theory]
    [InlineData("CoolantTemp", 109, 110, 115, "High coolant temperature")]
    [InlineData("HeadTemp", 239, 240, 260, "High cylinder head temperature")]
    [InlineData("OilTemp", 254, 255, 280, "High oil temperature")]
    [InlineData("TransTemp", 224, 225, 250, "High transmission temperature")]
    [InlineData("OilPressure", 16, 15, 7, "Low oil pressure")]
    [InlineData("ModuleVoltage", 121, 120, 110, "Low module voltage")]
    [InlineData("RPM", 6499, 6500, 7200, "Engine overspeed")]
    [InlineData("ConverterSlip", 799, 800, 1500, "High converter slip")]
    [InlineData("FuelLevel", 11, 10, 3, "Low fuel")]
    [InlineData("RangeToEmpty", 11, 10, 3, "Low remaining range")]
    public void EachLimitEscalatesAndRecoversWithoutLatching(
        string field, int normal, int warning, int critical, string message)
    {
        SimulationSettings Sample(int value) => field switch
        {
            "CoolantTemp" => Manual with { Coolant = value },
            "HeadTemp" => Manual with { HeadTemp = value },
            "OilTemp" => Manual with { OilTemp = value },
            "TransTemp" => Manual with { TransTemp = value },
            "OilPressure" => Manual with { OilPressure = value },
            "ModuleVoltage" => Manual with { Voltage = value / 10m },
            "RPM" => Manual with { Rpm = value },
            "ConverterSlip" => Manual with { Slip = value },
            // Manual fuel levels 11, 10 and 3 yield 37, 34 and 10 miles.
            // Isolate the two alerts so either one firing incorrectly fails the test.
            "FuelLevel" => Manual with { Fuel = value, Missing = ["RangeToEmpty"] },
            "RangeToEmpty" => Manual with { Fuel = value,
                Limits = new() { Fuel = new(2, 1), Range = new(34, 10) } },
            _ => throw new ArgumentOutOfRangeException(nameof(field))
        };

        string[] Check(SimulationSettings settings)
        {
            _simulation.Apply(settings);
            return Alerts(Frame());
        }

        Assert.Empty(Check(Sample(normal)));
        Assert.Equal($"warning: {message}", Assert.Single(Check(Sample(warning))));
        Assert.Equal($"critical: {message}", Assert.Single(Check(Sample(critical))));
        Assert.Empty(Check(Sample(critical) with { Missing = [field] }));
        Assert.Equal($"warning: {message}", Assert.Single(Check(Sample(warning))));
        Assert.Empty(Check(Sample(normal)));
    }

    [Fact]
    public void ConcurrentFaultsEscalateAndClearIndependently()
    {
        _simulation.Apply(Manual with { Faults = ["overheat", "lowOilPressure", "misfire"] });
        Assert.Equal(new[] { "warning: High coolant temperature", "warning: Engine misfire",
            "advisory: DTC P0301" }, Alerts(Frame()));

        _clock.Seconds = 6;
        Assert.Equal(new[] { "critical: High coolant temperature", "warning: Low oil pressure",
            "warning: Engine misfire", "advisory: DTC P0301" }, Alerts(Frame()));

        _clock.Seconds = 12;
        Assert.Equal(new[] { "critical: Low oil pressure", "critical: High coolant temperature",
            "warning: Engine misfire", "advisory: DTC P0301" }, Alerts(Frame()));

        _simulation.Apply(Manual with { Faults = ["misfire"] });
        Assert.Equal(new[] { "warning: Engine misfire", "advisory: DTC P0301" }, Alerts(Frame()));
        _simulation.Apply(Manual);
        Assert.Empty(Alerts(Frame()));
    }

    [Fact]
    public void ConfiguredBoundariesAreInclusiveAndOrdered()
    {
        var limits = new SimulationLimits { OilPressure = new(25, 10), Coolant = new(100, 103) };
        var state = Manual with { Limits = limits, OilPressure = 25, Coolant = 103, Codes = "P0732,P0301" };
        _simulation.Apply(state);
        Assert.Equal(new[] { "critical: High coolant temperature", "warning: Low oil pressure",
            "advisory: DTC P0732", "advisory: DTC P0301" }, Alerts(Frame()));
        _simulation.Apply(state with { OilPressure = 26, Coolant = 99, Codes = "" });
        Assert.Empty(Alerts(Frame()));
        _simulation.Apply(state with { Severity = "advisory" });
        Assert.All(Alerts(Frame()), message => Assert.StartsWith("advisory:", message));
    }

    [Fact]
    public void MissingRpmSuppressesOnlyRunningDependentLimitsInSimulation()
    {
        var state = Manual with { OilPressure = 0, Voltage = 10, Slip = 1800, TransTemp = 230 };
        _simulation.Apply(state with { Missing = ["RPM"] });
        var frame = Frame();
        Assert.False(frame.ContainsKey("RPM"));
        Assert.Equal("0", frame["OilPressure"]);
        Assert.Equal("warning: High transmission temperature", Assert.Single(Alerts(frame)));

        _simulation.Apply(state);
        var restored = Alerts(Frame());
        Assert.Contains("critical: Low oil pressure", restored);
        Assert.Contains("critical: Low module voltage", restored);
        Assert.Contains("critical: High converter slip", restored);
    }

    [Fact]
    public void SensorLossAndFaultsCannotCreateTemperatureOrPressureAlarms()
    {
        _simulation.Apply(Manual with { Faults = ["hotTransmission", "transSensor", "lowOilPressure", "stall"],
            Missing = ["ConverterSlip", "FuelLevel", "HeadTemp", "OilTemp"] });
        _clock.Seconds = 15;
        var frame = Frame();
        foreach (var key in new[] { "ConverterSlip", "ConverterLocked", "FuelLevel", "RangeToEmpty",
            "TransTemp", "HeadTemp", "OilTemp" }) Assert.False(frame.ContainsKey(key));
        Assert.Equal(new[] { "warning: Engine stalled", "warning: Transmission temperature sensor fault",
            "advisory: DTC P0711" }, Alerts(frame));
        _simulation.Apply(Manual with { OilPressure = 0, Voltage = 10, Ignition = "START" });
        Assert.Empty(Alerts(Frame()));
    }

    [Fact]
    public void FaultRampsReachCriticalThenClearOnReset()
    {
        _simulation.Apply(Manual with { Faults = ["hotOil", "hotHead", "hotTransmission", "slipping",
            "lowOilPressure", "charging", "overspeed"] });
        Assert.Equal("12.5", Frame()["ModuleVoltage"]);
        _clock.Seconds = 12;
        var frame = Frame();
        Assert.Equal("10", frame["ModuleVoltage"]);
        Assert.Equal(7, Alerts(frame).Count(a => a.StartsWith("critical:")));
        _simulation.Apply(Manual);
        Assert.Empty(Alerts(Frame()));
    }

    [Fact]
    public void RangeLimitDoesNotDependOnDisplayUnit()
    {
        _simulation.Apply(Manual with { Fuel = 20, Limits = new() { Range = new(68, 10) } });
        Assert.Equal("68", Frame()["RangeToEmpty"]);
        Assert.Equal("109.4", Frame("km/h")["RangeToEmpty"]);
        Assert.Equal("warning: Low remaining range", Assert.Single(Alerts(Frame("km/h"))));
    }

    [Fact]
    public void PlaybackChangesPreservePositionAndExpireInRealTime()
    {
        var route = new SimulationSettings("shutdown", Faults: []) { Rate = 2 };
        _simulation.Apply(route);
        _clock.Seconds = 6;
        Assert.Equal("12", Frame()["SimulationOffSeconds"]);
        _simulation.Apply(route with { Faults = [], Missing = [], Paused = true });
        _clock.Seconds = 50;
        Assert.Equal("12", Frame()["SimulationOffSeconds"]);
        Assert.Equal(856, _simulation.Status().RemainingSeconds);
        _simulation.Apply(route with { Rate = 1 });
        _clock.Seconds = 57;
        Assert.Equal("ACC", Frame()["Ignition"]);
        _simulation.Apply(route with { Rate = 1, Paused = true });
        _clock.Seconds += 900;
        Assert.False(_simulation.TryFrame("mph", out _));
    }

    [Theory]
    [InlineData(2, "P0732")]
    [InlineData(6, "P0729")]
    public void RatioFaultUsesEngagedGearAndPreservesSelector(int gear, string code)
    {
        _simulation.Apply(Manual with { Gear = gear, Selector = "D", Faults = ["ratioError"] });
        var frame = Frame();
        Assert.Equal("D", frame["GearSelector"]);
        Assert.Equal(code, frame["DiagnosticCode"]);
        Assert.Equal(new[] { "warning: Incorrect transmission gear ratio", $"advisory: DTC {code}" }, Alerts(frame));
        _simulation.Apply(Manual with { Selector = "P", Faults = ["ratioError"] });
        Assert.Empty(Alerts(Frame()));
    }

    [Fact]
    public void RejectInvalidSettingsBeforePublishing()
    {
        foreach (var invalid in new[] { Manual with { Codes = "P0000" }, Manual with { Codes = "P0732,P0732" },
            Manual with { Codes = "bad" }, Manual with { Limits = new() { OilPressure = new(1, 10) } },
            Manual with { Limits = new() { TransTemp = null } }, Manual with { Rate = 0 },
            Manual with { Missing = ["Source"] }, Manual with { AxleRatio = 0 }, Manual with { TireDiameter = 0 } })
            Assert.Throws<ArgumentException>(() => _simulation.Apply(invalid));
    }

    [Fact]
    public void DefaultScenarioDoesNotReportLaunchSlipOrCrankingFaults()
    {
        _simulation.Apply(new("sequence", Faults: []));
        for (_clock.Seconds = 0; _clock.Seconds < 241; _clock.Seconds++)
            Assert.DoesNotContain(Alerts(Frame()), a => a.Contains("slip") || a.Contains("pressure") || a.Contains("voltage"));
    }
}
