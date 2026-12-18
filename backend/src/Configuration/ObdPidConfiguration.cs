using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace ObdDashboard.Configuration
{
     public static class ObdPidConfiguration
    {
        public static readonly Dictionary<string, ObdPid> SupportedPids = new()
        {
            {
                "RPM", new ObdPid
                {
                    Command = "010C",
                    Name = "RPM",
                    Description = "Engine RPM",
                    Unit = "rpm",
                    DataLength = 2,
                    Parser = ParseRpm
                }
            },
            {
                "Speed", new ObdPid
                {
                    Command = "010D",
                    Name = "Speed",
                    Description = "Vehicle Speed",
                    Unit = "km/h", // Will be modified based on unit preference
                    DataLength = 1,
                    Parser = ParseSpeed
                }
            },
            {
                "Throttle", new ObdPid
                {
                    Command = "0111",
                    Name = "Throttle",
                    Description = "Throttle Position",
                    Unit = "%",
                    DataLength = 1,
                    Parser = ParsePercent
                }
            },
            {
                "CoolantTemp", new ObdPid
                {
                    Command = "0105",
                    Name = "CoolantTemp",
                    Description = "Engine Coolant Temperature",
                    Unit = "°C",
                    DataLength = 1,
                    Parser = ParseCoolantTemp
                }
            },
            {
                "FuelLevel", new ObdPid
                {
                    Command = "012F",
                    Name = "FuelLevel",
                    Description = "Fuel tank level input",
                    Unit = "%",
                    DataLength = 1,
                    Parser = ParsePercent
                }
            },
            {
                "ModuleVoltage", new ObdPid
                {
                    Command = "0142",
                    Name = "ModuleVoltage",
                    Description = "Control module voltage",
                    Unit = "V",
                    DataLength = 2,
                    Parser = ParseModuleVoltage
                }
            },
            {
                "EngineLoad", new ObdPid
                {
                    Command = "0104",
                    Name = "EngineLoad",
                    Description = "Calculated Engine Load",
                    Unit = "%",
                    DataLength = 1,
                    IsEnabled = false, // Disabled by default
                    Parser = ParsePercent
                }
            },
            {
                "IntakeTemp", new ObdPid
                {
                    Command = "010F",
                    Name = "IntakeTemp",
                    Description = "Intake Air Temperature",
                    Unit = "°C",
                    DataLength = 1,
                    IsEnabled = false, // Disabled by default
                    Parser = ParseIntakeTemp
                }
            },
            {
                "MAF", new ObdPid
                {
                    Command = "0110",
                    Name = "MAF",
                    Description = "Mass Air Flow Rate",
                    Unit = "g/s",
                    DataLength = 2,
                    IsEnabled = false, // Disabled by default
                    Parser = ParseMaf
                }
            },
        };

        // Parser functions
        private static string ParseRpm(byte[] data, string speedUnit)
        {
            int rpm = (int)Math.Round(((data[0] * 256) + data[1]) / 4.0);
            return rpm.ToString();
        }

        private static string ParseSpeed(byte[] data, string speedUnit)
        {
            if (speedUnit == "mph")
            {
                double mph = Math.Round(data[0] / 1.609344, 1);
                return mph.ToString(CultureInfo.InvariantCulture);
            }
            return data[0].ToString();
        }

        private static string ParsePercent(byte[] data, string speedUnit)
        {
            double percent = (data[0] * 100.0) / 255.0;
            return percent.ToString("F1", CultureInfo.InvariantCulture);
        }

        private static string ParseCoolantTemp(byte[] data, string speedUnit)
        {
            int temp = data[0] - 40;
            return temp.ToString(CultureInfo.InvariantCulture);
        }

        private static string ParseModuleVoltage(byte[] data, string speedUnit)
        {
            double volts = (data[0] * 256 + data[1]) / 1000.0;
            return volts.ToString("F3", CultureInfo.InvariantCulture);
        }

        private static string ParseIntakeTemp(byte[] data, string speedUnit)
        {
            int temp = data[0] - 40;
            return temp.ToString(CultureInfo.InvariantCulture);
        }

        private static string ParseMaf(byte[] data, string speedUnit)
        {
            double maf = ((data[0] * 256) + data[1]) / 100.0;
            return maf.ToString("F2", CultureInfo.InvariantCulture);
        }

        public static IEnumerable<ObdPid> GetEnabledPids()
        {
            return SupportedPids.Values.Where(p => p.IsEnabled);
        }

        public static ObdPid GetPidByCommand(string command)
        {
            return SupportedPids.Values.FirstOrDefault(p => p.Command == command);
        }

        public static ObdPid GetPidByName(string name)
        {
            return SupportedPids.TryGetValue(name, out var pid) ? pid : null;
        }
    }
}