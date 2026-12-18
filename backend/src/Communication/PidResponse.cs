using System;
using System.Buffers.Binary;
using System.Collections.Generic;
using System.Linq;
using ObdDashboard.Configuration;

namespace ObdDashboard.Communication
{
    public static class PidResponse
    {
        // All configured PIDs are covered by the first Mode 01 support bitmap.
        // Different ECUs may advertise different PIDs on separate lines.
        public static uint? SupportedPids(string response)
        {
            uint? mask = null;
            foreach (var bytes in Payloads(response, "4100", 4))
                mask = (mask ?? 0) | BinaryPrimitives.ReadUInt32BigEndian(bytes);
            return mask;
        }

        public static byte[] Parse(string response, ObdPid pid)
        {
            string header = ObdModeConfiguration.GetResponseHeader(pid.Command[..2]) + pid.Command[2..];
            return Payloads(response, header, pid.DataLength).FirstOrDefault();
        }

        private static IEnumerable<byte[]> Payloads(string response, string header, int length)
        {
            // Never join a short reply to a second ECU's data or parse a different PID.
            foreach (string line in response.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string hex = line.Replace(" ", "").Trim();
                if (hex.StartsWith("SEARCHING...", StringComparison.OrdinalIgnoreCase))
                    hex = hex["SEARCHING...".Length..];

                if (hex.Length != header.Length + 2 * length ||
                    !hex.StartsWith(header, StringComparison.OrdinalIgnoreCase) ||
                    !hex.All(Uri.IsHexDigit))
                    continue;

                yield return Convert.FromHexString(hex.AsSpan(header.Length));
            }
        }
    }
}
