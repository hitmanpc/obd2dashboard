#nullable enable
using System;
using System.Diagnostics;
using System.IO.Ports;
using System.Threading;
using ObdDashboard.Commands;

namespace ObdDashboard.Communication
{
    /// <summary>
    /// Manages AT commands and PID requests for ELM327 OBD-II adapter communication.
    /// Provides thread-safe command execution with proper timing and error handling.
    /// </summary>
    /// <remarks>
    /// This class handles all AT command communication with ELM327 adapters including:
    /// - Initialization sequences
    /// - Connection testing
    /// - Response parsing and validation
    /// 
    /// Note: All commands are executed with a minimum 100ms interval to prevent
    /// overwhelming the adapter.
    /// </remarks>
    public class AtCommandManager
    {
        private static readonly object _serialLock = new object();
        private static long _lastCommandTime;
        private const int MinCommandInterval = 100; // milliseconds
        private const int DefaultTimeout = 1000; // milliseconds

        /// <summary>
        /// Sends an AT command to the ELM327 adapter
        /// </summary>
        /// <param name="serial">Serial port connection</param>
        /// <param name="command">AT command to send</param>
        /// <param name="timeout">Timeout in milliseconds</param>
        /// <returns>Command result with success status and response</returns>
        public AtCommandResult SendCommand(SerialPort serial, string command, int timeout = DefaultTimeout)
        {
            var result = new AtCommandResult();

            try
            {
                result.Response = CleanResponse(Exchange(serial, command, timeout));
                result.Success = !result.Response.Contains("?") && !string.IsNullOrEmpty(result.Response);
                if (!result.Success)
                    result.ErrorMessage = $"Command '{command}' returned error: {result.Response}";
                return result;
            }
            catch (Exception ex)
            {
                result.ErrorMessage = $"Error sending command '{command}': {ex.Message}";
                Console.WriteLine(result.ErrorMessage);
                return result;
            }
        }

        /// <summary>
        /// Initializes the ELM327 adapter with standard configuration
        /// </summary>
        /// <param name="serial">Serial port connection</param>
        /// <returns>True if initialization was successful</returns>
        public bool InitializeElm327(SerialPort serial)
        {
            try
            {
                Console.WriteLine("Initializing ELM327 with AT commands...");

                // Reset the adapter
                var resetResult = SendCommand(serial, AtCommands.Reset, 2000);
                if (!resetResult.Success || !resetResult.Response.Contains("ELM327"))
                {
                    Console.WriteLine("Warning: ELM327 not detected after reset");
                    return false;
                }

                // Configure adapter settings
                var initCommands = new[]
                {
                    AtCommands.EchoOff,      // Echo off
                    AtCommands.LinefeedsOff, // Linefeeds off
                    AtCommands.SpacesOff,    // Spaces off
                    AtCommands.HeadersOff,   // Headers off
                    AtCommands.ProtocolAuto  // Set protocol to automatic
                };

                foreach (var command in initCommands)
                {
                    var result = SendCommand(serial, command);
                    if (!result.Success)
                    {
                        Console.WriteLine($"Warning: Failed to execute command {command}: {result.ErrorMessage}");
                        return false;
                    }
                }

                Console.WriteLine("ELM327 initialization complete");
                return true;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error initializing ELM327: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Tests connection to ELM327 adapter using ATI command
        /// </summary>
        /// <param name="serial">Serial port connection</param>
        /// <returns>True if ELM327 is detected</returns>
        public bool TestConnection(SerialPort serial)
        {
            var result = SendCommand(serial, AtCommands.Identity, 1000);
            return result.Success && result.Response.IndexOf("ELM327", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        /// <summary>
        /// Gets the adapter voltage
        /// </summary>
        /// <param name="serial">Serial port connection</param>
        /// <returns>Voltage reading or null if failed</returns>
        public string? GetVoltage(SerialPort serial)
        {
            var result = SendCommand(serial, AtCommands.Voltage);
            return result.Success ? result.Response : null;
        }

        /// <summary>
        /// Gets the current protocol description
        /// </summary>
        /// <param name="serial">Serial port connection</param>
        /// <returns>Protocol description or null if failed</returns>
        public string? GetProtocol(SerialPort serial)
        {
            var result = SendCommand(serial, AtCommands.DescribeProtocol);
            return result.Success ? result.Response : null;
        }

        // Keep line boundaries for PID replies. Multiple ECUs may answer one request.
        // The first probe also starts protocol detection (SEARCHING...).
        public string QueryPid(SerialPort serial, string command) =>
            Exchange(serial, command, command == "0100" ? 3000 : 500);

        private static string Exchange(SerialPort serial, string command, int timeout)
        {
            lock (_serialLock)
            {
                var remaining = MinCommandInterval - (Environment.TickCount64 - _lastCommandTime);
                if (remaining > 0)
                    Thread.Sleep((int)remaining);

                serial.DiscardInBuffer();
                serial.Write($"{command}\r");
                _lastCommandTime = Environment.TickCount64;
                return ReadResponse(serial, timeout);
            }
        }

        private static string ReadResponse(SerialPort serial, int timeout)
        {
            var response = new System.Text.StringBuilder();
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < timeout)
            {
                if (serial.BytesToRead > 0)
                {
                    string chunk = serial.ReadExisting();
                    int end = chunk.IndexOf('>');
                    if (end >= 0)
                        return response.Append(chunk, 0, end).ToString();
                    response.Append(chunk);
                }
                Thread.Sleep(10);
            }
            throw new TimeoutException("No ELM327 prompt before timeout");
        }

        private string CleanResponse(string response)
        {
            return response
                .Replace(">", "")
                .Replace("\r", "")
                .Replace("\n", "")
                .Trim();
        }
    }
}