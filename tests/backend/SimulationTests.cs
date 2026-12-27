using System;
using System.Collections.Generic;
using System.Text.Json;
using ObdDashboard.Services;
using Xunit;

namespace ObdDashboard.Tests;

public class SimulationTests
{
    private sealed class Clock : TimeProvider
    {
        public int Seconds;
        public override long GetTimestamp() => Seconds * TimestampFrequency;
    }

    private static Dictionary<string, string> Read(Simulation sim, string unit = "mph")
    {
        Assert.True(sim.TryFrame(unit, out var frame));
        return JsonSerializer.Deserialize<Dictionary<string, string>>(frame);
    }

    [Fact]
    public void OnlyExplicitVirtualEmulatorCanEnableControls()
    {
        Assert.True(Simulation.Enabled("simulated", "/virtual/usb1", "1"));
        Assert.False(Simulation.Enabled("live", "/virtual/usb1", "1"));
        Assert.False(Simulation.Enabled("simulated", "/dev/ttyUSB0", "1"));
        Assert.False(Simulation.Enabled("simulated", "/virtual/usb1", null));
    }

    [Fact]
    public void UnitsArePerClientAndCommandsExpireWithoutSubscribers()
    {
        var clock = new Clock();
        var sim = new Simulation(clock);
        Assert.False(sim.TryFrame("mph", out _));
        sim.Apply(new("manual", Speed: 60, Selector: "D", Gear: 4, Faults: []));
        Assert.Equal("96.6", Read(sim, "km/h")["Speed"]);
        Assert.Equal("60", Read(sim)["Speed"]);
        Assert.Equal("4", Read(sim)["Gear"]);
        clock.Seconds = 899;
        Assert.Equal(1, sim.Status().RemainingSeconds);
        clock.Seconds++;
        Assert.False(sim.TryFrame("mph", out _));
        Assert.Equal("serial", sim.Status().Mode);
    }

    [Fact]
    public void InvalidSettingsCannotReplaceActiveScenario()
    {
        var sim = new Simulation(TimeProvider.System);
        var city = new SimulationSettings("city", Faults: []);
        sim.Apply(city);
        foreach (var invalid in new[] {city with { Speed = -1 }, city with { Voltage = 21 },
            city with { Mode = "live" }, city with { Faults = ["unknown"] }, city with { Faults = null }})
            Assert.Throws<ArgumentException>(() => sim.Apply(invalid));
        Assert.Equal("city", sim.Status().Mode);
    }

    [Fact]
    public void FaultsOverrideScenarioAndSignalLossKeepsSerialSuppressedUntilReset()
    {
        var clock = new Clock();
        var sim = new Simulation(clock);
        sim.Apply(new("city", Faults: ["lowFuel", "overheat", "charging", "misfire", "stall",
            "missingSpeed", "intermittent"]));
        var frame = Read(sim);
        Assert.Equal("5", frame["FuelLevel"]);
        Assert.Equal("110", frame["CoolantTemp"]);
        Assert.Equal("1", frame["ChargingFault"]);
        Assert.Equal("P0301", frame["DiagnosticCode"]);
        Assert.Equal("0", frame["RPM"]);
        Assert.False(frame.ContainsKey("Speed"));
        clock.Seconds = 3;
        Assert.False(Read(sim).ContainsKey("CoolantTemp"));
        clock.Seconds = 6;
        Assert.Equal("115", Read(sim)["CoolantTemp"]);
        sim.Apply(new("manual", Faults: ["signalLoss"]));
        Assert.True(sim.TryFrame("mph", out var silent));
        Assert.Null(silent);
        sim.Apply(SimulationSettings.Serial);
        Assert.False(sim.TryFrame("mph", out _));
    }
}
