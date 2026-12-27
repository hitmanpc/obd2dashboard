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

for (const [name, label, min, max, step = 1] of meters) {
  const row = document.createElement('div');
  row.className = 'meter';
  row.innerHTML = `
    <label for="${name}">${label}</label>
    <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}">
    <input type="number" id="${name}" name="${name}" min="${min}" max="${max}" step="${step}" required>`;
  const [slider, number] = row.querySelectorAll('input');
  slider.oninput = () => { number.value = slider.value; };
  number.oninput = () => { slider.value = number.value; };
  byId('meters').append(row);
}
for (const [name, label] of Object.entries(faultNames)) {
  const item = document.createElement('label');
  item.innerHTML = `<input type="checkbox" value="${name}">${label}`;
  faults.append(item);
}

let current;
let dirty = false;
let busy = false;
let revision = 0;
let expires = 0;

function showMode() {
  const serial = mode.value === 'serial';
  manual.hidden = manual.disabled = mode.value !== 'manual';
  faults.disabled = serial;
  if (serial) faults.querySelectorAll('input').forEach(input => { input.checked = false; });
  byId('hint').textContent = serial
    ? 'Use the normal simulated adapter. Choose manual controls to set each gauge, or try a driving scenario.'
    : manual.hidden
      ? 'This scenario runs automatically. Applying it again restarts the sequence.'
      : 'Use the sliders or enter exact values, then apply your changes.';
  byId('faultHint').textContent = serial
    ? 'Choose manual controls or a scenario to add faults.'
    : 'Combine faults to test how the dashboard responds.';
}

function showSettings(settings) {
  mode.value = settings.mode;
  for (const [name] of meters) {
    const number = byId(name);
    number.value = settings[name];
    number.previousElementSibling.value = number.value;
  }
  for (const name of ['selector', 'gear', 'ignition']) {
    form.elements[name].value = settings[name];
  }
  for (const input of faults.querySelectorAll('input')) {
    input.checked = settings.faults.includes(input.value);
  }
  showMode();
}

function draft() {
  const settings = { ...current, mode: mode.value };
  if (mode.value === 'manual') {
    for (const [name] of meters) settings[name] = byId(name).valueAsNumber;
    settings.selector = form.elements.selector.value;
    settings.gear = Number(form.elements.gear.value);
    settings.ignition = form.elements.ignition.value;
  }
  settings.faults = Array.from(faults.querySelectorAll(':checked'), input => input.value);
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
    expires = active.mode === 'serial' ? 0 : Date.now() + remainingSeconds * 1000;
    countdown();
    form.hidden = false;
    byId('problem').hidden = true;
  } catch (error) {
    if (id !== revision) return;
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
form.oninput = () => {
  dirty = true;
  byId('note').textContent = 'Unapplied changes · Apply to all simulated dashboards for up to 15 minutes.';
};
form.onsubmit = event => {
  event.preventDefault();
  request(draft());
};
byId('reset').onclick = () => request({ ...current, mode: 'serial', faults: [] });
byId('retry').onclick = () => request();
request();
setInterval(countdown, 1000);
setInterval(() => { if (!form.hidden && !document.hidden) request(); }, 15000);
