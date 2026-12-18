using System;
using System.Collections.Generic;
using System.Text.Json;
using ObdDashboard.Communication;
using ObdDashboard.Configuration;
using ObdDashboard.Services;
using Xunit;

namespace ObdDashboard.Tests;

public class PidTests
{
    [Theory]
    [InlineData("RPM", "010C\r41 0c 1a f8\r", "1726")]
    [InlineData("RPM", "410C09B0\r410C09B0\r\r", "620")]
    [InlineData("RPM", "410C0000", "0")]
    [InlineData("Speed", "410D00", "0")]
    [InlineData("CoolantTemp", "41 05 7B", "83")]
    [InlineData("CoolantTemp", "410500", "-40")]
    [InlineData("CoolantTemp", "410528", "0")]
    [InlineData("CoolantTemp", "4105AA", "130")]
    [InlineData("FuelLevel", "412F00", "0.0")]
    [InlineData("FuelLevel", "412F80", "50.2")]
    [InlineData("FuelLevel", "412FFF", "100.0")]
    [InlineData("ModuleVoltage", "41 42 30 39", "12.345")]
    [InlineData("ModuleVoltage", "41420000", "0.000")]
    [InlineData("Throttle", "411180", "50.2")]
    public void DecodesMatchingPayloads(string name, string reply, string expected)
    {
        var pid = ObdPidConfiguration.GetPidByName(name);
        Assert.Equal(expected, pid.Parser(PidResponse.Parse(reply, pid), "km/h"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("NO DATA")]
    [InlineData("?")]
    [InlineData("7F 01 12")]
    [InlineData("41 0C 1A")]
    [InlineData("410C1A\rF8")]
    [InlineData("410C1AG8")]
    [InlineData("410C1AF88")]
    [InlineData("410D1AF8")]
    [InlineData("490C1AF8")]
    [InlineData("AB410C1AF8")]
    public void RejectsInvalidRpm(string reply)
    {
        Assert.Null(PidResponse.Parse(reply, ObdPidConfiguration.GetPidByName("RPM")));
    }

    [Fact]
    public void ProbeCombinesEcusAndSkipsUnsupportedPids()
    {
        var sent = new List<string>();
        var poller = new PidPoller(command =>
        {
            sent.Add(command);
            return command switch
            {
                "0100" => "SEARCHING...\r41 00 00 08 00 00\r410008000000\r",
                "010D" => "410D64",
                "0105" => "41057B",
                _ => throw new InvalidOperationException(command)
            };
        }, new ManualClock());

        var frame = poller.Poll();
        Assert.Equal(new[] { "0100", "010D" }, sent);
        var mph = Fields(frame, "mph");
        Assert.Equal("62.1", mph["Speed"]);
        Assert.Equal("mph", mph["SpeedUnit"]);
        Assert.Equal("simulated", mph["Source"]);
        Assert.EndsWith("Z", mph["timestamp"]);
        Assert.False(mph.ContainsKey("RPM"));
        Assert.Equal("100", Fields(frame, "km/h")["Speed"]);
    }

    [Fact]
    public void EmptyBitmapIsDifferentFromUnknownSupport()
    {
        Assert.Null(PidResponse.SupportedPids("4100001800"));
        Assert.Null(PidResponse.SupportedPids("NO DATA"));
        var poller = new PidPoller(command =>
        {
            Assert.Equal("0100", command);
            return "410000000000";
        }, new ManualClock());
        Assert.False(poller.HasSupportedPids);
        Assert.Empty(poller.Poll().Values);
    }

    [Fact]
    public void UnknownBitmapStillRequiresValidIndividualReplies()
    {
        var poller = new PidPoller(command => command == "010D" ? "410D00" : "NO DATA", new ManualClock());
        var fields = Fields(poller.Poll());
        Assert.False(fields.ContainsKey("RPM"));
        Assert.Equal("0", fields["Speed"]);
    }

    [Fact]
    public void OptionalTimeoutDoesNotBlockFastPollsOrRetainOldValue()
    {
        var clock = new ManualClock();
        var sent = new List<string>();
        bool timeout = false;
        var poller = new PidPoller(command =>
        {
            sent.Add(command);
            return command switch
            {
                "0100" => "4100383B8012",
                "010C" => "410C09B0",
                "010D" => "410D04",
                "0111" when !timeout => "4111FF",
                "0111" => throw new TimeoutException(),
                "0105" => "41057B",
                _ => throw new InvalidOperationException(command)
            };
        }, clock);

        poller.Poll();
        Assert.Equal(new[] { "0100", "010C", "010D" }, sent);
        clock.Advance(500);
        Assert.Equal("100.0", Fields(poller.Poll())["Throttle"]);
        clock.Advance(500);
        Assert.Equal("83", Fields(poller.Poll())["CoolantTemp"]);

        sent.Clear();
        timeout = true;
        clock.Advance(500);
        var frame = Fields(poller.Poll());
        Assert.Equal("620", frame["RPM"]);
        Assert.Equal("4", frame["Speed"]);
        Assert.Equal("83", frame["CoolantTemp"]);
        Assert.False(frame.ContainsKey("Throttle"));
        poller.Poll();
        Assert.Equal(new[] { "0111", "010C", "010D", "010C", "010D" }, sent);

        clock.Advance(500);
        poller.Poll();
        clock.Advance(3000);
        Assert.False(Fields(poller.Poll()).ContainsKey("CoolantTemp"));
    }

    [Theory]
    [InlineData("NO DATA")]
    [InlineData("414000020001")]
    [InlineData("41200002")]
    [InlineData("412000000000")]
    public void MissingInvalidOrEmptyExtendedMaskStopsDiscovery(string reply)
    {
        var poller = new PidPoller(command => command switch
        {
            "0100" => "410000080001",
            "0120" => reply,
            "010D" => "410D00",
            _ => throw new InvalidOperationException(command)
        }, new ManualClock());
        Assert.Equal("0", Fields(poller.Poll())["Speed"]);
    }

    [Fact]
    public void ExtendedPidsRotateWithFastPollsAndClearOnFailure()
    {
        var clock = new ManualClock();
        bool failed = false;
        var poller = new PidPoller(command => command switch
        {
            "0100" => "4100383B8013",
            "0120" => "412000020000\r412000000001",
            "0140" => "414040000001",
            "010C" => "410C09B0",
            "010D" => "410D04",
            "0111" => "4111FF",
            "0105" => failed ? "NO DATA" : "4105AA",
            "012F" => failed ? "NO DATA" : "412F80",
            "0142" => failed ? "414230" : "41423039",
            _ => throw new InvalidOperationException(command)
        }, clock);

        var fields = Fields(poller.Poll());
        Assert.False(fields.ContainsKey("FuelLevel"));
        for (int i = 0; i < 8; i++)
        {
            clock.Advance(400);
            fields = Fields(poller.Poll());
            Assert.Equal("620", fields["RPM"]);
            Assert.Equal("4", fields["Speed"]);
            if (i >= 3)
            {
                Assert.Equal("130", fields["CoolantTemp"]);
                Assert.Equal("50.2", fields["FuelLevel"]);
                Assert.Equal("12.345", fields["ModuleVoltage"]);
            }
        }
        failed = true;
        foreach (string key in new[] { "Throttle", "CoolantTemp", "FuelLevel", "ModuleVoltage" })
        {
            clock.Advance(400);
            fields = Fields(poller.Poll());
            Assert.Equal("620", fields["RPM"]);
            if (key != "Throttle") Assert.False(fields.ContainsKey(key));
        }
    }

    [Fact]
    public void ConsecutiveMissingPromptsSignalReconnect()
    {
        var poller = new PidPoller(command => command == "0100" ? "410000180000" :
            throw new TimeoutException(), new ManualClock());
        Assert.Throws<TimeoutException>(() => poller.Poll());
    }

    private static Dictionary<string, string> Fields(TelemetryFrame frame, string unit = "km/h") =>
        JsonSerializer.Deserialize<Dictionary<string, string>>(frame.ToJson(unit, "simulated"));

    private sealed class ManualClock : TimeProvider
    {
        private long _time;
        public override long TimestampFrequency => 1000;
        public override long GetTimestamp() => _time;
        public void Advance(int milliseconds) => _time += milliseconds;
    }
}
