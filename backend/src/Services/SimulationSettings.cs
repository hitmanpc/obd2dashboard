using System.Linq;
using System.Text.RegularExpressions;

namespace ObdDashboard.Services;

public sealed record SimulationSettings(
    string Mode = "serial", int Speed = 0, int Rpm = 750, int Throttle = 0, int Fuel = 65,
    int Coolant = 90, decimal Voltage = 14.2m, string Selector = "P", int Gear = 1,
    string Ignition = "RUN", string[] Faults = null)
{
    public static readonly SimulationSettings Serial = new(Faults: []);

    public int OilPressure { get; init; } = 35;
    public int OilTemp { get; init; } = 205;
    public int HeadTemp { get; init; } = 200;
    public int TransTemp { get; init; } = 180;
    public int Slip { get; init; }
    public decimal AxleRatio { get; init; } = 3.31m;
    public decimal TireDiameter { get; init; } = 27;
    public decimal FuelRate { get; init; } = 2;
    public string Codes { get; init; } = "";
    public string[] Missing { get; init; } = [];
    public SimulationLimits Limits { get; init; } = new();
    public string Severity { get; init; } = "auto";
    public decimal Rate { get; init; } = 1;
    public bool Paused { get; init; }

    private static bool ValidCodes(string text)
    {
        if (text == "") return true;
        if (text == null || text.Length > 35) return false;
        var codes = text.Split(',');
        return codes.Distinct().Count() == codes.Length &&
            codes.All(code => code.Length == 5 && code != "P0000" && Regex.IsMatch(code, "^[PCBU][0-3][0-9A-F]{3}$"));
    }

    public bool IsValid() =>
        (Mode is "manual" or "serial" || DrivingScenarios.Supports(Mode)) &&
        Speed is >= 0 and <= 180 && Rpm is >= 0 and <= 8000 &&
        Throttle is >= 0 and <= 100 && Fuel is >= 0 and <= 100 &&
        Coolant is >= -40 and <= 150 && Voltage is >= 0 and <= 20 &&
        Selector is "P" or "R" or "N" or "D" or "S" && Gear is >= 1 and <= 6 &&
        Ignition is "OFF" or "ACC" or "RUN" or "START" &&
        OilPressure is >= 0 and <= 100 && OilTemp is >= -40 and <= 350 &&
        HeadTemp is >= -40 and <= 350 && TransTemp is >= -40 and <= 350 &&
        Slip is >= 0 and <= 3000 && AxleRatio is >= 2 and <= 5 && TireDiameter is >= 20 and <= 40 &&
        FuelRate is >= 0 and <= 50 && Rate is >= 0.25m and <= 4 && ValidCodes(Codes) &&
        Severity is "auto" or "advisory" or "warning" or "critical" && Limits?.IsValid() == true &&
        Missing is { Length: <= 15 } && Missing.All(m => m is "Speed" or "RPM" or "Throttle" or
            "FuelLevel" or "ModuleVoltage" or "CoolantTemp" or "OilPressure" or "OilTemp" or
            "HeadTemp" or "TransTemp" or "ConverterSlip" or "FuelRate" or "Gear" or
            "GearSelector" or "RangeToEmpty") &&
        Faults is { Length: <= 17 } && Faults.All(f => f is "lowFuel" or "overheat" or
            "misfire" or "charging" or "stall" or "missingSpeed" or "missingCoolant" or
            "intermittent" or "signalLoss" or "lowOilPressure" or "hotOil" or "hotHead" or
            "hotTransmission" or "slipping" or "ratioError" or "transSensor" or "overspeed");

    // Record equality compares arrays by reference. Compare their content separately.
    internal bool OnlyPlaybackChanged(SimulationSettings previous) =>
        (Paused != previous.Paused || Rate != previous.Rate) &&
        Faults.SequenceEqual(previous.Faults) && Missing.SequenceEqual(previous.Missing) &&
        this with { Rate = previous.Rate, Paused = previous.Paused, Missing = previous.Missing,
            Faults = previous.Faults, RemainingSeconds = previous.RemainingSeconds } == previous;

    public int RemainingSeconds { get; init; }
}
