(() => {
  'use strict';

  const delayInput = document.getElementById('delay');
  const status = document.getElementById('status');
  const saveButton = document.getElementById('save');

  chrome.storage.local.get({ typeDelayMs: 60 }, settings => {
    delayInput.value = String(settings.typeDelayMs);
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
    chrome.storage.local.set({ typeDelayMs: delay }, () => {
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
