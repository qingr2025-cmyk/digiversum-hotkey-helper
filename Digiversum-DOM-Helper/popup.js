(() => {
  'use strict';

  const delayInput = document.getElementById('delay');
  const layoutInput = document.getElementById('keyboard-layout');
  const key1Input = document.getElementById('key1-enabled');
  const autoRunInput = document.getElementById('auto-run');
  const key3Input = document.getElementById('key3-enabled');
  const spaceStopInput = document.getElementById('space-stop-enabled');
  const status = document.getElementById('status');
  const saveButton = document.getElementById('save');
  const logOutput = document.getElementById('log-output');
  const copyLogButton = document.getElementById('copy-log');
  const clearLogButton = document.getElementById('clear-log');

  function renderActivityLog(entries) {
    logOutput.textContent = Array.isArray(entries) && entries.length
      ? entries.join('\n')
      : '还没有操作日志。';
    logOutput.scrollTop = logOutput.scrollHeight;
  }

  function normalizeLayout(value) {
    return value === 'us' ? 'us' : 'de';
  }

  chrome.storage.local.get({
    typeDelayMs: 60,
    keyboardLayout: 'de',
    key1Enabled: true,
    autoRunKey2: false,
    key3Enabled: true,
    spaceStopEnabled: true,
    activityLog: []
  }, settings => {
    delayInput.value = String(settings.typeDelayMs);
    layoutInput.value = normalizeLayout(settings.keyboardLayout);
    key1Input.checked = Boolean(settings.key1Enabled);
    autoRunInput.checked = Boolean(settings.autoRunKey2);
    key3Input.checked = Boolean(settings.key3Enabled);
    spaceStopInput.checked = Boolean(settings.spaceStopEnabled);
    renderActivityLog(settings.activityLog);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.activityLog) {
      renderActivityLog(changes.activityLog.newValue);
    }
  });

  copyLogButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(logOutput.textContent);
      status.textContent = '日志已复制，可以粘贴发送。';
      status.style.color = '#137333';
    } catch (error) {
      status.textContent = '复制失败：' + error.message;
      status.style.color = '#b3261e';
    }
  });

  clearLogButton.addEventListener('click', () => {
    chrome.storage.local.set({ activityLog: [] }, () => {
      status.textContent = '操作日志已清空。';
      status.style.color = '#137333';
    });
  });

  saveButton.addEventListener('click', () => {
    const delay = Number(delayInput.value);
    if (!Number.isInteger(delay) || delay < 0 || delay > 2000) {
      status.textContent = '请输入 0 到 2000 之间的整数。';
      status.style.color = '#b3261e';
      delayInput.focus();
      return;
    }

    saveButton.disabled = true;
    status.style.color = '#137333';
    status.textContent = '正在保存并重新加载…';
    chrome.storage.local.set({
      typeDelayMs: delay,
      keyboardLayout: normalizeLayout(layoutInput.value),
      key1Enabled: key1Input.checked,
      autoRunKey2: autoRunInput.checked,
      key3Enabled: key3Input.checked,
      spaceStopEnabled: spaceStopInput.checked
    }, () => {
      if (chrome.runtime.lastError) {
        status.textContent = `保存失败：${chrome.runtime.lastError.message}`;
        status.style.color = '#b3261e';
        saveButton.disabled = false;
        return;
      }
      setTimeout(() => chrome.runtime.reload(), 250);
    });
  });
})();