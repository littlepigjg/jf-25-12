const os = require('os');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const si = require('systeminformation');

class GPUMonitor {
  constructor() {
    this.platform = os.platform();
    this._gpuCache = null;
    this._cacheTime = 0;
    this._cacheTTL = 1000;
    this._strategy = this._detectStrategy();
    this._staticInfo = null;
    this._nvmlAvailable = false;
  }

  _detectStrategy() {
    if (this.platform === 'win32') {
      return 'windows';
    } else if (this.platform === 'darwin') {
      return 'macos';
    } else if (this.platform === 'linux') {
      return 'linux';
    }
    return 'generic';
  }

  async init() {
    try {
      this._staticInfo = await this._getStaticInfo();
    } catch (err) {
      console.warn('GPU静态信息获取失败:', err.message);
      this._staticInfo = { controllers: [] };
    }
  }

  async _getStaticInfo() {
    try {
      const graphics = await si.graphics();
      return graphics;
    } catch (err) {
      console.warn('systeminformation graphics失败:', err.message);
      return { controllers: [], displays: [] };
    }
  }

  async getGPUInfo() {
    const now = Date.now();
    if (this._gpuCache && (now - this._cacheTime) < this._cacheTTL) {
      return JSON.parse(JSON.stringify(this._gpuCache));
    }

    let result;
    try {
      switch (this._strategy) {
        case 'windows':
          result = await this._collectWindows();
          break;
        case 'macos':
          result = await this._collectMacOS();
          break;
        case 'linux':
          result = await this._collectLinux();
          break;
        default:
          result = await this._collectGeneric();
      }
    } catch (err) {
      console.warn(`GPU采集(${this._strategy})失败:`, err.message);
      result = await this._collectGeneric();
    }

    if (!result || !result.gpus || result.gpus.length === 0) {
      result = {
        available: false,
        message: this._getUnavailableMessage(),
        gpus: []
      };
    }

    result.timestamp = new Date().toISOString();
    result.platform = this.platform;
    result.strategy = this._strategy;

    this._gpuCache = result;
    this._cacheTime = now;

    return JSON.parse(JSON.stringify(result));
  }

  _getUnavailableMessage() {
    switch (this.platform) {
      case 'win32':
        return '无法采集GPU信息，请确保已安装显卡驱动，或尝试以管理员权限运行';
      case 'darwin':
        return '无法采集GPU信息，部分Mac机型或系统权限限制可能导致数据不可用';
      case 'linux':
        return '无法采集GPU信息，请确保已安装显卡驱动并启用sysfs，或安装nvidia-smi/rocm-smi';
      default:
        return '当前操作系统不支持GPU信息采集';
    }
  }

  async _collectWindows() {
    const gpus = [];
    const staticInfo = (this._staticInfo && this._staticInfo.controllers) || [];

    let nvidiaData = null;
    try {
      nvidiaData = await this._runNvidiaSmi();
    } catch (e) {}

    if (nvidiaData && nvidiaData.length > 0) {
      for (let i = 0; i < nvidiaData.length; i++) {
        const nv = nvidiaData[i];
        const staticGpu = staticInfo[i] || staticInfo.find(g => 
          g.vendor.toLowerCase().includes('nvidia')
        ) || {};

        gpus.push({
          id: i,
          name: nv.name || staticGpu.model || `NVIDIA GPU ${i}`,
          vendor: 'NVIDIA',
          model: staticGpu.model || nv.name,
          coreUsage: nv.utilizationGpu !== null ? parseFloat(nv.utilizationGpu) : null,
          memoryUsage: nv.utilizationMemory !== null ? parseFloat(nv.utilizationMemory) : null,
          memoryTotal: nv.memoryTotal !== null ? parseInt(nv.memoryTotal) * 1024 * 1024 : (staticGpu.vram || 0),
          memoryUsed: nv.memoryUsed !== null ? parseInt(nv.memoryUsed) * 1024 * 1024 : null,
          memoryFree: nv.memoryFree !== null ? parseInt(nv.memoryFree) * 1024 * 1024 : null,
          temperature: nv.temperatureGpu !== null ? parseFloat(nv.temperatureGpu) : null,
          fanSpeed: nv.fanSpeed !== null ? parseFloat(nv.fanSpeed) : null,
          powerDraw: nv.powerDraw !== null ? parseFloat(nv.powerDraw) : null,
          clockCore: nv.clockCore !== null ? parseFloat(nv.clockCore) : null,
          clockMemory: nv.clockMemory !== null ? parseFloat(nv.clockMemory) : null,
          pciBus: nv.pci || staticGpu.bus || null,
          driverVersion: nv.driverVersion || staticGpu.driverVersion || null
        });
      }
    }

    if (gpus.length === 0) {
      try {
        const wmiData = await this._collectWindowsWMI();
        for (let i = 0; i < wmiData.length; i++) {
          const wmi = wmiData[i];
          const staticGpu = staticInfo[i] || {};
          const vram = staticGpu.vram || (wmi.AdapterRAM ? parseInt(wmi.AdapterRAM) : 0);

          gpus.push({
            id: i,
            name: wmi.Name || staticGpu.model || `GPU ${i}`,
            vendor: this._detectVendor(wmi.Name || staticGpu.model || ''),
            model: staticGpu.model || wmi.Name,
            coreUsage: null,
            memoryUsage: vram > 0 ? null : null,
            memoryTotal: vram,
            memoryUsed: null,
            memoryFree: null,
            temperature: null,
            fanSpeed: null,
            powerDraw: null,
            clockCore: wmi.CurrentClockSpeed ? parseInt(wmi.CurrentClockSpeed) : null,
            clockMemory: null,
            pciBus: staticGpu.bus || null,
            driverVersion: wmi.DriverVersion || staticGpu.driverVersion || null
          });
        }
      } catch (wmiErr) {
        console.warn('WMI GPU采集失败:', wmiErr.message);
      }
    }

    if (gpus.length === 0 && staticInfo.length > 0) {
      for (let i = 0; i < staticInfo.length; i++) {
        const g = staticInfo[i];
        gpus.push({
          id: i,
          name: g.model || `GPU ${i}`,
          vendor: this._detectVendor(g.model || ''),
          model: g.model,
          coreUsage: null,
          memoryUsage: null,
          memoryTotal: g.vram || 0,
          memoryUsed: null,
          memoryFree: null,
          temperature: null,
          fanSpeed: null,
          powerDraw: null,
          clockCore: null,
          clockMemory: null,
          pciBus: g.bus || null,
          driverVersion: g.driverVersion || null
        });
      }
    }

    return {
      available: gpus.length > 0,
      message: gpus.length === 0 ? this._getUnavailableMessage() : '',
      gpus
    };
  }

  async _collectWindowsWMI() {
    return new Promise((resolve, reject) => {
      const cmd = 'wmic path Win32_VideoController get Name,AdapterRAM,DriverVersion,CurrentClockSpeed,PNPDeviceID /format:csv';
      const timeout = setTimeout(() => reject(new Error('WMI查询超时')), 5000);

      exec(cmd, { encoding: 'utf8' }, (err, stdout) => {
        clearTimeout(timeout);
        if (err) return reject(err);

        try {
          const lines = stdout.trim().split('\n').filter(l => l.trim());
          if (lines.length < 2) return resolve([]);

          const headers = lines[0].split(',').map(h => h.trim());
          const results = [];

          for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',');
            const obj = {};
            headers.forEach((h, idx) => {
              obj[h] = (values[idx] || '').trim();
            });
            if (obj.Name) results.push(obj);
          }

          resolve(results);
        } catch (parseErr) {
          reject(parseErr);
        }
      });
    });
  }

  async _collectMacOS() {
    const gpus = [];
    const staticInfo = (this._staticInfo && this._staticInfo.controllers) || [];

    try {
      const profilerData = await this._runSystemProfiler();
      for (let i = 0; i < profilerData.length; i++) {
        const p = profilerData[i];
        const staticGpu = staticInfo[i] || {};
        const vram = this._parseMacVRAM(p.vram || '') || staticGpu.vram || 0;

        gpus.push({
          id: i,
          name: p.name || staticGpu.model || `GPU ${i}`,
          vendor: this._detectVendor(p.name || staticGpu.model || ''),
          model: staticGpu.model || p.name,
          coreUsage: null,
          memoryUsage: vram > 0 ? null : null,
          memoryTotal: vram,
          memoryUsed: null,
          memoryFree: null,
          temperature: null,
          fanSpeed: null,
          powerDraw: null,
          clockCore: null,
          clockMemory: null,
          pciBus: p.pci || staticGpu.bus || null,
          driverVersion: null,
          metalSupported: p.metal !== undefined ? p.metal : null
        });
      }
    } catch (profilerErr) {
      console.warn('system_profiler采集失败:', profilerErr.message);
    }

    if (gpus.length === 0) {
      try {
        let nvidiaData = null;
        try {
          nvidiaData = await this._runNvidiaSmi();
        } catch (e) {}

        if (nvidiaData && nvidiaData.length > 0) {
          for (let i = 0; i < nvidiaData.length; i++) {
            const nv = nvidiaData[i];
            gpus.push({
              id: i,
              name: nv.name || `NVIDIA GPU ${i}`,
              vendor: 'NVIDIA',
              model: nv.name,
              coreUsage: nv.utilizationGpu !== null ? parseFloat(nv.utilizationGpu) : null,
              memoryUsage: nv.utilizationMemory !== null ? parseFloat(nv.utilizationMemory) : null,
              memoryTotal: nv.memoryTotal !== null ? parseInt(nv.memoryTotal) * 1024 * 1024 : 0,
              memoryUsed: nv.memoryUsed !== null ? parseInt(nv.memoryUsed) * 1024 * 1024 : null,
              memoryFree: nv.memoryFree !== null ? parseInt(nv.memoryFree) * 1024 * 1024 : null,
              temperature: nv.temperatureGpu !== null ? parseFloat(nv.temperatureGpu) : null,
              fanSpeed: nv.fanSpeed !== null ? parseFloat(nv.fanSpeed) : null,
              powerDraw: nv.powerDraw !== null ? parseFloat(nv.powerDraw) : null,
              clockCore: nv.clockCore !== null ? parseFloat(nv.clockCore) : null,
              clockMemory: nv.clockMemory !== null ? parseFloat(nv.clockMemory) : null,
              pciBus: nv.pci || null,
              driverVersion: nv.driverVersion || null
            });
          }
        }
      } catch (nvErr) {}
    }

    if (gpus.length === 0 && staticInfo.length > 0) {
      for (let i = 0; i < staticInfo.length; i++) {
        const g = staticInfo[i];
        gpus.push({
          id: i,
          name: g.model || `GPU ${i}`,
          vendor: this._detectVendor(g.model || ''),
          model: g.model,
          coreUsage: null,
          memoryUsage: null,
          memoryTotal: g.vram || 0,
          memoryUsed: null,
          memoryFree: null,
          temperature: null,
          fanSpeed: null,
          powerDraw: null,
          clockCore: null,
          clockMemory: null,
          pciBus: g.bus || null,
          driverVersion: g.driverVersion || null
        });
      }
    }

    return {
      available: gpus.length > 0,
      message: gpus.length === 0 ? this._getUnavailableMessage() : '',
      gpus
    };
  }

  _parseMacVRAM(vramStr) {
    if (!vramStr) return 0;
    const match = vramStr.match(/([\d.]+)\s*(GB|MB|KB|TB)/i);
    if (!match) return 0;
    const val = parseFloat(match[1]);
    const unit = match[2].toUpperCase();
    switch (unit) {
      case 'TB': return Math.round(val * 1024 * 1024 * 1024 * 1024);
      case 'GB': return Math.round(val * 1024 * 1024 * 1024);
      case 'MB': return Math.round(val * 1024 * 1024);
      case 'KB': return Math.round(val * 1024);
      default: return Math.round(val);
    }
  }

  async _runSystemProfiler() {
    return new Promise((resolve, reject) => {
      const cmd = 'system_profiler SPDisplaysDataType -json';
      const timeout = setTimeout(() => reject(new Error('system_profiler超时')), 8000);

      exec(cmd, { encoding: 'utf8' }, (err, stdout) => {
        clearTimeout(timeout);
        if (err) return reject(err);

        try {
          const data = JSON.parse(stdout);
          const displays = (data.SPDisplaysDataType || []);
          const gpus = [];

          for (const d of displays) {
            if (d.sppci_model || d._name) {
              gpus.push({
                name: d.sppci_model || d._name,
                vram: d.sppci_vram || d.spdisplays_vram || d.vram || '',
                pci: d.sppci_bus || d.bus || '',
                metal: d.spdisplays_mtlgpufamilysupport !== undefined
              });
            }
          }

          resolve(gpus);
        } catch (parseErr) {
          reject(parseErr);
        }
      });
    });
  }

  async _collectLinux() {
    const gpus = [];
    const staticInfo = (this._staticInfo && this._staticInfo.controllers) || [];

    let nvidiaData = null;
    try {
      nvidiaData = await this._runNvidiaSmi();
    } catch (e) {}

    if (nvidiaData && nvidiaData.length > 0) {
      for (let i = 0; i < nvidiaData.length; i++) {
        const nv = nvidiaData[i];
        const staticGpu = staticInfo[i] || staticInfo.find(g =>
          g.vendor.toLowerCase().includes('nvidia')
        ) || {};

        gpus.push({
          id: i,
          name: nv.name || staticGpu.model || `NVIDIA GPU ${i}`,
          vendor: 'NVIDIA',
          model: staticGpu.model || nv.name,
          coreUsage: nv.utilizationGpu !== null ? parseFloat(nv.utilizationGpu) : null,
          memoryUsage: nv.utilizationMemory !== null ? parseFloat(nv.utilizationMemory) : null,
          memoryTotal: nv.memoryTotal !== null ? parseInt(nv.memoryTotal) * 1024 * 1024 : (staticGpu.vram || 0),
          memoryUsed: nv.memoryUsed !== null ? parseInt(nv.memoryUsed) * 1024 * 1024 : null,
          memoryFree: nv.memoryFree !== null ? parseInt(nv.memoryFree) * 1024 * 1024 : null,
          temperature: nv.temperatureGpu !== null ? parseFloat(nv.temperatureGpu) : null,
          fanSpeed: nv.fanSpeed !== null ? parseFloat(nv.fanSpeed) : null,
          powerDraw: nv.powerDraw !== null ? parseFloat(nv.powerDraw) : null,
          clockCore: nv.clockCore !== null ? parseFloat(nv.clockCore) : null,
          clockMemory: nv.clockMemory !== null ? parseFloat(nv.clockMemory) : null,
          pciBus: nv.pci || staticGpu.bus || null,
          driverVersion: nv.driverVersion || staticGpu.driverVersion || null
        });
      }
    }

    let amdData = null;
    if (gpus.length === 0) {
      try {
        amdData = await this._runRocmSmi();
      } catch (e) {}

      if (amdData && amdData.length > 0) {
        for (let i = 0; i < amdData.length; i++) {
          const amd = amdData[i];
          gpus.push({
            id: gpus.length + i,
            name: amd.name || `AMD GPU ${i}`,
            vendor: 'AMD',
            model: amd.name,
            coreUsage: amd.utilization !== null ? parseFloat(amd.utilization) : null,
            memoryUsage: amd.memoryUsage !== null ? parseFloat(amd.memoryUsage) : null,
            memoryTotal: amd.memoryTotal || 0,
            memoryUsed: amd.memoryUsed || null,
            memoryFree: null,
            temperature: amd.temperature !== null ? parseFloat(amd.temperature) : null,
            fanSpeed: null,
            powerDraw: amd.power !== null ? parseFloat(amd.power) : null,
            clockCore: null,
            clockMemory: null,
            pciBus: amd.pci || null,
            driverVersion: null
          });
        }
      }
    }

    if (gpus.length === 0) {
      try {
        const sysfsData = await this._collectLinuxSysfs();
        for (let i = 0; i < sysfsData.length; i++) {
          const s = sysfsData[i];
          const staticGpu = staticInfo[i] || {};
          gpus.push({
            id: i,
            name: s.name || staticGpu.model || `GPU ${i}`,
            vendor: s.vendor || this._detectVendor(staticGpu.model || s.name || ''),
            model: staticGpu.model || s.name,
            coreUsage: s.utilization !== null ? parseFloat(s.utilization) : null,
            memoryUsage: s.memoryUsage !== null ? parseFloat(s.memoryUsage) : null,
            memoryTotal: s.memoryTotal || (staticGpu.vram || 0),
            memoryUsed: s.memoryUsed || null,
            memoryFree: null,
            temperature: s.temperature !== null ? parseFloat(s.temperature) : null,
            fanSpeed: null,
            powerDraw: null,
            clockCore: null,
            clockMemory: null,
            pciBus: s.pci || staticGpu.bus || null,
            driverVersion: staticGpu.driverVersion || null
          });
        }
      } catch (sysfsErr) {
        console.warn('sysfs采集失败:', sysfsErr.message);
      }
    }

    if (gpus.length === 0 && staticInfo.length > 0) {
      for (let i = 0; i < staticInfo.length; i++) {
        const g = staticInfo[i];
        gpus.push({
          id: i,
          name: g.model || `GPU ${i}`,
          vendor: this._detectVendor(g.model || ''),
          model: g.model,
          coreUsage: null,
          memoryUsage: null,
          memoryTotal: g.vram || 0,
          memoryUsed: null,
          memoryFree: null,
          temperature: null,
          fanSpeed: null,
          powerDraw: null,
          clockCore: null,
          clockMemory: null,
          pciBus: g.bus || null,
          driverVersion: g.driverVersion || null
        });
      }
    }

    return {
      available: gpus.length > 0,
      message: gpus.length === 0 ? this._getUnavailableMessage() : '',
      gpus
    };
  }

  async _collectLinuxSysfs() {
    const results = [];
    const drmPath = '/sys/class/drm';

    if (!fs.existsSync(drmPath)) {
      return results;
    }

    try {
      const entries = fs.readdirSync(drmPath);
      const cardDirs = entries.filter(e => e.match(/^card\d+$/));

      for (const card of cardDirs) {
        const cardPath = path.join(drmPath, card);
        const devicePath = path.join(cardPath, 'device');

        if (!fs.existsSync(devicePath)) continue;

        const gpuData = {
          name: '',
          vendor: '',
          pci: card,
          utilization: null,
          memoryUsage: null,
          memoryTotal: 0,
          memoryUsed: null,
          temperature: null
        };

        try {
          const vendorFile = path.join(devicePath, 'vendor');
          if (fs.existsSync(vendorFile)) {
            const vendorId = fs.readFileSync(vendorFile, 'utf8').trim();
            gpuData.vendor = this._vendorFromId(vendorId);
          }
        } catch (e) {}

        try {
          const nameFile = path.join(devicePath, 'pp_name');
          if (fs.existsSync(nameFile)) {
            gpuData.name = fs.readFileSync(nameFile, 'utf8').trim();
          }
        } catch (e) {}

        try {
          const gpuBusyFile = path.join(devicePath, 'gpu_busy_percent');
          if (fs.existsSync(gpuBusyFile)) {
            gpuData.utilization = parseInt(fs.readFileSync(gpuBusyFile, 'utf8').trim());
          }
        } catch (e) {}

        try {
          const memBusyFile = path.join(devicePath, 'mem_busy_percent');
          if (fs.existsSync(memBusyFile)) {
            gpuData.memoryUsage = parseInt(fs.readFileSync(memBusyFile, 'utf8').trim());
          }
        } catch (e) {}

        try {
          const memTotalFile = path.join(devicePath, 'mem_info_vram_total');
          if (fs.existsSync(memTotalFile)) {
            gpuData.memoryTotal = parseInt(fs.readFileSync(memTotalFile, 'utf8').trim());
          }
        } catch (e) {}

        try {
          const memUsedFile = path.join(devicePath, 'mem_info_vram_used');
          if (fs.existsSync(memUsedFile)) {
            gpuData.memoryUsed = parseInt(fs.readFileSync(memUsedFile, 'utf8').trim());
            if (gpuData.memoryTotal > 0) {
              gpuData.memoryUsage = parseFloat(((gpuData.memoryUsed / gpuData.memoryTotal) * 100).toFixed(1));
            }
          }
        } catch (e) {}

        const hwmonPath = path.join(devicePath, 'hwmon');
        if (fs.existsSync(hwmonPath)) {
          try {
            const hwmonEntries = fs.readdirSync(hwmonPath);
            for (const hwmon of hwmonEntries) {
              const tempFile = path.join(hwmonPath, hwmon, 'temp1_input');
              if (fs.existsSync(tempFile)) {
                const tempMilli = parseInt(fs.readFileSync(tempFile, 'utf8').trim());
                gpuData.temperature = tempMilli / 1000.0;
                break;
              }
            }
          } catch (e) {}
        }

        results.push(gpuData);
      }
    } catch (err) {
      console.warn('遍历sysfs失败:', err.message);
    }

    return results;
  }

  _vendorFromId(id) {
    const idLower = (id || '').toLowerCase();
    if (idLower.includes('10de')) return 'NVIDIA';
    if (idLower.includes('1002')) return 'AMD';
    if (idLower.includes('8086')) return 'Intel';
    if (idLower.includes('102b')) return 'Matrox';
    return 'Unknown';
  }

  async _runNvidiaSmi() {
    return new Promise((resolve, reject) => {
      const fields = [
        'name', 'pci.bus', 'driver_version',
        'utilization.gpu', 'utilization.memory',
        'memory.total', 'memory.used', 'memory.free',
        'temperature.gpu', 'fan.speed', 'power.draw',
        'clocks.current.sm', 'clocks.current.memory'
      ];
      const query = fields.join(',');
      const cmd = `nvidia-smi --query-gpu=${query} --format=csv,noheader,nounits`;

      const timeout = setTimeout(() => reject(new Error('nvidia-smi命令超时')), 6000);

      exec(cmd, { encoding: 'utf8' }, (err, stdout) => {
        clearTimeout(timeout);
        if (err) return reject(err);
        if (!stdout || !stdout.trim()) return resolve([]);

        try {
          const lines = stdout.trim().split('\n').filter(l => l.trim());
          const results = lines.map(line => {
            const values = line.split(',').map(v => v.trim());
            const obj = {
              name: values[0] || '',
              pci: values[1] || '',
              driverVersion: values[2] || '',
              utilizationGpu: this._safeNumber(values[3]),
              utilizationMemory: this._safeNumber(values[4]),
              memoryTotal: this._safeNumber(values[5]),
              memoryUsed: this._safeNumber(values[6]),
              memoryFree: this._safeNumber(values[7]),
              temperatureGpu: this._safeNumber(values[8]),
              fanSpeed: this._safeNumber(values[9]),
              powerDraw: this._safeNumber(values[10]),
              clockCore: this._safeNumber(values[11]),
              clockMemory: this._safeNumber(values[12])
            };
            if (obj.memoryTotal > 0 && obj.memoryUsed !== null) {
              obj.memoryUsagePercent = parseFloat(((obj.memoryUsed / obj.memoryTotal) * 100).toFixed(1));
              if (obj.utilizationMemory === null) {
                obj.utilizationMemory = obj.memoryUsagePercent;
              }
            }
            return obj;
          });
          resolve(results);
        } catch (parseErr) {
          reject(parseErr);
        }
      });
    });
  }

  async _runRocmSmi() {
    return new Promise((resolve, reject) => {
      const cmds = [
        'rocm-smi --showuse --showtemp --showpower --showproductname --showmemuse --csv',
        'rocm-smi -a --csv'
      ];

      let attempt = 0;
      const tryNext = () => {
        if (attempt >= cmds.length) {
          return reject(new Error('所有rocm-smi命令失败'));
        }

        const cmd = cmds[attempt++];
        const timeout = setTimeout(() => tryNext(), 5000);

        exec(cmd, { encoding: 'utf8' }, (err, stdout) => {
          clearTimeout(timeout);
          if (err) return tryNext();
          if (!stdout || !stdout.trim()) return tryNext();

          try {
            const results = this._parseRocmSmi(stdout);
            if (results.length > 0) {
              resolve(results);
            } else {
              tryNext();
            }
          } catch (parseErr) {
            tryNext();
          }
        });
      };

      tryNext();
    });
  }

  _parseRocmSmi(stdout) {
    const lines = stdout.trim().split('\n').filter(l => l.trim());
    if (lines.length < 2) return [];

    const results = [];
    const headerIdx = lines.findIndex(l => l.includes(',') && (
      l.toLowerCase().includes('gpu') ||
      l.toLowerCase().includes('device')
    ));

    if (headerIdx >= 0) {
      const headers = lines[headerIdx].split(',').map(h => h.trim().toLowerCase());
      for (let i = headerIdx + 1; i < lines.length; i++) {
        const values = lines[i].split(',');
        if (values.length < 2) continue;

        const data = {};
        headers.forEach((h, idx) => {
          data[h] = (values[idx] || '').trim();
        });

        const gpu = {
          name: '',
          pci: '',
          utilization: null,
          memoryUsage: null,
          memoryTotal: 0,
          memoryUsed: null,
          temperature: null,
          power: null
        };

        for (const [key, val] of Object.entries(data)) {
          if (key.includes('card') || key.includes('gpu')) {
            gpu.name = val || gpu.name;
          }
          if (key.includes('name') || key.includes('product')) {
            gpu.name = val || gpu.name;
          }
          if (key.includes('use') && !key.includes('mem')) {
            gpu.utilization = this._parseNumber(val);
          }
          if (key.includes('mem') && (key.includes('use') || key.includes('busy'))) {
            gpu.memoryUsage = this._parseNumber(val);
          }
          if (key.includes('vram') && (key.includes('total') || !key.includes('used'))) {
            gpu.memoryTotal = this._parseMemorySize(val);
          }
          if (key.includes('mem') && key.includes('used')) {
            gpu.memoryUsed = this._parseMemorySize(val);
          }
          if (key.includes('temp')) {
            gpu.temperature = this._parseNumber(val);
          }
          if (key.includes('power')) {
            gpu.power = this._parseNumber(val);
          }
        }

        results.push(gpu);
      }
    }

    return results;
  }

  _parseNumber(str) {
    if (!str || str === 'N/A' || str === '[N/A]' || str === '-') return null;
    const match = str.match(/([\d.]+)/);
    return match ? parseFloat(match[1]) : null;
  }

  _parseMemorySize(str) {
    if (!str || str === 'N/A' || str === '[N/A]' || str === '-') return 0;
    const match = str.match(/([\d.]+)\s*(GB|MB|KB|TB|MiB|GiB)?/i);
    if (!match) return parseInt(str) || 0;
    const val = parseFloat(match[1]);
    const unit = (match[2] || '').toUpperCase().replace('I', '');
    switch (unit) {
      case 'TB': return Math.round(val * 1024 * 1024 * 1024 * 1024);
      case 'GB': return Math.round(val * 1024 * 1024 * 1024);
      case 'MB': return Math.round(val * 1024 * 1024);
      case 'KB': return Math.round(val * 1024);
      default: return Math.round(val);
    }
  }

  async _collectGeneric() {
    const staticInfo = (this._staticInfo && this._staticInfo.controllers) || [];
    const gpus = [];

    for (let i = 0; i < staticInfo.length; i++) {
      const g = staticInfo[i];
      gpus.push({
        id: i,
        name: g.model || `GPU ${i}`,
        vendor: this._detectVendor(g.model || ''),
        model: g.model,
        coreUsage: null,
        memoryUsage: null,
        memoryTotal: g.vram || 0,
        memoryUsed: null,
        memoryFree: null,
        temperature: null,
        fanSpeed: null,
        powerDraw: null,
        clockCore: null,
        clockMemory: null,
        pciBus: g.bus || null,
        driverVersion: g.driverVersion || null
      });
    }

    return {
      available: gpus.length > 0,
      message: gpus.length === 0 ? this._getUnavailableMessage() :
        (gpus.some(g => g.coreUsage === null) ? '部分实时指标不可用（需安装厂商驱动或工具）' : ''),
      gpus
    };
  }

  _safeNumber(str) {
    if (!str || str === 'N/A' || str === '[N/A]' || str === '-' || str.trim() === '') {
      return null;
    }
    const num = parseFloat(str);
    return isNaN(num) ? null : num;
  }

  _detectVendor(name) {
    const n = (name || '').toLowerCase();
    if (n.includes('nvidia') || n.includes('geforce') || n.includes('quadro') || n.includes('tesla') || n.includes('rtx')) {
      return 'NVIDIA';
    }
    if (n.includes('amd') || n.includes('radeon') || n.includes('rx ') || n.includes('vega') || n.includes('navi') || n.includes('instinct')) {
      return 'AMD';
    }
    if (n.includes('intel') || n.includes('iris') || n.includes('hd graphics') || n.includes('uhd') || n.includes('arc')) {
      return 'Intel';
    }
    if (n.includes('apple') || n.includes('m1') || n.includes('m2') || n.includes('m3') || n.includes('m4') || n.includes('a1') || n.includes('a2')) {
      return 'Apple';
    }
    if (n.includes('matrox')) return 'Matrox';
    if (n.includes('arm') || n.includes('mali')) return 'ARM';
    return 'Unknown';
  }
}

module.exports = GPUMonitor;
