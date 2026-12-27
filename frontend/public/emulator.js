'use strict';

const byId = id => document.getElementById(id);
const form = byId('controls');
const mode = byId('mode');
const manual = byId('manual');
const faults = byId('faults');
const meters = [
  ['speed', 'Speed (mph)', 0, 180],
  ['rpm', 'RPM', 0, 8000],
  ['throttle', 'Throttle (%)', 0, 100],
  ['fuel', 'Fuel (%)', 0, 100],
  ['coolant', 'Coolant (°C)', -40, 150],
  ['voltage', 'Voltage (V)', 0, 20, 0.1],
];
const auxiliary = [
  ['oilPressure', 'Oil (psi)', 0, 100],
  ['oilTemp', 'Oil (°F)', -40, 350],
  ['headTemp', 'Head (°F)', -40, 350],
  ['transTemp', 'Trans (°F)', -40, 350],
  ['slip', 'Slip (rpm)', 0, 3000],
  ['fuelRate', 'Fuel (gal/h)', 0, 50, 0.1],
];
const gauges = [...meters, ...auxiliary];
const thresholds = [...gauges.filter(([name]) => !['speed', 'throttle', 'fuelRate'].includes(name)),
  ['range', 'Range (mi)', 0, 500]];
const lower = ['oilPressure', 'fuel', 'voltage', 'range'];
const faultNames = {
  lowFuel: 'Low fuel',
  overheat: 'Overheating',
  misfire: 'Misfire (P0301)',
  charging: 'Charging failure',
  stall: 'Engine stall',
  missingSpeed: 'Missing speed',
  missingCoolant: 'Missing coolant temperature',
  intermittent: 'Coolant missing for 3 of every 6 seconds',
  signalLoss: 'Signal loss',
};

const extraFaultNames = {
  lowOilPressure: 'Low oil pressure',
  hotOil: 'High oil temperature',
  hotHead: 'High cylinder head temperature',
  hotTransmission: 'Transmission overheating',
  slipping: 'Excess converter slip',
  ratioError: 'Incorrect gear ratio (forward gears)',
  transSensor: 'Transmission sensor fault',
  overspeed: 'Overspeed',
};
const missingFields = {
  Speed: 'Speed', RPM: 'RPM', Throttle: 'Throttle', FuelLevel: 'Fuel level',
  ModuleVoltage: 'Voltage', CoolantTemp: 'Coolant', OilPressure: 'Oil pressure',
  OilTemp: 'Oil temperature', HeadTemp: 'Cylinder head', TransTemp: 'Transmission',
  ConverterSlip: 'Converter slip', FuelRate: 'Fuel rate', Gear: 'Gear',
  GearSelector: 'Selector', RangeToEmpty: 'Range',
};

for (const [name, label, min, max, step = 1] of gauges) {
  const row = document.createElement('div');
  row.className = 'meter';
  row.innerHTML = `
    <label for="${name}">${label}</label>
    <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}">
    <input type="number" id="${name}" name="${name}" min="${min}" max="${max}" step="${step}" required>`;
  const [slider, number] = row.querySelectorAll('input');
  slider.oninput = () => { number.value = slider.value; };
  number.oninput = () => { slider.value = number.value; };
  byId(auxiliary.some(([key]) => key === name) ? 'extraMeters' : 'meters').append(row);
}
for (const [name, label, min, max, step = 1] of thresholds) {
  const row = document.createElement('div');
  row.className = 'limit';
  const caption = document.createElement('label');
  caption.textContent = label;
  caption.htmlFor = name + '-warning';
  row.append(caption);
  for (const level of ['warning', 'critical']) {
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', id: name + '-' + level, min, max, step, required: true });
    input.setAttribute('aria-label', label + ' ' + level);
    row.append(input);
  }
  byId('limits').append(row);
}
function checkboxes(id, options) {
  for (const [name, label] of Object.entries(options)) {
    const item = document.createElement('label');
    item.innerHTML = `<input type="checkbox" value="${name}">${label}`;
    byId(id).append(item);
  }
}
checkboxes('standardFaults', faultNames);
checkboxes('extraFaults', extraFaultNames);
checkboxes('missing', missingFields);

let current;
let dirty = false;
let busy = false;
let revision = 0;
let expires = 0;

function showMode() {
  const serial = mode.value === 'serial';
  manual.hidden = manual.disabled = mode.value !== 'manual';
  for (const id of ['playback', 'thresholds', 'diagnostics']) {
    byId(id).hidden = byId(id).disabled = serial;
  }
  faults.disabled = serial;
  if (serial) faults.querySelectorAll('input').forEach(input => { input.checked = false; });
  byId('hint').textContent = serial
    ? 'Use the normal simulated adapter. Choose manual controls to set each gauge, or try a driving scenario.'
    : manual.hidden
      ? 'Changing only pause or speed keeps your place. Other submissions restart the scenario.'
      : 'Use the sliders or enter exact values, then apply your changes.';
  byId('faultHint').textContent = serial
    ? 'Choose manual controls or a scenario to add faults.'
    : 'Combine faults to test how the dashboard responds.';
}

function showSettings(settings) {
  mode.value = settings.mode;
  for (const [name] of gauges) {
    const number = byId(name);
    number.value = settings[name];
    number.previousElementSibling.value = number.value;
  }
  for (const name of ['selector', 'gear', 'ignition']) {
    form.elements[name].value = settings[name];
  }
  for (const key of ['axleRatio', 'tireDiameter', 'rate', 'severity', 'codes']) {
    byId(key).value = settings[key];
  }
  byId('paused').checked = settings.paused;
  for (const [name] of thresholds) {
    for (const level of ['warning', 'critical']) {
      byId(name + '-' + level).value = settings.limits[name][level];
    }
  }
  for (const group of ['faults', 'missing']) {
    for (const input of byId(group).querySelectorAll('input')) {
      input.checked = settings[group].includes(input.value);
    }
  }
  showMode();
}

function draft() {
  const settings = { ...current, mode: mode.value };
  if (mode.value === 'serial') return { ...settings, faults: [] };
  if (mode.value === 'manual') {
    for (const [name] of gauges) settings[name] = byId(name).valueAsNumber;
    settings.selector = form.elements.selector.value;
    settings.gear = Number(form.elements.gear.value);
    settings.ignition = form.elements.ignition.value;
  }
  for (const group of ['faults', 'missing']) {
    settings[group] = Array.from(byId(group).querySelectorAll(':checked'), input => input.value);
  }
  for (const key of ['axleRatio', 'tireDiameter', 'rate']) settings[key] = byId(key).valueAsNumber;
  settings.paused = byId('paused').checked;
  settings.severity = byId('severity').value;
  settings.limits = {};
  for (const [name] of thresholds) {
    const warning = byId(name + '-warning').valueAsNumber;
    const field = byId(name + '-critical');
    const critical = field.valueAsNumber;
    const valid = lower.includes(name) ? critical < warning : critical > warning;
    field.setCustomValidity(valid ? '' :
      `Critical must be ${lower.includes(name) ? 'lower' : 'higher'} than warning.`);
    settings.limits[name] = { warning, critical };
  }
  const codes = byId('codes').value.trim().toUpperCase().split(',').map(code => code.trim());
  settings.codes = codes.join(',');
  const validCodes = codes.length <= 6 && new Set(codes).size === codes.length &&
    codes.every(code => code !== 'P0000' && /^[PCBU][0-3][0-9A-F]{3}$/.test(code));
  byId('codes').setCustomValidity(!settings.codes || validCodes ? '' :
    'Enter up to six different codes, such as P0301, P0732.');
  // Reveal the first invalid input before asking the browser to focus it.
  const invalid = form.querySelector('input:invalid');
  if (invalid) {
    const details = invalid.closest('details');
    if (details) details.open = true;
    invalid.reportValidity();
    return null;
  }
  return settings;
}

function countdown() {
  const seconds = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
  byId('timer').textContent = expires
    ? `Serial resumes in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    : '';
  if (expires && !seconds && !busy) request();
}

function setBusy(value) {
  busy = value;
  byId('settings').disabled = byId('apply').disabled = byId('reset').disabled = value;
}

async function request(settings) {
  const writing = !!settings;
  if (busy && !writing) return;
  // An explicit action takes priority over an outstanding status poll.
  const id = ++revision;
  if (writing) setBusy(true);
  else busy = true;
  try {
    const response = await fetch('/api/simulation', {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      ...(writing && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      }),
    });
    if (response.status === 404) {
      throw new Error('Controls are available only when the emulator is enabled.');
    }
    if (writing && response.status === 400) {
      if (id === revision) byId('note').textContent = 'Settings rejected. Check the values and try again.';
      return;
    }
    if (!response.ok) throw new Error(`Could not confirm settings (HTTP ${response.status}).`);
    const { remainingSeconds, ...active } = await response.json();
    if (id !== revision) return;
    const title = Array.from(mode.options).find(option => option.value === active.mode).text;
    const changed = current && JSON.stringify(active) !== JSON.stringify(current);
    current = active;
    if (writing) dirty = false;
    if (!dirty && (changed || writing || form.hidden)) showSettings(active);
    if (dirty && changed) {
      byId('note').textContent = 'Active settings changed. Applying will replace them with your edits.';
    } else if (!dirty) {
      byId('note').textContent = 'Changes affect all simulated dashboards for up to 15 minutes.';
    }
    byId('active').textContent = active.faults.length
      ? `${title} · ${active.faults.length} fault${active.faults.length === 1 ? '' : 's'}`
      : title;
    if (active.paused) byId('active').textContent += ' · Paused';
    watch(active.mode !== 'serial');
    expires = active.mode === 'serial' ? 0 : Date.now() + remainingSeconds * 1000;
    countdown();
    form.hidden = false;
    byId('problem').hidden = true;
  } catch (error) {
    if (id !== revision) return;
    watch(false);
    expires = 0;
    byId('timer').textContent = '';
    byId('active').textContent = 'Status unavailable';
    byId('error').textContent = error.message + ' Check the connection before trying again.';
    byId('problem').hidden = false;
    form.hidden = true;
    dirty = false;
  } finally {
    if (id === revision) setBusy(false);
  }
}

mode.onchange = showMode;
form.oninput = event => {
  if (event.target.closest('.presets')) return;
  dirty = true;
  byId('note').textContent = 'Unapplied changes · Apply to all simulated dashboards for up to 15 minutes.';
};
form.onsubmit = event => {
  event.preventDefault();
  const settings = draft();
  if (settings) request(settings);
};
byId('reset').onclick = () => request({ ...current, mode: 'serial', faults: [] });
byId('retry').onclick = () => request();
// Presets never write to the emulator. A load only edits the local draft.
const presetKey = 'obd.simulation.presets.v1';
const presets = byId('presets');
const presetName = byId('presetName');
const presetStatus = byId('presetStatus');
function readPresets() {
  return new Map(JSON.parse(localStorage.getItem(presetKey) || '[]'));
}
function refreshPresets(saved, selected) {
  presets.replaceChildren();
  for (const name of saved.keys()) presets.add(new Option(name, name));
  if (selected) presets.value = selected;
  byId('load').disabled = byId('remove').disabled = !saved.size;
}
function editPreset(action) {
  try {
    const saved = readPresets();
    const name = action === 'save' ? presetName.value.trim() : presets.value;
    if (action === 'save') {
      if (!name) {
        presetStatus.textContent = 'Enter a name before saving.';
        presetName.focus();
        return;
      }
      const settings = draft();
      if (!settings || (saved.has(name) && !confirm('Replace this saved preset?'))) return;
      saved.set(name, settings);
    } else if (action === 'load') {
      showSettings(saved.get(name));
      presetName.value = name;
      dirty = true;
      byId('note').textContent = 'Preset loaded. Apply to send it to all simulated dashboards.';
      presetStatus.textContent = 'Loaded ' + name;
      return;
    } else if (action === 'remove') {
      if (!confirm('Delete this preset from this browser?')) return;
      saved.delete(name);
    }
    if (action) {
      localStorage.setItem(presetKey, JSON.stringify([...saved]));
      presetStatus.textContent = (action === 'save' ? 'Saved ' : 'Deleted ') + name;
    }
    refreshPresets(saved, action === 'save' ? name : null);
  } catch {
    presetStatus.textContent = 'Unable to access this preset. Check browser storage permissions.';
  }
}
for (const action of ['save', 'load', 'remove']) byId(action).onclick = () => editPreset(action);
presetName.onkeydown = event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    editPreset('save');
  }
};
editPreset();

// Subscribe only during an override. The panel must not keep the adapter polling in serial mode.
const readings = {
  Speed: ['Speed', ' mph'], RPM: ['RPM', ''], CoolantTemp: ['Coolant', ' °C'],
  ModuleVoltage: ['Module', ' V'], FuelLevel: ['Fuel', '%'], Throttle: ['Throttle', '%'], OilPressure: ['Oil pressure', ' psi'],
  OilTemp: ['Oil', ' °F'], HeadTemp: ['Head', ' °F'], TransTemp: ['Transmission', ' °F'],
  ConverterSlip: ['Slip', ' rpm'], ConverterLocked: ['Converter', ''],
  Gear: ['Gear', ''], FuelRate: ['Fuel rate', ' gal/h'], RangeToEmpty: ['Range', ' mi'],
};
for (const [key, [title]] of Object.entries(readings)) {
  const block = document.createElement('div');
  block.innerHTML = `<dt>${title}</dt><dd id="value-${key}">—</dd>`;
  byId('values').append(block);
}
let socket;
let staleTimer;
let reconnect;
function renderFrame(frame, status) {
  byId('stream').textContent = status;
  for (const [key, [, unit]] of Object.entries(readings)) {
    const value = frame[key];
    byId('value-' + key).textContent = value == null ? '—' :
      key === 'ConverterLocked' ? (value === '1' ? 'Locked' : 'Unlocked') : value + unit;
  }
  const alerts = JSON.parse(frame.SimulationAlerts || '[]');
  byId('alerts').textContent = alerts.map(alert => alert.message).join(' · ');
}
function watch(enabled) {
  byId('readouts').hidden = !enabled;
  if (!enabled) {
    clearTimeout(reconnect);
    clearTimeout(staleTimer);
    socket?.close();
    socket = null;
    return;
  }
  if (socket) return;
  clearTimeout(reconnect);
  renderFrame({}, 'Waiting for data');
  staleTimer = setTimeout(() => renderFrame({}, 'Signal lost'), 3000);
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket = ws;
  ws.onmessage = event => {
    if (ws !== socket) return;
    try {
      const frame = JSON.parse(event.data);
      if (frame.Source !== 'simulated' || !frame.SimulationMode) {
        watch(false);
        if (!busy) request();
        return;
      }
      const scenario = frame.Scenario && Array.from(mode.options).find(option => option.value === frame.Scenario);
      renderFrame(frame, scenario?.text || frame.Scenario || 'Receiving');
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => renderFrame({}, 'Signal lost'), 3000);
    } catch {
      renderFrame({}, 'Invalid reading');
    }
  };
  ws.onclose = () => {
    if (ws !== socket) return;
    socket = null;
    clearTimeout(staleTimer);
    renderFrame({}, 'Disconnected');
    reconnect = setTimeout(() => watch(true), 3000);
  };
}
request();
setInterval(countdown, 1000);
setInterval(() => { if (!form.hidden && !document.hidden) request(); }, 15000);
