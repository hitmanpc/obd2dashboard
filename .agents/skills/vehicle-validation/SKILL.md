---
name: vehicle-validation
description: Plan parked Mustang measurements or evaluate supplied scan data for live signal availability, accuracy and warning calibration.
---

Use `docs/telemetry.md` for signal semantics and `docs/mustang-warnings.md`
for the engine, transmission donor and PCM distinctions. Confirm the installed
calibration and actual signal source before assigning any live limit.

For each signal record the operating condition, ECU and PID if known,
timestamp, units, dashboard reading, independent scan tool reading and
discrepancy. Separate unsupported, stale and missing values from measured
zero. Check selector and actual gear independently. Keep coolant, head,
oil and transmission temperatures distinct.

Use supplied evidence or propose a parked comparison. Do not switch modes,
clear codes or induce faults to obtain evidence. Keep simulated thresholds
separate from validated values. Redact VINs, serial numbers and private
photos. Track unresolved measurements under #34 and keep hardware-dependent
issues open until their acceptance checks have evidence.
