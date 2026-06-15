const { ipcRenderer } = require('electron');

let cpuMemoryChart;
let networkChart;
let historyChart;
let gpuBarChart;
let gpuLineChart;
let cpuData = [];
let memoryData = [];
let networkUpData = [];
let networkDownData = [];
let labels = [];
let maxDataPoints = 30;
let currentSort = 'cpu';
let currentProcesses = [];
let alertCount = 0;
let historyData = [];
let historyOffset = 0;
let historyHasMore = false;
let historyTotal = 0;
let currentFiles = [];

let gpuHistoryLabels = [];
let gpuHistoryData = {};
let gpuMaxHistoryPoints = 30;
let gpuCurrentTrendMetric = 'coreUsage';
let gpuColorPalette = [
  { bar: '#8b5cf6', line: '#a78bfa', bg: 'rgba(139, 92, 246, 0.1)' },
  { bar: '#06b6d4', line: '#22d3ee', bg: 'rgba(6, 182, 212, 0.1)' },
  { bar: '#f59e0b', line: '#fbbf24', bg: 'rgba(245, 158, 11, 0.1)' },
  { bar: '#10b981', line: '#34d399', bg: 'rgba(16, 185, 129, 0.1)' },
  { bar: '#ef4444', line: '#f87171', bg: 'rgba(239, 68, 68, 0.1)' },
  { bar: '#ec4899', line: '#f472b6', bg: 'rgba(236, 72, 153, 0.1)' }
];

document.addEventListener('DOMContentLoaded', () => {
  initCharts();
  bindEvents();
  ipcRenderer.send('get-thresholds');
  ipcRenderer.send('get-logging-status');
  ipcRenderer.send('get-alert-history');
  setDefaultDates();
});

function setDefaultDates() {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  document.getElementById('historyStartTime').value = formatDateTimeLocal(yesterday);
  document.getElementById('historyEndTime').value = formatDateTimeLocal(now);
  document.getElementById('exportStartTime').value = formatDateTimeLocal(yesterday);
  document.getElementById('exportEndTime').value = formatDateTimeLocal(now);
}

function formatDateTimeLocal(date) {
  return date.toISOString().slice(0, 16);
}

function initCharts() {
  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: {
      duration: 300
    },
    plugins: {
      legend: {
        display: true,
        position: 'top',
        labels: {
          color: '#94a3b8',
          font: { size: 12 }
        }
      }
    },
    scales: {
      x: {
        grid: {
          color: 'rgba(71, 85, 105, 0.3)'
        },
        ticks: {
          color: '#94a3b8',
          font: { size: 10 },
          maxRotation: 0,
          maxTicksLimit: 6
        }
      },
      y: {
        min: 0,
        max: 100,
        grid: {
          color: 'rgba(71, 85, 105, 0.3)'
        },
        ticks: {
          color: '#94a3b8',
          font: { size: 10 },
          callback: value => value + '%'
        }
      }
    }
  };

  const cpuMemoryCtx = document.getElementById('cpuMemoryChart').getContext('2d');
  cpuMemoryChart = new Chart(cpuMemoryCtx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'CPU 使用率',
          data: cpuData,
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(124, 58, 237, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        },
        {
          label: '内存使用率',
          data: memoryData,
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        }
      ]
    },
    options: chartOptions
  });

  const networkCtx = document.getElementById('networkChart').getContext('2d');
  networkChart = new Chart(networkCtx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: '上传 (MB/s)',
          data: networkUpData,
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        },
        {
          label: '下载 (MB/s)',
          data: networkDownData,
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59, 130, 246, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        }
      ]
    },
    options: {
      ...chartOptions,
      scales: {
        ...chartOptions.scales,
        y: {
          ...chartOptions.scales.y,
          max: undefined,
          ticks: {
            color: '#94a3b8',
            font: { size: 10 },
            callback: value => value.toFixed(2) + ' MB/s'
          }
        }
      }
    }
  });

  const historyCtx = document.getElementById('historyChart').getContext('2d');
  historyChart = new Chart(historyCtx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'CPU 使用率',
          data: [],
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(124, 58, 237, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0
        },
        {
          label: '内存使用率',
          data: [],
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0
        }
      ]
    },
    options: {
      ...chartOptions,
      plugins: {
        ...chartOptions.plugins,
        legend: {
          ...chartOptions.plugins.legend,
          display: true
        }
      }
    }
  });

  initGPUCharts(chartOptions);
}

function initGPUCharts(chartOptions) {
  const gpuBarCtx = document.getElementById('gpuBarChart').getContext('2d');
  gpuBarChart = new Chart(gpuBarCtx, {
    type: 'bar',
    data: {
      labels: [],
      datasets: [
        {
          label: '核心使用率 (%)',
          data: [],
          backgroundColor: [],
          borderColor: [],
          borderWidth: 1,
          borderRadius: 4,
          yAxisID: 'y'
        },
        {
          label: '显存使用率 (%)',
          data: [],
          backgroundColor: [],
          borderColor: [],
          borderWidth: 1,
          borderRadius: 4,
          yAxisID: 'y'
        }
      ]
    },
    options: {
      ...chartOptions,
      indexAxis: 'y',
      maintainAspectRatio: false,
      responsive: true,
      plugins: {
        ...chartOptions.plugins,
        legend: {
          ...chartOptions.plugins.legend,
          display: true,
          position: 'bottom'
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) label += ': ';
              if (context.parsed.x !== null && context.parsed.x !== undefined) {
                label += context.parsed.x.toFixed(1) + '%';
              } else {
                label += '不可用';
              }
              return label;
            }
          }
        }
      },
      scales: {
        x: {
          ...chartOptions.scales.x,
          min: 0,
          max: 100,
          ticks: {
            ...chartOptions.scales.x.ticks,
            callback: value => value + '%'
          }
        },
        y: {
          grid: {
            color: 'rgba(71, 85, 105, 0.3)'
          },
          ticks: {
            color: '#94a3b8',
            font: { size: 11 },
            callback: function(value) {
              const label = this.getLabelForValue(value);
              return label.length > 18 ? label.substr(0, 18) + '...' : label;
            }
          }
        }
      }
    }
  });

  const gpuLineCtx = document.getElementById('gpuLineChart').getContext('2d');
  gpuLineChart = new Chart(gpuLineCtx, {
    type: 'line',
    data: {
      labels: [],
      datasets: []
    },
    options: {
      ...chartOptions,
      plugins: {
        ...chartOptions.plugins,
        legend: {
          ...chartOptions.plugins.legend,
          position: 'bottom'
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) label += ': ';
              if (context.parsed.y !== null && context.parsed.y !== undefined) {
                if (gpuCurrentTrendMetric === 'temperature') {
                  label += context.parsed.y.toFixed(1) + '°C';
                } else {
                  label += context.parsed.y.toFixed(1) + '%';
                }
              } else {
                label += '不可用';
              }
              return label;
            }
          }
        }
      },
      scales: {
        ...chartOptions.scales,
        y: {
          min: 0,
          grid: {
            color: 'rgba(71, 85, 105, 0.3)'
          },
          ticks: {
            color: '#94a3b8',
            font: { size: 10 },
            callback: function(value) {
              if (gpuCurrentTrendMetric === 'temperature') {
                return value + '°C';
              }
              return value + '%';
            }
          }
        }
      }
    }
  });
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      switchTab(tab);
    });
  });

  document.getElementById('btnStartLog').addEventListener('click', () => {
    ipcRenderer.send('start-logging');
  });

  document.getElementById('btnStopLog').addEventListener('click', () => {
    ipcRenderer.send('stop-logging');
  });

  document.getElementById('btnExport').addEventListener('click', () => {
    openExportModal();
  });

  document.getElementById('btnSettings').addEventListener('click', () => {
    openSettings();
  });

  document.getElementById('btnCloseSettings').addEventListener('click', closeSettings);
  document.getElementById('btnCancelSettings').addEventListener('click', closeSettings);
  document.getElementById('btnSaveSettings').addEventListener('click', saveSettings);

  document.getElementById('btnCloseExport').addEventListener('click', closeExportModal);
  document.getElementById('btnCancelExport').addEventListener('click', closeExportModal);
  document.getElementById('btnConfirmExport').addEventListener('click', confirmExport);

  document.getElementById('btnCloseClean').addEventListener('click', closeCleanModal);
  document.getElementById('btnCancelClean').addEventListener('click', closeCleanModal);
  document.getElementById('btnConfirmClean').addEventListener('click', confirmClean);

  document.getElementById('btnQueryHistory').addEventListener('click', queryHistory);
  document.getElementById('btnLoadMore').addEventListener('click', loadMoreHistory);

  document.getElementById('btnRefreshFiles').addEventListener('click', refreshFiles);
  document.getElementById('btnCleanOld').addEventListener('click', openCleanModal);

  document.getElementById('exportRange').addEventListener('change', (e) => {
    const isCustom = e.target.value === 'custom';
    document.getElementById('customRangeContainer').style.display = isCustom ? 'flex' : 'none';
    document.getElementById('customRangeEndContainer').style.display = isCustom ? 'flex' : 'none';
    updateExportInfo();
  });

  document.getElementById('exportFormat').addEventListener('change', updateExportInfo);
  document.getElementById('exportIncludeProcesses').addEventListener('change', updateExportInfo);

  document.querySelectorAll('.sort-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.sort-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentSort = tab.dataset.sort;
      renderProcesses(currentProcesses);
    });
  });

  document.getElementById('cpuThreshold').addEventListener('input', (e) => {
    document.getElementById('cpuThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('memoryThreshold').addEventListener('input', (e) => {
    document.getElementById('memoryThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('diskThreshold').addEventListener('input', (e) => {
    document.getElementById('diskThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('logInterval').addEventListener('input', (e) => {
    document.getElementById('logIntervalValue').textContent = e.target.value + '秒';
  });

  document.getElementById('maxFileSize').addEventListener('input', (e) => {
    document.getElementById('maxFileSizeValue').textContent = e.target.value + ' MB';
  });

  document.getElementById('gpuUsageThreshold').addEventListener('input', (e) => {
    document.getElementById('gpuUsageThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('gpuMemoryThreshold').addEventListener('input', (e) => {
    document.getElementById('gpuMemoryThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('gpuTemperatureThreshold').addEventListener('input', (e) => {
    document.getElementById('gpuTemperatureThresholdValue').textContent = e.target.value + '°C';
  });

  const gpuTrendSelect = document.getElementById('gpuTrendSelect');
  if (gpuTrendSelect) {
    gpuTrendSelect.addEventListener('change', (e) => {
      gpuCurrentTrendMetric = e.target.value;
      rebuildGPULineChart();
    });
  }
}

function switchTab(tab) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.toggle('active', content.id === `tab-${tab}`);
  });

  if (tab === 'files') {
    refreshFiles();
  }
}

ipcRenderer.on('system-data', (event, data) => {
  updateStats(data);
  updateCharts(data);
  updateGPUData(data);
  currentProcesses = data.topProcesses;
  renderProcesses(currentProcesses);
});

ipcRenderer.on('alerts', (event, alerts) => {
  alerts.forEach(alert => {
    addAlert(alert);
  });
  
  if (alerts.some(a => a.level === 'critical')) {
    showToast('error', '严重告警：系统资源严重不足！');
  } else if (alerts.length > 0) {
    showToast('warning', '告警：系统资源使用率过高');
  }
});

ipcRenderer.on('alert-history', (event, history) => {
  const alertList = document.getElementById('alertList');
  alertList.innerHTML = '';
  
  if (history.length === 0) {
    alertList.innerHTML = '<div class="empty-state">暂无告警</div>';
    return;
  }
  
  history.slice(0, 50).forEach(alert => {
    addAlertItem(alert);
  });
  
  alertCount = history.length;
  document.getElementById('alertCount').textContent = alertCount;
});

ipcRenderer.on('logging-status', (event, status) => {
  updateLoggingStatus(status);
  if (status.files && status.files.length > 0) {
    currentFiles = status.files;
    renderFiles(status.files);
  }
});

ipcRenderer.on('log-file-created', (event, info) => {
  showToast('info', `新建日志文件: ${info.file}`);
  ipcRenderer.send('get-logging-status');
});

ipcRenderer.on('log-flushed', (event, info) => {
  ipcRenderer.send('get-logging-status');
});

ipcRenderer.on('thresholds-data', (event, thresholds) => {
  document.getElementById('cpuThreshold').value = thresholds.cpu;
  document.getElementById('cpuThresholdValue').textContent = thresholds.cpu + '%';
  document.getElementById('memoryThreshold').value = thresholds.memory;
  document.getElementById('memoryThresholdValue').textContent = thresholds.memory + '%';
  document.getElementById('diskThreshold').value = thresholds.disk;
  document.getElementById('diskThresholdValue').textContent = thresholds.disk + '%';

  if (thresholds.gpuUsage !== undefined) {
    document.getElementById('gpuUsageThreshold').value = thresholds.gpuUsage;
    document.getElementById('gpuUsageThresholdValue').textContent = thresholds.gpuUsage + '%';
  }
  if (thresholds.gpuMemory !== undefined) {
    document.getElementById('gpuMemoryThreshold').value = thresholds.gpuMemory;
    document.getElementById('gpuMemoryThresholdValue').textContent = thresholds.gpuMemory + '%';
  }
  if (thresholds.gpuTemperature !== undefined) {
    document.getElementById('gpuTemperatureThreshold').value = thresholds.gpuTemperature;
    document.getElementById('gpuTemperatureThresholdValue').textContent = thresholds.gpuTemperature + '°C';
  }
  
  if (thresholds.splitStrategy) {
    document.getElementById('splitStrategy').value = thresholds.splitStrategy;
  }
  if (thresholds.maxFileSize) {
    const sizeMB = Math.round(thresholds.maxFileSize / 1024 / 1024);
    document.getElementById('maxFileSize').value = sizeMB;
    document.getElementById('maxFileSizeValue').textContent = sizeMB + ' MB';
  }
});

ipcRenderer.on('thresholds-updated', (event, thresholds) => {
  showToast('success', '设置已保存');
  closeSettings();
});

ipcRenderer.on('export-success', (event, data) => {
  showToast('success', `已导出 ${data.count} 条记录到: ${data.file}`);
  closeExportModal();
});

ipcRenderer.on('export-error', (event, data) => {
  showToast('error', `导出失败: ${data.error}`);
});

ipcRenderer.on('history-result', (event, result) => {
  if (result.error) {
    showToast('error', `查询失败: ${result.error}`);
    return;
  }
  
  if (historyOffset === 0) {
    historyData = [];
  }
  
  historyData.push(...result.data);
  historyHasMore = result.hasMore;
  historyTotal = result.total;
  
  renderHistoryResult(result.data, historyOffset === 0);
  updateHistorySummary();
  updateHistoryChart();
  
  document.getElementById('btnLoadMore').disabled = !result.hasMore;
});

ipcRenderer.on('log-files', (event, files) => {
  currentFiles = files;
  renderFiles(files);
});

ipcRenderer.on('old-logs-deleted', (event, result) => {
  showToast('success', `已删除 ${result.count} 个旧日志文件`);
  closeCleanModal();
  refreshFiles();
});

function updateStats(data) {
  document.getElementById('cpuValue').textContent = data.cpu.usage.toFixed(1);
  document.getElementById('cpuCores').textContent = data.cpu.cores;
  document.getElementById('cpuBar').style.width = data.cpu.usage + '%';
  
  document.getElementById('memoryValue').textContent = data.memory.usage.toFixed(1);
  document.getElementById('memoryUsed').textContent = formatBytes(data.memory.used);
  document.getElementById('memoryTotal').textContent = formatBytes(data.memory.total);
  document.getElementById('memoryBar').style.width = data.memory.usage + '%';
  
  document.getElementById('diskValue').textContent = data.disk.usage.toFixed(1);
  document.getElementById('diskUsed').textContent = formatBytes(data.disk.used);
  document.getElementById('diskTotal').textContent = formatBytes(data.disk.total);
  document.getElementById('diskBar').style.width = data.disk.usage + '%';
  
  document.getElementById('networkUp').textContent = data.network.upMB.toFixed(2);
  document.getElementById('networkDown').textContent = data.network.downMB.toFixed(2);
}

function updateCharts(data) {
  const time = new Date(data.timestamp);
  const timeStr = time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  
  labels.push(timeStr);
  cpuData.push(data.cpu.usage);
  memoryData.push(data.memory.usage);
  networkUpData.push(data.network.upMB);
  networkDownData.push(data.network.downMB);
  
  if (labels.length > maxDataPoints) {
    labels.shift();
    cpuData.shift();
    memoryData.shift();
    networkUpData.shift();
    networkDownData.shift();
  }
  
  cpuMemoryChart.update('none');
  networkChart.update('none');
}

function updateGPUData(data) {
  if (!data.gpu) {
    showGPUUnavailable('GPU数据异常');
    return;
  }

  const gpu = data.gpu;

  if (!gpu.available || !gpu.gpus || gpu.gpus.length === 0) {
    showGPUUnavailable(gpu.message || '未检测到GPU');
    return;
  }

  hideGPUUnavailable();
  updateGPUStatus(gpu);

  const time = new Date(data.timestamp);
  const timeStr = time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  gpuHistoryLabels.push(timeStr);
  if (gpuHistoryLabels.length > gpuMaxHistoryPoints) {
    gpuHistoryLabels.shift();
  }

  gpu.gpus.forEach((gpuItem, index) => {
    const key = `gpu_${gpuItem.id}`;
    if (!gpuHistoryData[key]) {
      gpuHistoryData[key] = {
        name: gpuItem.name,
        vendor: gpuItem.vendor,
        coreUsage: [],
        memoryUsage: [],
        temperature: []
      };
    }

    gpuHistoryData[key].name = gpuItem.name;
    gpuHistoryData[key].vendor = gpuItem.vendor;
    gpuHistoryData[key].coreUsage.push(gpuItem.coreUsage);
    gpuHistoryData[key].memoryUsage.push(gpuItem.memoryUsage);
    gpuHistoryData[key].temperature.push(gpuItem.temperature);

    if (gpuHistoryData[key].coreUsage.length > gpuMaxHistoryPoints) {
      gpuHistoryData[key].coreUsage.shift();
      gpuHistoryData[key].memoryUsage.shift();
      gpuHistoryData[key].temperature.shift();
    }
  });

  Object.keys(gpuHistoryData).forEach(key => {
    const gpuId = parseInt(key.split('_')[1]);
    if (!gpu.gpus.find(g => g.id === gpuId)) {
      delete gpuHistoryData[key];
    }
  });

  updateGPUBarChart(gpu.gpus);
  updateGPULineChart();
  renderGPUCards(gpu.gpus);
}

function updateGPUStatus(gpuData) {
  const statusDot = document.getElementById('gpuStatusDot');
  const statusText = document.getElementById('gpuStatusText');

  if (!statusDot || !statusText) return;

  let hasWarning = false;
  let hasCritical = false;

  gpuData.gpus.forEach(gpu => {
    if (gpu.temperature !== null && gpu.temperature >= 85) hasCritical = true;
    else if (gpu.temperature !== null && gpu.temperature >= 75) hasWarning = true;
    if (gpu.coreUsage !== null && gpu.coreUsage >= 95) hasCritical = true;
    else if (gpu.coreUsage !== null && gpu.coreUsage >= 85) hasWarning = true;
  });

  statusDot.classList.remove('active', 'warning', 'error');
  if (hasCritical) {
    statusDot.classList.add('error');
    statusText.textContent = '状态异常';
  } else if (hasWarning) {
    statusDot.classList.add('warning');
    statusText.textContent = '状态告警';
  } else {
    statusDot.classList.add('active');
    statusText.textContent = `检测到 ${gpuData.gpus.length} 张 GPU`;
  }
}

function showGPUUnavailable(message) {
  const gpuContent = document.getElementById('gpuContent');
  const gpuUnavailable = document.getElementById('gpuUnavailable');
  const gpuUnavailableMsg = document.getElementById('gpuUnavailableMessage');
  const statusDot = document.getElementById('gpuStatusDot');
  const statusText = document.getElementById('gpuStatusText');

  if (gpuContent) gpuContent.style.display = 'none';
  if (gpuUnavailable) gpuUnavailable.style.display = 'flex';
  if (gpuUnavailableMsg) gpuUnavailableMsg.textContent = message || '';

  if (statusDot) {
    statusDot.classList.remove('active', 'warning', 'error');
  }
  if (statusText) {
    statusText.textContent = '不可用';
  }
}

function hideGPUUnavailable() {
  const gpuContent = document.getElementById('gpuContent');
  const gpuUnavailable = document.getElementById('gpuUnavailable');

  if (gpuContent) gpuContent.style.display = 'block';
  if (gpuUnavailable) gpuUnavailable.style.display = 'none';
}

function updateGPUBarChart(gpus) {
  if (!gpuBarChart) return;

  const labels = gpus.map(g => {
    const vendor = g.vendor && g.vendor !== 'Unknown' ? `[${g.vendor}] ` : '';
    return vendor + (g.name || `GPU #${g.id}`);
  });

  const coreColors = gpus.map((_, i) => {
    const palette = gpuColorPalette[i % gpuColorPalette.length];
    return palette.bar;
  });
  const coreBorders = gpus.map((_, i) => {
    const palette = gpuColorPalette[i % gpuColorPalette.length];
    return palette.line;
  });
  const memColors = gpus.map((_, i) => {
    const palette = gpuColorPalette[i % gpuColorPalette.length];
    return palette.bg;
  });

  gpuBarChart.data.labels = labels;
  gpuBarChart.data.datasets[0].data = gpus.map(g => g.coreUsage);
  gpuBarChart.data.datasets[0].backgroundColor = coreColors;
  gpuBarChart.data.datasets[0].borderColor = coreBorders;
  gpuBarChart.data.datasets[1].data = gpus.map(g => g.memoryUsage);
  gpuBarChart.data.datasets[1].backgroundColor = memColors;
  gpuBarChart.data.datasets[1].borderColor = coreBorders;

  gpuBarChart.update('none');
}

function updateGPULineChart() {
  if (!gpuLineChart) return;

  const gpuKeys = Object.keys(gpuHistoryData);
  if (gpuKeys.length === 0) {
    gpuLineChart.data.labels = gpuHistoryLabels;
    gpuLineChart.data.datasets = [];
    gpuLineChart.update('none');
    return;
  }

  gpuLineChart.data.labels = gpuHistoryLabels;
  gpuLineChart.data.datasets = gpuKeys.map((key, i) => {
    const palette = gpuColorPalette[i % gpuColorPalette.length];
    const gpuData = gpuHistoryData[key];
    const metricData = gpuData[gpuCurrentTrendMetric] || [];
    const vendor = gpuData.vendor && gpuData.vendor !== 'Unknown' ? `[${gpuData.vendor}] ` : '';

    return {
      label: vendor + gpuData.name,
      data: metricData,
      borderColor: palette.line,
      backgroundColor: palette.bg,
      borderWidth: 2,
      fill: true,
      tension: 0.4,
      pointRadius: 0,
      pointHoverRadius: 4,
      spanGaps: true
    };
  });

  const yScale = gpuLineChart.options.scales.y;
  if (gpuCurrentTrendMetric === 'temperature') {
    yScale.max = 110;
    yScale.ticks.callback = (value) => value + '°C';
  } else {
    yScale.max = 100;
    yScale.ticks.callback = (value) => value + '%';
  }

  gpuLineChart.update('none');
}

function rebuildGPULineChart() {
  updateGPULineChart();
}

function renderGPUCards(gpus) {
  const container = document.getElementById('gpuCardsRow');
  if (!container) return;

  container.innerHTML = gpus.map((gpu, index) => {
    const palette = gpuColorPalette[index % gpuColorPalette.length];
    const vendorClass = (gpu.vendor || '').toLowerCase();

    const coreUsage = gpu.coreUsage;
    const memUsage = gpu.memoryUsage || (gpu.memoryTotal > 0 && gpu.memoryUsed !== null ? parseFloat(((gpu.memoryUsed / gpu.memoryTotal) * 100).toFixed(1)) : null);
    const temp = gpu.temperature;
    const fanSpeed = gpu.fanSpeed;

    const coreClass = coreUsage !== null ? (coreUsage >= 90 ? 'critical' : (coreUsage >= 70 ? 'high' : '')) : '';
    const memClass = memUsage !== null ? (memUsage >= 90 ? 'critical' : (memUsage >= 70 ? 'high' : '')) : '';
    const tempClass = temp !== null ? (temp >= 85 ? 'critical' : (temp >= 70 ? 'high' : '')) : '';

    const vendorIcon = getVendorIcon(gpu.vendor);

    const memDisplay = gpu.memoryTotal > 0 ? `${formatBytes(gpu.memoryUsed !== null ? gpu.memoryUsed : 0)} / ${formatBytes(gpu.memoryTotal)}` : '—';

    const details = [];
    if (gpu.driverVersion) details.push(`驱动: ${escapeHtml(gpu.driverVersion)}`);
    if (gpu.pciBus) details.push(`PCI: ${escapeHtml(gpu.pciBus)}`);
    if (gpu.clockCore !== null) details.push(`核心: ${gpu.clockCore} MHz`);
    if (gpu.powerDraw !== null) details.push(`功耗: ${gpu.powerDraw.toFixed(1)} W`);

    const detailHtml = details.length > 0 ? `<span>${details.join(' • ')}</span>` : '';

    return `
      <div class="gpu-detail-card ${vendorClass}">
        <div class="gpu-detail-header">
          <div class="gpu-vendor-icon">${vendorIcon}</div>
          <div class="gpu-detail-info">
            <div class="gpu-detail-name">${escapeHtml(gpu.name || `GPU #${gpu.id}`)}</div>
            <div class="gpu-detail-sub">
              <span>${escapeHtml(gpu.vendor || 'Unknown Vendor')}</span>
              ${detailHtml}
            </div>
          </div>
        </div>
        <div class="gpu-metrics-grid">
          <div class="gpu-metric gpu-core-bar">
            <div class="gpu-metric-label">核心使用率</div>
            <div class="gpu-metric-value ${coreClass}">
              ${coreUsage !== null ? coreUsage.toFixed(1) + '<span class="gpu-metric-unit">%</span>' : '—'}
            </div>
            <div class="gpu-metric-bar">
              <div class="gpu-metric-bar-fill" style="width: ${coreUsage !== null ? coreUsage : 0}%"></div>
            </div>
          </div>
          <div class="gpu-metric gpu-mem-bar">
            <div class="gpu-metric-label">显存</div>
            <div class="gpu-metric-value ${memClass}">
              ${memUsage !== null ? memUsage.toFixed(1) + '<span class="gpu-metric-unit">%</span>' : '—'}
            </div>
            <div class="gpu-metric-bar">
              <div class="gpu-metric-bar-fill" style="width: ${memUsage !== null ? memUsage : 0}%"></div>
            </div>
            <div style="font-size: 10px; color: var(--text-secondary); margin-top: 4px;">${memDisplay}</div>
          </div>
          <div class="gpu-metric gpu-temp-bar">
            <div class="gpu-metric-label">温度</div>
            <div class="gpu-metric-value ${tempClass}">
              ${temp !== null ? temp.toFixed(1) + '<span class="gpu-metric-unit">°C</span>' : '—'}
            </div>
            <div class="gpu-metric-bar">
              <div class="gpu-metric-bar-fill" style="width: ${temp !== null ? Math.min(100, (temp / 110) * 100) : 0}%"></div>
            </div>
          </div>
          <div class="gpu-metric gpu-fan-bar">
            <div class="gpu-metric-label">风扇转速</div>
            <div class="gpu-metric-value">
              ${fanSpeed !== null ? fanSpeed.toFixed(0) + '<span class="gpu-metric-unit">%</span>' : '—'}
            </div>
            <div class="gpu-metric-bar">
              <div class="gpu-metric-bar-fill" style="width: ${fanSpeed !== null ? fanSpeed : 0}%"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function getVendorIcon(vendor) {
  const v = (vendor || '').toLowerCase();
  if (v.includes('nvidia')) return '🟢';
  if (v.includes('amd')) return '🔴';
  if (v.includes('intel')) return '🔵';
  if (v.includes('apple')) return '⚪';
  return '🎮';
}

function renderProcesses(processes) {
  const processList = document.getElementById('processList');
  
  if (!processes || processes.length === 0) {
    processList.innerHTML = '<div class="loading">加载中...</div>';
    return;
  }

  const sorted = [...processes].sort((a, b) => {
    return currentSort === 'cpu' ? b.cpu - a.cpu : b.mem - a.mem;
  });

  processList.innerHTML = sorted.map((p, index) => {
    const cpuColor = p.cpu >= 50 ? 'var(--danger-color)' : p.cpu >= 20 ? 'var(--warning-color)' : 'var(--text-primary)';
    const memColor = p.mem >= 50 ? 'var(--danger-color)' : p.mem >= 20 ? 'var(--warning-color)' : 'var(--text-primary)';
    
    return `
      <div class="process-item">
        <div class="process-rank">${index + 1}</div>
        <div class="process-icon">📄</div>
        <div class="process-name">${escapeHtml(p.name)}
          <span class="process-pid">PID: ${p.pid}</span>
        </div>
        <div class="process-stats">
          <div class="process-stat">
            <div class="process-stat-label">CPU</div>
            <div class="process-stat-value" style="color: ${cpuColor}">${p.cpu.toFixed(1)}%</div>
          </div>
          <div class="process-stat">
            <div class="process-stat-label">内存</div>
            <div class="process-stat-value" style="color: ${memColor}">${p.mem.toFixed(1)}%</div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function addAlert(alert) {
  alertCount++;
  document.getElementById('alertCount').textContent = alertCount;
  
  const alertList = document.getElementById('alertList');
  const emptyState = alertList.querySelector('.empty-state');
  if (emptyState) emptyState.remove();
  
  addAlertItem(alert, true);
  
  const items = alertList.querySelectorAll('.alert-item');
  if (items.length > 50) {
    items[items.length - 1].remove();
  }
}

function addAlertItem(alert, prepend = false) {
  const alertList = document.getElementById('alertList');
  
  const icon = alert.level === 'critical' ? '🚨' : '⚠️';
  const time = new Date(alert.timestamp).toLocaleString('zh-CN');
  
  const item = document.createElement('div');
  item.className = `alert-item alert-level-${alert.level}`;
  item.innerHTML = `
    <div class="alert-icon">${icon}</div>
    <div class="alert-content">
      <div class="alert-message">${escapeHtml(alert.message)}</div>
      <div class="alert-time">${time}</div>
    </div>
  `;
  
  if (prepend) {
    alertList.insertBefore(item, alertList.firstChild);
  } else {
    alertList.appendChild(item);
  }
}

function updateLoggingStatus(status) {
  const btnStart = document.getElementById('btnStartLog');
  const btnStop = document.getElementById('btnStopLog');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  
  if (status.running) {
    btnStart.disabled = true;
    btnStop.disabled = false;
    statusDot.classList.add('active');
    const total = status.totalRecords || status.records || 0;
    statusText.textContent = `记录中 (${total}条)`;
  } else {
    btnStart.disabled = false;
    btnStop.disabled = true;
    statusDot.classList.remove('active');
    if (status.records || status.totalRecords) {
      statusText.textContent = `已记录 ${status.totalRecords || status.records} 条`;
    } else {
      statusText.textContent = '待机中';
    }
  }
}

function queryHistory() {
  const startTime = document.getElementById('historyStartTime').value;
  const endTime = document.getElementById('historyEndTime').value;
  
  if (!startTime || !endTime) {
    showToast('warning', '请选择开始和结束时间');
    return;
  }
  
  historyOffset = 0;
  historyData = [];
  
  ipcRenderer.send('query-history', {
    startTime: new Date(startTime).toISOString(),
    endTime: new Date(endTime).toISOString(),
    limit: 100,
    offset: 0
  });
}

function loadMoreHistory() {
  const startTime = document.getElementById('historyStartTime').value;
  const endTime = document.getElementById('historyEndTime').value;
  
  historyOffset += 100;
  
  ipcRenderer.send('query-history', {
    startTime: new Date(startTime).toISOString(),
    endTime: new Date(endTime).toISOString(),
    limit: 100,
    offset: historyOffset
  });
}

function renderHistoryResult(data, reset = false) {
  const tbody = document.getElementById('historyTableBody');
  
  if (reset && data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">该时间范围内没有数据</td></tr>';
    return;
  }
  
  if (reset) {
    tbody.innerHTML = '';
  }
  
  data.forEach(d => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td>${new Date(d.timestamp).toLocaleString('zh-CN')}</td>
      <td style="color: ${getUsageColor(d.cpu.usage)}">${d.cpu.usage.toFixed(1)}%</td>
      <td style="color: ${getUsageColor(d.memory.usage)}">${d.memory.usage.toFixed(1)}%</td>
      <td style="color: ${getUsageColor(d.disk.usage)}">${d.disk.usage.toFixed(1)}%</td>
      <td>${d.network.upMB.toFixed(2)}</td>
      <td>${d.network.downMB.toFixed(2)}</td>
    `;
    tbody.appendChild(row);
  });
}

function updateHistorySummary() {
  if (historyData.length === 0) {
    document.getElementById('historySummary').innerHTML = '';
    return;
  }
  
  const cpuValues = historyData.map(d => d.cpu.usage);
  const memValues = historyData.map(d => d.memory.usage);
  const diskValues = historyData.map(d => d.disk.usage);
  
  const summary = {
    cpu: {
      avg: (cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length).toFixed(1),
      max: Math.max(...cpuValues).toFixed(1),
      min: Math.min(...cpuValues).toFixed(1)
    },
    memory: {
      avg: (memValues.reduce((a, b) => a + b, 0) / memValues.length).toFixed(1),
      max: Math.max(...memValues).toFixed(1),
      min: Math.min(...memValues).toFixed(1)
    },
    disk: {
      avg: (diskValues.reduce((a, b) => a + b, 0) / diskValues.length).toFixed(1),
      max: Math.max(...diskValues).toFixed(1),
      min: Math.min(...diskValues).toFixed(1)
    }
  };
  
  document.getElementById('historySummary').innerHTML = `
    <div class="summary-item">
      <span class="summary-label">记录数</span>
      <span class="summary-value">${historyData.length} / ${historyTotal}</span>
    </div>
    <div class="summary-item">
      <span class="summary-label">CPU 平均/最高</span>
      <span class="summary-value">${summary.cpu.avg}% / ${summary.cpu.max}%</span>
    </div>
    <div class="summary-item">
      <span class="summary-label">内存 平均/最高</span>
      <span class="summary-value">${summary.memory.avg}% / ${summary.memory.max}%</span>
    </div>
    <div class="summary-item">
      <span class="summary-label">磁盘 平均/最高</span>
      <span class="summary-value">${summary.disk.avg}% / ${summary.disk.max}%</span>
    </div>
  `;
}

function updateHistoryChart() {
  const chartData = historyData.slice(-100);
  historyChart.data.labels = chartData.map(d => {
    const dt = new Date(d.timestamp);
    return dt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  });
  historyChart.data.datasets[0].data = chartData.map(d => d.cpu.usage);
  historyChart.data.datasets[1].data = chartData.map(d => d.memory.usage);
  historyChart.update('none');
}

function getUsageColor(usage) {
  if (usage >= 90) return 'var(--danger-color)';
  if (usage >= 70) return 'var(--warning-color)';
  return 'var(--text-primary)';
}

function refreshFiles() {
  ipcRenderer.send('get-log-files');
}

function renderFiles(files) {
  const tbody = document.getElementById('filesTableBody');
  const summary = document.getElementById('filesSummary');
  
  if (files.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">暂无日志文件，请先启动记录</td></tr>';
    summary.innerHTML = '';
    return;
  }
  
  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  const totalRecords = files.reduce((sum, f) => sum + f.recordCount, 0);
  
  summary.innerHTML = `
    <span>共 <strong>${files.length}</strong> 个文件</span>
    <span><strong>${formatBytes(totalSize)}</strong> 磁盘空间</span>
    <span><strong>${totalRecords}</strong> 条记录</span>
  `;
  
  tbody.innerHTML = files.map(f => `
    <tr>
      <td>${escapeHtml(f.file)}</td>
      <td>${new Date(f.startTime).toLocaleString('zh-CN')}</td>
      <td>${new Date(f.endTime).toLocaleString('zh-CN')}</td>
      <td>${f.recordCount.toLocaleString()}</td>
      <td>${formatBytes(f.size)}</td>
    </tr>
  `).join('');
}

function openSettings() {
  ipcRenderer.send('get-thresholds');
  document.getElementById('settingsModal').classList.add('active');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.remove('active');
}

function saveSettings() {
  const thresholds = {
    cpu: parseInt(document.getElementById('cpuThreshold').value),
    memory: parseInt(document.getElementById('memoryThreshold').value),
    disk: parseInt(document.getElementById('diskThreshold').value),
    gpuUsage: parseInt(document.getElementById('gpuUsageThreshold').value),
    gpuMemory: parseInt(document.getElementById('gpuMemoryThreshold').value),
    gpuTemperature: parseInt(document.getElementById('gpuTemperatureThreshold').value),
    splitStrategy: document.getElementById('splitStrategy').value,
    maxFileSize: parseInt(document.getElementById('maxFileSize').value) * 1024 * 1024
  };
  
  const logIntervalSec = parseInt(document.getElementById('logInterval').value);
  
  ipcRenderer.send('update-thresholds', thresholds);
  ipcRenderer.send('set-log-interval', logIntervalSec * 1000);
}

function openExportModal() {
  updateExportInfo();
  document.getElementById('exportModal').classList.add('active');
}

function closeExportModal() {
  document.getElementById('exportModal').classList.remove('active');
}

function updateExportInfo() {
  const range = document.getElementById('exportRange').value;
  const format = document.getElementById('exportFormat').value;
  const includeProcesses = document.getElementById('exportIncludeProcesses').checked;
  
  let estimatedSize = '未知';
  let recordCount = currentFiles.reduce((sum, f) => sum + f.recordCount, 0);
  
  if (range === 'today') {
    recordCount = Math.round(recordCount * 0.1);
  } else if (range === 'week') {
    recordCount = Math.round(recordCount * 0.5);
  }
  
  const sizePerRecord = includeProcesses ? 1.5 : 0.5;
  const estBytes = recordCount * sizePerRecord * 1024;
  estimatedSize = formatBytes(estBytes);
  
  const formatName = format === 'csv' ? 'CSV（推荐，打开速度快）' : 'JSON（完整数据）';
  
  document.getElementById('exportInfo').innerHTML = `
    导出格式: <strong>${formatName}</strong><br>
    预计记录数: <strong>${recordCount.toLocaleString()}</strong> 条<br>
    预计文件大小: <strong>${estimatedSize}</strong><br>
    ${format === 'csv' && includeProcesses ? '<span class="text-danger">注意：包含进程数据会增加导出时间</span>' : ''}
  `;
}

function confirmExport() {
  const range = document.getElementById('exportRange').value;
  const format = document.getElementById('exportFormat').value;
  const includeProcesses = document.getElementById('exportIncludeProcesses').checked;
  
  let startTime = null;
  let endTime = null;
  
  const now = new Date();
  
  if (range === 'today') {
    startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    endTime = now.toISOString();
  } else if (range === 'week') {
    startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    endTime = now.toISOString();
  } else if (range === 'custom') {
    const startVal = document.getElementById('exportStartTime').value;
    const endVal = document.getElementById('exportEndTime').value;
    if (!startVal || !endVal) {
      showToast('warning', '请选择自定义时间范围');
      return;
    }
    startTime = new Date(startVal).toISOString();
    endTime = new Date(endVal).toISOString();
  }
  
  ipcRenderer.send('export-report', {
    format,
    startTime,
    endTime,
    includeProcesses
  });
  
  showToast('info', '正在导出，请稍候...');
}

function openCleanModal() {
  document.getElementById('cleanModal').classList.add('active');
}

function closeCleanModal() {
  document.getElementById('cleanModal').classList.remove('active');
}

function confirmClean() {
  const days = parseInt(document.getElementById('cleanDays').value);
  if (confirm(`确定要删除 ${days} 天前的所有日志文件吗？此操作不可撤销。`)) {
    ipcRenderer.send('delete-old-logs', days);
  }
}

function showToast(type, message) {
  const container = document.getElementById('toastContainer');
  
  const icons = {
    success: '✅',
    error: '❌',
    warning: '⚠️',
    info: 'ℹ️'
  };
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <div class="toast-icon">${icons[type]}</div>
    <div class="toast-message">${escapeHtml(message)}</div>
  `;
  
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.animation = 'toastIn 0.3s ease reverse';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function formatBytes(bytes) {
  if (bytes === 0) return '0';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
