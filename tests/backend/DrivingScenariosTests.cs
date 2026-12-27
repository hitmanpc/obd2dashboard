using System;
using System.Collections.Generic;
using System.Globalization;
using ObdDashboard.Services;
using Xunit;

namespace ObdDashboard.Tests;

public class DrivingScenariosTests
{
    [Theory]
    [InlineData("cold", 60)]
    [InlineData("city", 28)]
    [InlineData("highway", 24)]
    [InlineData("acceleration", 33)]
    [InlineData("passing", 21)]
    [InlineData("traffic", 30)]
    [InlineData("parking", 16)]
    [InlineData("shutdown", 29)]
    [InlineData("sequence", 241)]
    public void FramesLoopAndStayWithinDisplayRange(string name, int period)
    {
        Assert.True(DrivingScenarios.Supports(name));
        var start = DrivingScenarios.Frame(name, 0);
        var next = DrivingScenarios.Frame(name, period);
        foreach (var field in start.Keys)
            if (field is not ("FuelLevel" or "RangeToEmpty")) Assert.Equal(start[field], next[field]);
        for (double t = 0; t < period; t += 0.25)
        {
            var frame = DrivingScenarios.Frame(name, t);
            double Read(string key) => double.Parse(frame[key], CultureInfo.InvariantCulture);
            Assert.InRange(Read("Speed"), 0, 160);
            Assert.InRange(Read("Throttle"), 0, 100);
            Assert.InRange(Read("RPM"), 0, 7000);
            Assert.InRange(Read("FuelRate"), 0, 50);
            Assert.InRange(Read("ConverterSlip"), 0, 3000);
            if (frame["ConverterLocked"] == "1") Assert.Equal("0", frame["ConverterSlip"]);
            if (frame["GearSelector"] is "P" or "N") Assert.Equal("0", frame["Speed"]);
        }
    }

    [Fact]
    public void DriveSelectorStaysInDriveAcrossShifts()
    {
        var gears = new HashSet<string>();
        for (int t = 0; t < 33; t++)
        {
            var frame = DrivingScenarios.Frame("acceleration", t);
            Assert.Equal("D", frame["GearSelector"]);
            gears.Add(frame["Gear"]);
        }
        Assert.True(gears.SetEquals(["1", "2", "3", "4", "5", "6"]));
        Assert.Equal("6", DrivingScenarios.Frame("passing", 2.9)["Gear"]);
        Assert.Equal("3", DrivingScenarios.Frame("passing", 3)["Gear"]);
    }

    [Theory]
    [InlineData(18.9, "OFF", "0")]
    [InlineData(19, "ACC", "0")]
    [InlineData(22, "START", "230")]
    [InlineData(23, "RUN", "1250")]
    public void ShutdownAllowsCountdownAndRestart(double t, string position, string rpm)
    {
        var frame = DrivingScenarios.Frame("shutdown", t);
        Assert.Equal(position, frame["Ignition"]);
        Assert.Equal(rpm, frame["RPM"]);
    }

    [Fact]
    public void SequenceTransitionsAreContinuousAndKeepConsumingFuel()
    {
        string[] names = ["cold", "city", "traffic", "acceleration", "highway", "passing",
            "acceleration", "parking", "shutdown", "cold"];
        int[] starts = [0, 60, 88, 118, 136, 160, 181, 196, 212, 241];
        double previousFuel = 65;
        for (int i = 0; i < starts.Length; i++)
        {
            var frame = DrivingScenarios.Frame("sequence", starts[i]);
            Assert.Equal(names[i], frame["Scenario"]);
            if (i == 0) continue;
            var before = DrivingScenarios.Frame("sequence", starts[i] - 0.00001);
            Assert.Equal(before["Speed"], frame["Speed"]);
            double fuel = double.Parse(frame["FuelLevel"], CultureInfo.InvariantCulture);
            Assert.InRange(fuel, 0, previousFuel);
            previousFuel = fuel;
        }
        Assert.True(previousFuel < 65);
        Assert.Equal("7.5", DrivingScenarios.Frame("sequence", 219.5)["SimulationOffSeconds"]);
        Assert.DoesNotContain("SimulationOffSeconds", DrivingScenarios.Frame("sequence", 231).Keys);
    }

    [Theory]
    [InlineData(3.31, 27)]
    [InlineData(3.73, 29.5)]
    public void HighwayUsesSixthGearAxleAndRollingCircumference(double axle, double tire)
    {
        var setup = new SimulationSettings { AxleRatio = (decimal)axle, TireDiameter = (decimal)tire };
        var cruise = DrivingScenarios.Frame("highway", 0, setup);
        Assert.Equal("1", cruise["ConverterLocked"]);
        Assert.Equal(Math.Round(65 * 1056 * axle * 0.69 / (Math.PI * tire)),
            double.Parse(cruise["RPM"], CultureInfo.InvariantCulture));
    }

    [Fact]
    public void FullThrottleUnlocksConverterAndEngineBrakingCutsFuel()
    {
        var launch = DrivingScenarios.Frame("acceleration", 2);
        Assert.Equal("100", launch["Throttle"]);
        Assert.Equal("0", launch["ConverterLocked"]);
        Assert.Equal("300", launch["ConverterSlip"]);
        var braking = DrivingScenarios.Frame("acceleration", 19);
        Assert.Equal("1", braking["Braking"]);
        Assert.Equal("0", braking["FuelRate"]);
        var repeat = DrivingScenarios.Frame("acceleration", 330);
        Assert.True(double.Parse(repeat["RangeToEmpty"], CultureInfo.InvariantCulture) < 221);
        Assert.Equal(repeat, DrivingScenarios.Frame("acceleration", 330));
    }

    [Fact]
    public void AcceleratedWarmupRaisesTemperaturesAndLowersIdleAndOilPressure()
    {
        var start = DrivingScenarios.Frame("cold", 1);
        var warm = DrivingScenarios.Frame("cold", 59);
        double Change(string key) => double.Parse(warm[key], CultureInfo.InvariantCulture)
            - double.Parse(start[key], CultureInfo.InvariantCulture);
        foreach (string key in new[] { "CoolantTemp", "TransTemp", "OilTemp", "HeadTemp" })
            Assert.True(Change(key) > 0);
        Assert.True(Change("RPM") < 0);
        Assert.True(Change("OilPressure") < 0);
    }

    [Fact]
    public void RejectsUnsupportedScenarios()
    {
        Assert.False(DrivingScenarios.Supports(null));
        Assert.Throws<ArgumentException>(() => DrivingScenarios.Frame("missing", 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => DrivingScenarios.Frame("city", double.NaN));
    }
}
