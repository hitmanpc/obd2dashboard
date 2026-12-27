using System.Text.Json.Serialization;

namespace ObdDashboard.Services;

public sealed record Threshold([property: JsonRequired] decimal Warning, [property: JsonRequired] decimal Critical)
{
    public bool Within(decimal min, decimal max, bool low = false) =>
        low ? Critical >= min && Critical < Warning && Warning <= max
            : Warning >= min && Warning < Critical && Critical <= max;
}

// Illustrative bench values only. These have no authority over live telemetry.
public sealed record SimulationLimits
{
    public Threshold Coolant { get; init; } = new(110, 115);
    public Threshold OilTemp { get; init; } = new(255, 280);
    public Threshold HeadTemp { get; init; } = new(240, 260);
    public Threshold TransTemp { get; init; } = new(225, 250);
    public Threshold OilPressure { get; init; } = new(15, 7);
    public Threshold Voltage { get; init; } = new(12, 11);
    public Threshold Slip { get; init; } = new(800, 1500);
    public Threshold Rpm { get; init; } = new(6500, 7200);
    public Threshold Fuel { get; init; } = new(10, 3);
    public Threshold Range { get; init; } = new(35, 10);

    public bool IsValid() =>
        Coolant?.Within(-40, 150) == true && OilTemp?.Within(-40, 350) == true &&
        HeadTemp?.Within(-40, 350) == true && TransTemp?.Within(-40, 350) == true &&
        OilPressure?.Within(0, 100, true) == true && Voltage?.Within(0, 20, true) == true &&
        Slip?.Within(0, 3000) == true && Rpm?.Within(0, 8000) == true &&
        Fuel?.Within(0, 100, true) == true && Range?.Within(0, 500, true) == true;
}
