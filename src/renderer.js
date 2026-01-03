const api = window.printerApi;

const DEFAULT_SETTINGS = {
  allowedCidrs: [],
  blockedCidrs: [],
  useReservedBlocks: true,
};

const RESERVED_CIDRS = [
  '0.0.0.0/8',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '224.0.0.0/4',
  '240.0.0.0/4',
  '255.255.255.255/32',
];

const state = {
  printers: [],
  drivers: [],
  settings: { ...DEFAULT_SETTINGS },
  platform: 'unknown',
};

const elements = {
  platformPill: document.getElementById('platform-pill'),
  printerForm: document.getElementById('printer-form'),
  printerList: document.getElementById('printer-list'),
  printerName: document.getElementById('printer-name'),
  printerIp: document.getElementById('printer-ip'),
  printerModel: document.getElementById('printer-model'),
  printerDriver: document.getElementById('printer-driver'),
  printerLocation: document.getElementById('printer-location'),
  ipForm: document.getElementById('ip-form'),
  ipInput: document.getElementById('ip-input'),
  ipResult: document.getElementById('ip-result'),
  policyForm: document.getElementById('policy-form'),
  allowedCidrs: document.getElementById('allowed-cidrs'),
  blockedCidrs: document.getElementById('blocked-cidrs'),
  reservedToggle: document.getElementById('reserved-toggle'),
  policyHint: document.getElementById('policy-hint'),
  driverForm: document.getElementById('driver-form'),
  driverName: document.getElementById('driver-name'),
  driverSystemName: document.getElementById('driver-system-name'),
  driverPath: document.getElementById('driver-path'),
  driverNotes: document.getElementById('driver-notes'),
  driverBrowse: document.getElementById('driver-browse'),
  driverList: document.getElementById('driver-list'),
};

function isValidIp(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d+$/.test(part)) return false;
    const value = Number(part);
    return value >= 0 && value <= 255;
  });
}

function ipToInt(ip) {
  return ip
    .split('.')
    .reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function cidrToRange(cidr) {
  const [baseIp, bits] = cidr.split('/');
  const prefix = Number(bits);
  if (!isValidIp(baseIp) || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
    return null;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const base = ipToInt(baseIp) & mask;
  const size = 2 ** (32 - prefix);
  return { start: base, end: base + size - 1 };
}

function inCidr(ip, cidr) {
  const range = cidrToRange(cidr);
  if (!range) return false;
  const value = ipToInt(ip);
  return value >= range.start && value <= range.end;
}

function parseCidrs(raw) {
  if (!raw) return [];
  return raw
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function formatCidrs(list) {
  return (list || []).join('\n');
}

function checkPolicy(ip, settings) {
  if (!isValidIp(ip)) {
    return { allowed: false, blocked: true, reasons: ['Geçersiz IP'] };
  }

  const blocked = [];
  const allowedList = settings.allowedCidrs || [];
  const blockedList = settings.blockedCidrs || [];
  const allBlocked = settings.useReservedBlocks
    ? blockedList.concat(RESERVED_CIDRS)
    : blockedList;

  allBlocked.forEach((cidr) => {
    if (inCidr(ip, cidr)) {
      blocked.push(`${cidr} tarafından engellendi`);
    }
  });

  if (allowedList.length > 0 && !allowedList.some((cidr) => inCidr(ip, cidr))) {
    blocked.push('İzin verilen aralıkların dışında');
  }

  return {
    allowed: blocked.length === 0,
    blocked: blocked.length > 0,
    reasons: blocked,
  };
}

function buildConflictMap(printers) {
  const map = new Map();
  printers.forEach((printer) => {
    const ip = printer.ip || '';
    if (!ip) return;
    map.set(ip, (map.get(ip) || 0) + 1);
  });
  return map;
}

function getDriverLabel(driverId) {
  if (!driverId) return 'Genel / IPP Everywhere';
  const driver = state.drivers.find((item) => item.id === driverId);
  return driver ? driver.name : 'Bilinmeyen sürücü';
}

function setResult(target, lines) {
  target.textContent = lines.join('\n');
}

async function init() {
  const [printers, drivers, settings, platform] = await Promise.all([
    api.loadPrinters(),
    api.loadDrivers(),
    api.loadSettings(),
    api.getPlatform(),
  ]);

  state.printers = Array.isArray(printers) ? printers : [];
  state.drivers = Array.isArray(drivers) ? drivers : [];
  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  state.platform = platform || 'unknown';

  renderAll();
}

function renderAll() {
  elements.platformPill.textContent = state.platform.toUpperCase();
  renderDriverSelect();
  renderPrinters();
  renderDrivers();
  renderPolicy();
}

function renderDriverSelect() {
  elements.printerDriver.innerHTML = '';
  const fallbackOption = document.createElement('option');
  fallbackOption.value = '';
  fallbackOption.textContent = 'Genel / IPP Everywhere';
  elements.printerDriver.appendChild(fallbackOption);

  state.drivers.forEach((driver) => {
    const option = document.createElement('option');
    option.value = driver.id;
    option.textContent = driver.name;
    elements.printerDriver.appendChild(option);
  });
}

function renderPolicy() {
  elements.allowedCidrs.value = formatCidrs(state.settings.allowedCidrs);
  elements.blockedCidrs.value = formatCidrs(state.settings.blockedCidrs);
  elements.reservedToggle.checked = Boolean(state.settings.useReservedBlocks);

  if (state.settings.useReservedBlocks) {
    elements.policyHint.textContent = `Ayrılmış bloklar: ${RESERVED_CIDRS.join(', ')}`;
  } else {
    elements.policyHint.textContent = 'Ayrılmış bloklar kontrol edilmiyor.';
  }
}

function renderPrinters() {
  elements.printerList.innerHTML = '';
  const conflictMap = buildConflictMap(state.printers);

  state.printers.forEach((printer) => {
    const card = document.createElement('div');
    card.className = 'card';

    const status = resolvePrinterStatus(printer, conflictMap);

    const header = document.createElement('div');
    header.className = 'card-header';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = printer.name;

    const subtitle = document.createElement('div');
    subtitle.className = 'card-subtitle';
    const meta = [printer.ip, printer.model, printer.location].filter(Boolean).join(' • ');
    subtitle.textContent = meta || 'Detay yok';

    info.appendChild(title);
    info.appendChild(subtitle);

    const statusTag = document.createElement('div');
    statusTag.className = `status-tag ${status.className}`;
    statusTag.textContent = status.label;

    header.appendChild(info);
    header.appendChild(statusTag);

    const driverLine = document.createElement('div');
    driverLine.className = 'hint';
    driverLine.textContent = `Sürücü: ${getDriverLabel(printer.driverId)}`;

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const checkBtn = createButton('IP\'yi Kontrol Et', 'btn');
    checkBtn.addEventListener('click', () => checkPrinterIp(printer, card));

    const openBtn = createButton('Web Arayüzünü Aç', 'btn');
    openBtn.addEventListener('click', () => api.openExternal(`http://${printer.ip}`));

    const changeBtn = createButton('IP\'yi Değiştir', 'btn warn');
    changeBtn.addEventListener('click', () => changePrinterIp(printer));

    const applyBtn = createButton('Sisteme Ekle', 'btn primary');
    applyBtn.addEventListener('click', () => applyPrinterToSystem(printer));

    const removeBtn = createButton('Kaldır', 'btn ghost');
    removeBtn.addEventListener('click', () => removePrinter(printer.id));

    actions.appendChild(checkBtn);
    actions.appendChild(openBtn);
    actions.appendChild(changeBtn);
    actions.appendChild(applyBtn);
    actions.appendChild(removeBtn);

    const message = document.createElement('div');
    message.className = 'hint';
    message.dataset.message = 'printer';

    card.appendChild(header);
    card.appendChild(driverLine);
    card.appendChild(actions);
    card.appendChild(message);

    elements.printerList.appendChild(card);
  });

  if (state.printers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'Henüz yazıcı yok. Yukarıdan bir tane ekleyin.';
    elements.printerList.appendChild(empty);
  }
}

function renderDrivers() {
  elements.driverList.innerHTML = '';

  state.drivers.forEach((driver) => {
    const card = document.createElement('div');
    card.className = 'card';

    const header = document.createElement('div');
    header.className = 'card-header';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = driver.name;

    const subtitle = document.createElement('div');
    subtitle.className = 'card-subtitle';
    const meta = [driver.systemName, driver.path].filter(Boolean).join(' • ');
    subtitle.textContent = meta || 'Henüz sürücü dosya yolu yok.';

    info.appendChild(title);
    info.appendChild(subtitle);

    const statusTag = document.createElement('div');
    statusTag.className = 'status-tag ok';
    statusTag.textContent = 'Kaydedildi';

    header.appendChild(info);
    header.appendChild(statusTag);

    const notes = document.createElement('div');
    notes.className = 'hint';
    notes.textContent = driver.notes || 'Not yok.';

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const removeBtn = createButton('Kaldır', 'btn ghost');
    removeBtn.addEventListener('click', () => removeDriver(driver.id));

    actions.appendChild(removeBtn);

    card.appendChild(header);
    card.appendChild(notes);
    card.appendChild(actions);

    elements.driverList.appendChild(card);
  });

  if (state.drivers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'Henüz sürücü yok. Yukarıdan bir tane ekleyin.';
    elements.driverList.appendChild(empty);
  }
}

function resolvePrinterStatus(printer, conflictMap) {
  if (!printer.ip) {
    return { label: 'IP Eksik', className: 'warn' };
  }
  if (conflictMap.get(printer.ip) > 1) {
    return { label: 'Çakışma', className: 'warn' };
  }
  const policy = checkPolicy(printer.ip, state.settings);
  if (policy.blocked) {
    return { label: 'Engellendi', className: 'block' };
  }
  return { label: 'OK', className: 'ok' };
}

function createButton(label, className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

async function checkPrinterIp(printer, card) {
  const message = card.querySelector('[data-message="printer"]');
  if (!isValidIp(printer.ip)) {
    message.textContent = 'Geçersiz IP adresi.';
    return;
  }
  message.textContent = 'Kontrol ediliyor...';
  const ping = await api.pingIp(printer.ip);
  const policy = checkPolicy(printer.ip, state.settings);
  const conflicts = state.printers.filter((item) => item.ip === printer.ip);

  const lines = [];
  lines.push(`Ulaşılabilir: ${ping.reachable ? 'evet' : 'hayır'}`);
  if (policy.blocked) {
    lines.push(`İlke: engellendi (${policy.reasons.join(', ')})`);
  } else {
    lines.push('İlke: izin verildi');
  }
  if (conflicts.length > 1) {
    lines.push(`Çakışmalar: ${conflicts.length} yazıcı`);
  } else {
    lines.push('Çakışmalar: yok');
  }
  message.textContent = lines.join(' | ');
}

async function changePrinterIp(printer) {
  const nextIp = window.prompt('Yeni IP adresi', printer.ip || '');
  if (!nextIp) return;
  if (!isValidIp(nextIp)) {
    window.alert('Geçersiz IP adresi.');
    return;
  }

  const policy = checkPolicy(nextIp, state.settings);
  if (policy.blocked) {
    const proceed = window.confirm(`İlke engellendi: ${policy.reasons.join(', ')}. Devam edilsin mi?`);
    if (!proceed) return;
  }

  const updatePort = window.confirm('Sistem yazıcı portu yeni IP ile güncellensin mi?');
  if (updatePort) {
    const result = await api.updatePrinterPort({
      name: printer.name,
      ip: nextIp,
      protocol: 'socket',
    });
    if (!result.ok) {
      window.alert(result.stderr || 'Sistem yazıcı portu güncellenemedi.');
    }
  }

  printer.ip = nextIp;
  await savePrinters();
  renderPrinters();
}

async function applyPrinterToSystem(printer) {
  if (!printer.name || !printer.ip) {
    window.alert('Yazıcı adı ve IP adresi gereklidir.');
    return;
  }
  const driver = state.drivers.find((item) => item.id === printer.driverId) || {};
  const result = await api.createSystemPrinter({
    name: printer.name,
    ip: printer.ip,
    driverPath: driver.path,
    driverName: driver.systemName,
    model: printer.model,
    location: printer.location,
    protocol: 'socket',
  });

  if (result.ok) {
    window.alert('Sistem yazıcısı eklendi veya güncellendi.');
  } else {
    window.alert(result.stderr || 'Yazıcı uygulanamadı.');
  }
}

function removePrinter(printerId) {
  state.printers = state.printers.filter((printer) => printer.id !== printerId);
  savePrinters();
  renderPrinters();
}

function removeDriver(driverId) {
  state.drivers = state.drivers.filter((driver) => driver.id !== driverId);
  saveDrivers();
  renderDrivers();
  renderDriverSelect();
}

async function savePrinters() {
  await api.savePrinters(state.printers);
}

async function saveDrivers() {
  await api.saveDrivers(state.drivers);
}

async function saveSettings() {
  await api.saveSettings(state.settings);
}

function handlePrinterSubmit(event) {
  event.preventDefault();
  const name = elements.printerName.value.trim();
  const ip = elements.printerIp.value.trim();
  const model = elements.printerModel.value.trim();
  const location = elements.printerLocation.value.trim();
  const driverId = elements.printerDriver.value;

  if (!name || !ip) {
    window.alert('Yazıcı adı ve IP adresi gereklidir.');
    return;
  }
  if (!isValidIp(ip)) {
    window.alert('Geçersiz IP adresi.');
    return;
  }

  const printer = {
    id: crypto.randomUUID(),
    name,
    ip,
    model,
    location,
    driverId,
  };

  state.printers.push(printer);
  savePrinters();
  renderPrinters();

  elements.printerName.value = '';
  elements.printerIp.value = '';
  elements.printerModel.value = '';
  elements.printerLocation.value = '';
  elements.printerDriver.value = '';
}

async function handleIpSubmit(event) {
  event.preventDefault();
  const ip = elements.ipInput.value.trim();
  if (!isValidIp(ip)) {
    setResult(elements.ipResult, ['Geçersiz IP adresi.']);
    return;
  }

  setResult(elements.ipResult, ['Kontrol ediliyor...']);
  const ping = await api.pingIp(ip);
  const policy = checkPolicy(ip, state.settings);
  const conflicts = state.printers.filter((printer) => printer.ip === ip);

  const lines = [];
  lines.push(`Ulaşılabilir: ${ping.reachable ? 'evet' : 'hayır'}`);
  if (policy.blocked) {
    lines.push(`İlke: engellendi (${policy.reasons.join(', ')})`);
  } else {
    lines.push('İlke: izin verildi');
  }
  if (conflicts.length > 0) {
    const names = conflicts.map((printer) => printer.name).join(', ');
    lines.push(`Çakışmalar: ${conflicts.length} (${names})`);
  } else {
    lines.push('Çakışmalar: yok');
  }

  setResult(elements.ipResult, lines);
}

function handlePolicySubmit(event) {
  event.preventDefault();
  state.settings.allowedCidrs = parseCidrs(elements.allowedCidrs.value);
  state.settings.blockedCidrs = parseCidrs(elements.blockedCidrs.value);
  state.settings.useReservedBlocks = elements.reservedToggle.checked;
  saveSettings();
  renderPrinters();
  renderPolicy();
}

function handleDriverSubmit(event) {
  event.preventDefault();
  const name = elements.driverName.value.trim();
  if (!name) {
    window.alert('Sürücü etiketi gereklidir.');
    return;
  }

  const driver = {
    id: crypto.randomUUID(),
    name,
    systemName: elements.driverSystemName.value.trim(),
    path: elements.driverPath.value.trim(),
    notes: elements.driverNotes.value.trim(),
  };

  state.drivers.push(driver);
  saveDrivers();
  renderDrivers();
  renderDriverSelect();

  elements.driverName.value = '';
  elements.driverSystemName.value = '';
  elements.driverPath.value = '';
  elements.driverNotes.value = '';
}

async function handleDriverBrowse() {
  const path = await api.pickDriverFile();
  if (path) {
    elements.driverPath.value = path;
  }
}

elements.printerForm.addEventListener('submit', handlePrinterSubmit);
elements.ipForm.addEventListener('submit', handleIpSubmit);
elements.policyForm.addEventListener('submit', handlePolicySubmit);
elements.driverForm.addEventListener('submit', handleDriverSubmit);
elements.driverBrowse.addEventListener('click', handleDriverBrowse);

init();
