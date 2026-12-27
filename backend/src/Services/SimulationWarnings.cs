using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;

namespace ObdDashboard.Services;

// Inputs are a complete simulated snapshot after fault injection and missing-sensor filtering.
internal static class SimulationWarnings
{
    private enum Level { Advisory, Warning, Critical }

    public static string Evaluate(Dictionary<string, string> fields, SimulationSettings settings)
    {
        var limits = settings.Limits;
        var alerts = new List<(Level Level, string Message)>();
        decimal? Value(string key) =>
            decimal.TryParse(fields.GetValueOrDefault(key), NumberStyles.Float, CultureInfo.InvariantCulture, out var n)
                ? n : null;

        void Check(string key, Threshold threshold, string message, bool low = false)
        {
            if (Value(key) is not decimal value) return;
            if (low ? value <= threshold.Critical : value >= threshold.Critical)
                alerts.Add((Level.Critical, message));
            else if (low ? value <= threshold.Warning : value >= threshold.Warning)
                alerts.Add((Level.Warning, message));
        }

        // This simulator requires positive RPM to infer a running engine. Live oil pressure
        // needs independent validation even when the RPM signal is unavailable.
        bool running = fields["Ignition"] == "RUN" && Value("RPM") > 0;
        if (running)
        {
            Check("OilPressure", limits.OilPressure, "Low oil pressure", low: true);
            Check("ModuleVoltage", limits.Voltage, "Low module voltage", low: true);
            Check("RPM", limits.Rpm, "Engine overspeed");
            // An unlocked converter naturally slips at launch and in slow traffic.
            if (settings.Mode == "manual" || settings.Faults.Contains("slipping") || Value("Speed") >= 10)
                Check("ConverterSlip", limits.Slip, "High converter slip");
        }
        if (fields["Ignition"] == "RUN" && Value("RPM") == 0 && settings.Faults.Contains("stall"))
            alerts.Add((Level.Warning, "Engine stalled"));
        Check("CoolantTemp", limits.Coolant, "High coolant temperature");
        Check("HeadTemp", limits.HeadTemp, "High cylinder head temperature");
        Check("OilTemp", limits.OilTemp, "High oil temperature");
        Check("TransTemp", limits.TransTemp, "High transmission temperature");
        Check("FuelLevel", limits.Fuel, "Low fuel", low: true);
        Check("RangeToEmpty", limits.Range, "Low remaining range", low: true);
        if (fields.ContainsKey("RatioFault")) alerts.Add((Level.Warning, "Incorrect transmission gear ratio"));
        if (fields.ContainsKey("ChargingFault")) alerts.Add((Level.Warning, "Charging fault"));
        if (settings.Faults.Contains("transSensor")) alerts.Add((Level.Warning, "Transmission temperature sensor fault"));
        if (settings.Faults.Contains("misfire")) alerts.Add((Level.Warning, "Engine misfire"));
        if (fields.TryGetValue("DiagnosticCodes", out var codes))
            foreach (var code in codes.Split(',')) alerts.Add((Level.Advisory, $"DTC {code}"));

        return JsonSerializer.Serialize(alerts.OrderByDescending(a => a.Level).Select(a => new
        {
            severity = settings.Severity == "auto" ? a.Level.ToString().ToLowerInvariant() : settings.Severity,
            message = a.Message
        }));
    }
}
