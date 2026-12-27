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
    public void FramesLoopAndStayWithinDisplayRange(string name, int period)
    {
        Assert.True(DrivingScenarios.Supports(name));
        Assert.Equal(DrivingScenarios.Frame(name, 0), DrivingScenarios.Frame(name, period));
        for (double t = 0; t < period; t += 0.25)
        {
            var frame = DrivingScenarios.Frame(name, t);
            double Read(string key) => double.Parse(frame[key], CultureInfo.InvariantCulture);
            Assert.InRange(Read("Speed"), 0, 160);
            Assert.InRange(Read("Throttle"), 0, 100);
            Assert.InRange(Read("RPM"), 0, 9000);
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
    public void RejectsUnsupportedScenarios()
    {
        Assert.False(DrivingScenarios.Supports(null));
        Assert.Throws<ArgumentException>(() => DrivingScenarios.Frame("missing", 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => DrivingScenarios.Frame("city", double.NaN));
    }
}
