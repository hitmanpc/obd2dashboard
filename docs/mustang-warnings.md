# Mustang GT Gen 2 Coyote and 6R80 warning reference

## Reference powertrain

Emulator reference for [#35](https://github.com/hitmanpc/obd2dashboard/issues/35).

| Component | Build details | Reference to use |
| --- | --- | --- |
| Engine | Mustang GT Gen 2 5.0L Coyote V8 | Use the [2015 Mustang GT manual][engine] for engine guidance. The exact engine donor year remains unconfirmed. |
| Transmission | 2016 F-150 2WD 6R80 six-speed automatic | Use the [2016 F-150 manual][trans] for the donor transmission and verify its signals against the installed controller. |
| Powertrain control module (PCM) | 2017 Mustang GT PCM | Verify the installed PCM strategy and calibration ID before assigning numeric thresholds. |

Verify which modules, status flags and readings are present with an independent
scan tool. Model year alone cannot identify the installed calibration. Check fuel
level, distance to empty and charging status separately. Missing data or an empty
diagnostic code list cannot establish that the system is healthy.

The severity labels below are proposed dashboard priorities. Follow the factory warnings
and the applicable vehicle manual. The current dashboard has **no verified live warning thresholds**.

## What should trigger a driver warning?

| Condition | Priority and Ford guidance | Signal needed |
| --- | --- | --- |
| [Low engine oil pressure][oil] while running | **Stop safely and switch off the engine.** Check oil level. A persistent or recurring warning needs service. | Verify the pressure warning switch or a calibrated pressure sensor. A switch cannot supply PSI. Oil life and oil pressure are different. |
| [Coolant above the normal range][coolant] | **Stop safely, switch off the engine and let it cool.** | Compare coolant (ECT, PID 0105) with scan data. Keep cylinder head temperature (CHT) separate. P1299 indicates [fail-safe cooling activation][cht]. |
| [Engine oil temperature in the red][gauges] | **Stop safely and let the vehicle cool.** Seek service if it persists. | Confirm an oil temperature source. Do not infer it from coolant or the generic ENG TEMP gauge. |
| [6R80 fluid temperature above the normal range][tft] or [overheat message][hot] | **Stop safely.** Check for restricted airflow and let the transmission cool. Prolonged operation above normal can damage it. | Verify transmission fluid temperature (TFT) and the controller's overheat status. Engine coolant cannot substitute. |
| [Transmission service or limited-function message][limited] | **Display the specific message.** Preserve any simultaneous stop warning. | Verify controller status and diagnostic codes separately from the selector and engaged gear. |
| [Flashing check-engine lamp][misfire] | **Urgent misfire warning.** Avoid hard acceleration or deceleration and seek immediate service. | A stored P0301 alone cannot establish a currently flashing lamp. |
| [Charging system warning][charging] | **Service required** if persistent or recurring. | Use verified charging status. A single module-voltage reading during cranking is insufficient. |
| [Low fuel][coolant] | **Refuel reminder.** Ford specifies the 1/16 gauge mark or, when equipped, about 35 miles (56 km) remaining, whichever comes first. | Verify the actual sender and distance-to-empty calculation. Gauge position may differ from raw PID percentage. |

## 6R80 diagnostics

Ford's [2015 gasoline OBD summary, pages 242–243][obd] provides these candidate code meanings. Verify support and reporting on the installed 2017 Mustang GT PCM before implementing live alerts.

| Codes | Meaning for the display |
| --- | --- |
| P0711–P0714 | TFT sensor or circuit fault. Flag the signal as unreliable when the fault is active. These codes alone do not establish overheating. |
| P0705–P0708 | Transmission range signal fault. Avoid guessing PRNDS from the current gear. |
| P0731–P0735, P0729 | Gear ratio errors for gears 1–5 and 6 respectively. Show the actual reported code. |

## Limits still to verify

The [controlled emulator limits](emulator-scenarios.md#warnings-and-fault-injection)
are adjustable examples. The charging test sets a flag and ramps voltage down.
The transmission test can simulate overtemperature, a failed sensor, high converter
slip or an incorrect gear ratio independently. None of these settings establishes a
factory warning threshold. The local gauge test and legacy replay retain the original
110°C (230°F) coolant and 10% fuel warning boundaries.

Before enabling live alerts, record the installed PCM strategy and calibration ID,
which module controls the 6R80, the tune revision, DTC exclusions and sensor sources. Obtain matching service or calibration data for ECT, CHT, oil temperature,
oil pressure by RPM and oil temperature, TFT and the RPM limit. Record warning onset,
delay, clearing point and operating conditions. Verify the [units and signals](telemetry.md)
against a scan tool. Use replay for dangerous conditions. Never induce overheating
or loss of oil pressure for testing. Missing or stale samples must show unavailable.

PDF page references cover Ford’s 2015 Mustang manual (third printing), 2016 F-150 manual (first printing) and 2015 gasoline OBD summary. The factory messages describe the original vehicles. Availability on this build still needs verification.

[engine]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=271
[trans]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2016-F-150-Owners-Manual-version-1_om_EN-US_08_2015.pdf#page=376
[tft]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2016-F-150-Owners-Manual-version-1_om_EN-US_08_2015.pdf#page=106
[oil]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=100
[coolant]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=82
[gauges]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=89
[hot]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=103
[limited]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=104
[misfire]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=85
[charging]: https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2015-Mustang-Owners-Manual-version-3_om_EN-US_03_2015.pdf#page=97
[cht]: https://www.fordservicecontent.com/ford_content/catalog/motorcraft/OBDSM1505.pdf#page=188
[obd]: https://www.fordservicecontent.com/ford_content/catalog/motorcraft/OBDSM1505.pdf#page=242
