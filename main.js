const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const DEFAULT_FILES = {
  printers: 'printers.json',
  drivers: 'drivers.json',
  settings: 'settings.json',
};

function dataPath(fileName) {
  return path.join(app.getPath('userData'), fileName);
}

function readJson(filePath, fallbackValue) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    return fallbackValue;
  }
}

function writeJson(filePath, value) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function execFileAsync(command, args, options = {}) {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, timeout: 4000, ...options }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error ? error.code || 1 : 0,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim(),
      });
    });
  });
}

function buildPingArgs(ip) {
  const platform = process.platform;
  if (platform === 'win32') {
    return ['-n', '1', '-w', '1000', ip];
  }
  if (platform === 'darwin') {
    return ['-c', '1', '-W', '1000', ip];
  }
  return ['-c', '1', '-W', '1', ip];
}

async function pingIp(ip) {
  const result = await execFileAsync('ping', buildPingArgs(ip));
  return {
    reachable: result.ok,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function buildPrinterUri(ip, protocol) {
  if (protocol === 'ipp') {
    return `ipp://${ip}/ipp/print`;
  }
  return `socket://${ip}`;
}

function psString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function createSystemPrinterWindows({ name, ip, driverName }) {
  if (!driverName) {
    return { ok: false, code: 1, stdout: '', stderr: 'Driver name is required on Windows.' };
  }
  const portName = `IP_${ip}`;
  const script = [
    `$portName = ${psString(portName)}`,
    `if (-not (Get-PrinterPort -Name $portName -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name $portName -PrinterHostAddress ${psString(ip)} }`,
    `Add-Printer -Name ${psString(name)} -DriverName ${psString(driverName)} -PortName $portName`,
  ].join('; ');

  return execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]);
}

async function updatePrinterPortWindows({ name, ip }) {
  const portName = `IP_${ip}`;
  const script = [
    `$portName = ${psString(portName)}`,
    `if (-not (Get-PrinterPort -Name $portName -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name $portName -PrinterHostAddress ${psString(ip)} }`,
    `Set-Printer -Name ${psString(name)} -PortName $portName`,
  ].join('; ');

  return execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]);
}

async function createSystemPrinterUnix({ name, ip, driverPath, model, location, protocol }) {
  const uri = buildPrinterUri(ip, protocol);
  const args = ['-p', name, '-E', '-v', uri];
  if (location) {
    args.push('-L', location);
  }
  if (model) {
    args.push('-D', model);
  }
  if (driverPath) {
    args.push('-P', driverPath);
  } else {
    args.push('-m', 'everywhere');
  }
  return execFileAsync('lpadmin', args);
}

async function updatePrinterPortUnix({ name, ip, protocol }) {
  const uri = buildPrinterUri(ip, protocol);
  return execFileAsync('lpadmin', ['-p', name, '-v', uri]);
}

async function createSystemPrinter(payload) {
  const platform = process.platform;
  if (platform === 'win32') {
    return createSystemPrinterWindows(payload);
  }
return { ok: false, code: 1, stdout: '', stderr: 'Platform desteklenmiyor.' };
}

async function updatePrinterPort(payload) {
  const platform = process.platform;
  if (platform === 'win32') {
    return updatePrinterPortWindows(payload);
  }
  if (platform === 'darwin' || platform === 'linux') {
    return updatePrinterPortUnix(payload);
  }
  return { ok: false, code: 1, stdout: '', stderr: 'Platform not supported.' };
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#f5f1ea',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('printers:load', () => {
  return readJson(dataPath(DEFAULT_FILES.printers), []);
});

ipcMain.handle('printers:save', (_event, printers) => {
  writeJson(dataPath(DEFAULT_FILES.printers), printers || []);
  return { ok: true };
});

ipcMain.handle('drivers:load', () => {
  return readJson(dataPath(DEFAULT_FILES.drivers), []);
});

ipcMain.handle('drivers:save', (_event, drivers) => {
  writeJson(dataPath(DEFAULT_FILES.drivers), drivers || []);
  return { ok: true };
});

ipcMain.handle('settings:load', () => {
  return readJson(dataPath(DEFAULT_FILES.settings), {});
});

ipcMain.handle('settings:save', (_event, settings) => {
  writeJson(dataPath(DEFAULT_FILES.settings), settings || {});
  return { ok: true };
});

ipcMain.handle('ip:ping', (_event, ip) => {
  return pingIp(ip);
});

ipcMain.handle('printer:create', (_event, payload) => {
  return createSystemPrinter(payload || {});
});

ipcMain.handle('printer:update-port', (_event, payload) => {
  return updatePrinterPort(payload || {});
});

ipcMain.handle('driver:pick', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Sürücü Dosyasını Seçin',
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('open:external', (_event, url) => {
  return shell.openExternal(url);
});

ipcMain.handle('app:platform', () => {
  return process.platform;
});
