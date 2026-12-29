(() => {
  'use strict';

  const DEFAULT_TYPE_DELAY_MS = 60;
  const PART_TRANSITION_TIMEOUT_MS = 30000;
  const PART_POLL_INTERVAL_MS = 100;
  const MAX_LOG_ENTRIES = 100;
  const CONTINUOUS_SESSION_KEY = 'digiversumHelperKey3ActiveAt';
  const CONTINUOUS_SESSION_TTL_MS = 10 * 60 * 1000;
  let typing = false;
  let stopRequested = false;
  let key1Enabled = true;
  let autoRunKey2 = false;
  let key3Enabled = true;
  let spaceStopEnabled = true;
  let keyboardLayout = 'de';
  let logWriteQueue = Promise.resolve();

  chrome.storage.local.get({
    key1Enabled: true,
    autoRunKey2: false,
    key3Enabled: true,
    spaceStopEnabled: true,
    keyboardLayout: 'de'
  }, settings => {
    key1Enabled = Boolean(settings.key1Enabled);
    autoRunKey2 = Boolean(settings.autoRunKey2);
    key3Enabled = Boolean(settings.key3Enabled);
    spaceStopEnabled = Boolean(settings.spaceStopEnabled);
    keyboardLayout = settings.keyboardLayout === 'us' ? 'us' : 'de';
    if (hasRecentContinuousKey3Session()) {
      if (key3Enabled) {
        void resumeContinuousKey3();
      } else {
        clearContinuousKey3Active();
      }
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.key1Enabled) key1Enabled = Boolean(changes.key1Enabled.newValue);
    if (changes.autoRunKey2) autoRunKey2 = Boolean(changes.autoRunKey2.newValue);
    if (changes.key3Enabled) key3Enabled = Boolean(changes.key3Enabled.newValue);
    if (changes.spaceStopEnabled) spaceStopEnabled = Boolean(changes.spaceStopEnabled.newValue);
    if (changes.keyboardLayout) {
      keyboardLayout = changes.keyboardLayout.newValue === 'us' ? 'us' : 'de';
    }
  });

  function readTypeDelay() {
    return new Promise(resolve => {
      chrome.storage.local.get({ typeDelayMs: DEFAULT_TYPE_DELAY_MS }, settings => {
        const delay = Number(settings.typeDelayMs);
        resolve(Number.isFinite(delay) && delay >= 0 && delay <= 2000
          ? Math.round(delay)
          : DEFAULT_TYPE_DELAY_MS);
      });
    });
  }

  function isVisible(element) {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      element.getClientRects().length > 0;
  }

  function readLessonText() {
    const nodes = [...document.querySelectorAll('.tf-aktuell, .tf-rest')]
      .filter(isVisible);

    const outerNodes = nodes.filter(node =>
      !nodes.some(other => other !== node && other.contains(node))
    );

    const enterMarker = '\uE000';
    const text = outerNodes.map(node => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('.tf-umbruch, br').forEach(marker => {
        marker.replaceWith(enterMarker);
      });
      return copy.textContent || '';
    }).join('');

    return text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(new RegExp(' *' + enterMarker + ' *', 'g'), '\n');
  }

  function readProgress() {
    const progress = document.querySelector('.tf-lauf[role="progressbar"]');
    if (!progress || !isVisible(progress)) return null;

    const current = Number(progress.getAttribute('aria-valuenow'));
    const maximum = Number(progress.getAttribute('aria-valuemax'));
    if (!Number.isInteger(current) || !Number.isInteger(maximum) ||
        current < 1 || maximum < current) {
      return null;
    }
    return { current, maximum };
  }

  function isEditable(element) {
    if (element instanceof HTMLTextAreaElement) {
      return !element.disabled && !element.readOnly;
    }
    if (element instanceof HTMLInputElement) {
      return !element.disabled && !element.readOnly &&
        !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'reset', 'submit'].includes(element.type);
    }
    return element instanceof HTMLElement && element.isContentEditable;
  }

  function getTypingTarget() {
    const active = document.activeElement;
    if (active && active.isConnected &&
        active !== document.body && active !== document.documentElement) {
      return active;
    }

    const lessonField = document.querySelector('.tf[data-textstreifen]');
    if (lessonField instanceof HTMLElement) {
      lessonField.focus({ preventScroll: true });
      return lessonField;
    }
    return active && active.isConnected ? active : null;
  }

  function insertCharacter(target, character) {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? start;
      target.setRangeText(character, start, end, 'end');
      target.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: character
      }));
      return;
    }

    if (target.isContentEditable) {
      target.focus();
      document.execCommand('insertText', false, character);
      return;
    }

    throw new Error('The focused element is not an editable text field.');
  }

  function dispatchLessonKey(target, character) {
    let code = 'Unidentified';
    let shiftKey = false;
    if (character === '\n') {
      code = 'Enter';
    } else if (character === ' ') {
      code = 'Space';
    } else if (/^[a-z]$/i.test(character)) {
      const lower = character.toLowerCase();
      let codeLetter;
      if (lower === 'z') codeLetter = keyboardLayout === 'de' ? 'Y' : 'Z';
      else if (lower === 'y') codeLetter = keyboardLayout === 'de' ? 'Z' : 'Y';
      else codeLetter = lower.toUpperCase();
      code = 'Key' + codeLetter;
      shiftKey = character !== lower;
    } else if (/^[0-9]$/.test(character)) {
      code = 'Digit' + character;
    } else {
      const map = {
        'ä': { code: 'Quote', shift: false },
        'Ä': { code: 'Quote', shift: true },
        'ö': { code: 'Semicolon', shift: false },
        'Ö': { code: 'Semicolon', shift: true },
        'ü': { code: 'BracketLeft', shift: false },
        'Ü': { code: 'BracketLeft', shift: true },
        'ß': { code: 'Minus', shift: false },
        'ẞ': { code: 'Minus', shift: true },
        ',': { code: 'Comma', shift: false },
        ';': { code: 'Comma', shift: true },
        '.': { code: 'Period', shift: false },
        ':': { code: 'Period', shift: true },
        '-': { code: 'Slash', shift: false },
        '_': { code: 'Slash', shift: true },
        '?': { code: 'Minus', shift: true },
        '!': { code: 'Digit1', shift: true },
        '"': { code: 'Digit2', shift: true },
        '§': { code: 'Digit3', shift: true },
        '%': { code: 'Digit5', shift: true },
        '&': { code: 'Digit6', shift: true },
        '/': { code: 'Digit7', shift: true },
        '(': { code: 'Digit8', shift: true },
        ')': { code: 'Digit9', shift: true },
        '=': { code: 'Digit0', shift: true },
        '+': { code: 'BracketRight', shift: false },
        '*': { code: 'BracketRight', shift: true },
        '#': { code: 'Backslash', shift: false },
        '<': { code: 'IntlBackslash', shift: false },
        '>': { code: 'IntlBackslash', shift: true }
      };
      const m = map[character];
      if (m) {
        code = m.code;
        shiftKey = m.shift;
      }
    }

    const key = character === '\n' ? 'Enter' : character;
    const keyCode = character === '\n' ? 13 : character.codePointAt(0);
    const options = {
      key,
      code,
      bubbles: true,
      cancelable: true,
      composed: true,
      shiftKey,
      charCode: keyCode,
      keyCode,
      which: keyCode
    };
    target.dispatchEvent(new KeyboardEvent('keydown', options));
    target.dispatchEvent(new KeyboardEvent('keypress', options));
    target.dispatchEvent(new KeyboardEvent('keyup', options));
  }

  function showStatus(message, isError = false) {
    let status = document.getElementById('digiversum-dom-helper-status');
    if (!status) {
      status = document.createElement('div');
      status.id = 'digiversum-dom-helper-status';
      Object.assign(status.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        maxWidth: '480px',
        padding: '10px 14px',
        borderRadius: '8px',
        color: '#fff',
        background: '#202124',
        boxShadow: '0 2px 12px rgba(0,0,0,.4)',
        font: '14px/1.4 sans-serif'
      });
      document.documentElement.appendChild(status);
    }
    status.textContent = message;
    status.style.border = isError ? '2px solid #d93025' : '2px solid #34a853';
    clearTimeout(status._timer);
    status._timer = setTimeout(() => status.remove(), 3500);
  }

  function logEvent(message, level = 'info') {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const entry = time + ' [' + level.toUpperCase() + '] ' + message;
    console.info('[Digiversum Helper] ' + entry);

    logWriteQueue = logWriteQueue.then(() => new Promise(resolve => {
      chrome.storage.local.get({ activityLog: [] }, settings => {
        const previous = Array.isArray(settings.activityLog) ? settings.activityLog : [];
        chrome.storage.local.set({
          activityLog: [...previous, entry].slice(-MAX_LOG_ENTRIES)
        }, resolve);
      });
    })).catch(error => {
      console.warn('[Digiversum Helper] Could not save activity log.', error);
    });
  }

  function markContinuousKey3Active() {
    try {
      window.sessionStorage.setItem(CONTINUOUS_SESSION_KEY, String(Date.now()));
      return true;
    } catch (error) {
      logEvent('无法保存按 3 的跨页面运行标记：' + error.message, 'warn');
      return false;
    }
  }

  function clearContinuousKey3Active() {
    try {
      window.sessionStorage.removeItem(CONTINUOUS_SESSION_KEY);
    } catch (_) {
      // The session marker is optional if browser storage is unavailable.
    }
  }

  function hasRecentContinuousKey3Session() {
    try {
      const lastActiveAt = Number(window.sessionStorage.getItem(CONTINUOUS_SESSION_KEY));
      if (!Number.isFinite(lastActiveAt) ||
          Date.now() - lastActiveAt > CONTINUOUS_SESSION_TTL_MS) {
        clearContinuousKey3Active();
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function typeCharacters(target, text, typeDelayMs) {
    const useTextField = isEditable(target);
    for (const character of text) {
      if (stopRequested) throw new Error('Automation stopped.');
      if (!target.isConnected) {
        throw new Error('The destination page is no longer available.');
      }
      if (useTextField && isEditable(target)) {
        insertCharacter(target, character);
      } else {
        dispatchLessonKey(target, character);
      }
      if (typeDelayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, typeDelayMs));
      }
    }
  }

  async function waitForNextPart(currentPart) {
    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const progress = readProgress();
      if (progress && progress.current > currentPart) return progress;
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  function readResultState() {
    const resultButtons = document.querySelector('.tf-ergebnis-knoepfe');
    if (!resultButtons || !isVisible(resultButtons)) return null;

    const difficult = document.querySelector('p.tf-schwierig');
    if (difficult && isVisible(difficult)) {
      return { kind: 'retry' };
    }

    const results = document.querySelector('dl.tf-ergebnis-werte');
    if (!results || !isVisible(results)) return null;

    const accuracyRow = [...results.children].find(row => {
      const label = row.querySelector(':scope > dt');
      return label && label.textContent.trim() === 'Genauigkeit';
    });
    const valueElement = accuracyRow && accuracyRow.querySelector(':scope > dd .tf-wert');
    const match = valueElement && valueElement.textContent.match(/(\d+(?:[.,]\d+)?)\s*%/);
    if (!match) return { kind: 'unreadable' };

    return {
      kind: Number(match[1].replace(',', '.')) === 100 ? 'success' : 'not-perfect',
      accuracy: Number(match[1].replace(',', '.'))
    };
  }

  async function waitForResultState() {
    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const result = readResultState();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  function clickResultButton(expectedText) {
    const resultButtons = document.querySelector('.tf-ergebnis-knoepfe');
    if (!resultButtons || !isVisible(resultButtons)) return false;

    const buttons = [...resultButtons.querySelectorAll('button')];
    let button = buttons.find(candidate =>
      !candidate.disabled &&
      candidate.getAttribute('aria-disabled') !== 'true' &&
      candidate.textContent.replace(/\s+/g, ' ').trim() === expectedText
    );
    if (!button && expectedText === 'Weiter') {
      button = buttons.find(candidate =>
        !candidate.disabled &&
        candidate.getAttribute('aria-disabled') !== 'true' &&
        candidate.classList.contains('primary')
      );
    }
    if (!button) return false;

    button.focus({ preventScroll: true });
    button.click();
    logEvent('已点击结算按钮：' + expectedText);
    return true;
  }

  function findSelfPracticeButton() {
    const showCard = document.querySelector('.ef-karte[data-phase="zeigen"]');
    if (!showCard) return null;
    return [...showCard.querySelectorAll('button')].find(candidate =>
      candidate.textContent.replace(/\s+/g, ' ').trim() === 'Selbst probieren'
    ) || null;
  }

  async function waitForSelfPracticePhaseChange(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      if (!document.querySelector('.ef-karte[data-phase="zeigen"]')) {
        return true;
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return !document.querySelector('.ef-karte[data-phase="zeigen"]');
  }

  function readEfPracticeState() {
    const card = document.querySelector('.ef-karte');
    if (!card) return null;

    const counterText = card.querySelector('.ef-runden')?.textContent
      .replace(/\s+/g, ' ')
      .trim() || '';
    const counterMatch = counterText.match(/(\d+)\s*von\s*(\d+)/i);
    const points = [...card.querySelectorAll('.ef-punkt')];
    const activePoint = points.findIndex(point => point.dataset.status === 'jetzt');
    const sequenceKeys = [...card.querySelectorAll('.ef-folge .ef-kasten')];
    const activeTokenIndex = sequenceKeys.findIndex(key => key.dataset.status === 'jetzt');
    const activeToken = activeTokenIndex >= 0 ? sequenceKeys[activeTokenIndex] : null;
    const targetSymbol = card.querySelector('.ef-kappe')?.textContent.trim() || '';
    const symbol = activeToken?.textContent.replace(/\s+/g, ' ').trim() ||
      (card.dataset.phase === 'nachmachen' ? '' : targetSymbol);

    return {
      card,
      phase: card.dataset.phase || '',
      step: document.querySelector('.ef-zaehler')?.textContent.replace(/\s+/g, ' ').trim() || '',
      symbol,
      targetSymbol,
      activeTokenIndex,
      sequenceLength: sequenceKeys.length,
      round: counterMatch ? Number(counterMatch[1]) : null,
      total: counterMatch ? Number(counterMatch[2]) : null,
      activePoint,
      errorText: card.querySelector('.ef-falsch')?.textContent.trim() || ''
    };
  }

  function findPracticeKeyMapping(symbol, targetSymbol) {
    const keys = [...document.querySelectorAll('.kb-pult .kb-taste')];
    let targetKey = null;
    let matchedLabel = null;
    for (const key of keys) {
      const label = [...key.querySelectorAll('.kb-haupt, .kb-altgr, .kb-oben')]
        .find(candidate => {
          const text = candidate.textContent.replace(/\s+/g, ' ').trim();
          return text === symbol || text.toLocaleLowerCase() === symbol.toLocaleLowerCase();
        });
      if (label) {
        targetKey = key;
        matchedLabel = label;
        break;
      }
    }
    if (!targetKey || !matchedLabel) return null;

    const keyId = targetKey.getAttribute('data-taste-id') || '';
    const specialCodes = {
      '^': 'Backquote',
      'ß': 'Minus',
      '´': 'Equal',
      'ü': 'BracketLeft',
      '+': 'BracketRight',
      '#': 'Backslash',
      '<': 'IntlBackslash',
      ',': 'Comma',
      '.': 'Period',
      '-': 'Slash',
      'ö': 'Semicolon',
      'ä': 'Quote'
    };
    let code = '';
    if (/^[a-z]$/i.test(keyId)) {
      code = 'Key' + keyId.toUpperCase();
    } else if (/^[0-9]$/.test(keyId)) {
      code = 'Digit' + keyId;
    } else {
      code = specialCodes[keyId] || '';
    }
    if (!code) return null;

    const physicalKeyCodes = {
      Backquote: 192,
      Minus: 189,
      Equal: 187,
      BracketLeft: 219,
      BracketRight: 221,
      Backslash: 220,
      IntlBackslash: 226,
      Comma: 188,
      Period: 190,
      Slash: 191,
      Semicolon: 186,
      Quote: 222
    };
    let physicalKeyCode = physicalKeyCodes[code] || 0;
    if (/^Key[A-Z]$/.test(code)) physicalKeyCode = code.charCodeAt(3);
    if (/^Digit[0-9]$/.test(code)) physicalKeyCode = 48 + Number(keyId);

    const hint = [
      document.querySelector('.ef-karte .ef-satz')?.textContent || '',
      document.querySelector('.kb-pult-hinweis')?.textContent || ''
    ].join(' ');
    const shiftKey = matchedLabel.classList.contains('kb-oben') ||
      (symbol === targetSymbol && /(?:Umschalt|Shift)/i.test(hint));
    const altGraph = matchedLabel.classList.contains('kb-altgr');

    return {
      symbol,
      code,
      physicalKeyCode,
      shiftKey,
      altGraph,
      keyId
    };
  }

  function dispatchPracticeCharacter(target, mapping) {
    const baseOptions = {
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: mapping.altGraph,
      altKey: mapping.altGraph,
      shiftKey: mapping.shiftKey
    };

    if (mapping.altGraph) {
      target.dispatchEvent(new KeyboardEvent('keydown', {
        ...baseOptions,
        key: 'AltGraph',
        code: 'AltRight',
        location: 2,
        keyCode: 18,
        which: 18
      }));
    }
    if (mapping.shiftKey) {
      target.dispatchEvent(new KeyboardEvent('keydown', {
        ...baseOptions,
        key: 'Shift',
        code: 'ShiftLeft',
        location: 1,
        keyCode: 16,
        which: 16
      }));
    }

    target.dispatchEvent(new KeyboardEvent('keydown', {
      ...baseOptions,
      key: mapping.symbol,
      code: mapping.code,
      charCode: 0,
      keyCode: mapping.physicalKeyCode,
      which: mapping.physicalKeyCode
    }));
    target.dispatchEvent(new KeyboardEvent('keypress', {
      ...baseOptions,
      key: mapping.symbol,
      code: mapping.code,
      charCode: mapping.symbol.codePointAt(0),
      keyCode: mapping.symbol.codePointAt(0),
      which: mapping.symbol.codePointAt(0)
    }));
    target.dispatchEvent(new KeyboardEvent('keyup', {
      ...baseOptions,
      key: mapping.symbol,
      code: mapping.code,
      charCode: 0,
      keyCode: mapping.physicalKeyCode,
      which: mapping.physicalKeyCode
    }));
    if (mapping.shiftKey) {
      target.dispatchEvent(new KeyboardEvent('keyup', {
        ...baseOptions,
        key: 'Shift',
        code: 'ShiftLeft',
        location: 1,
        keyCode: 16,
        which: 16,
        shiftKey: false
      }));
    }
    if (mapping.altGraph) {
      target.dispatchEvent(new KeyboardEvent('keyup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'AltGraph',
        code: 'AltRight',
        location: 2,
        keyCode: 18,
        which: 18
      }));
    }
  }

  async function waitForEfPracticeChange(previousState) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const state = readEfPracticeState();
      if (!state) return { kind: 'gone' };
      if (state.errorText && state.errorText !== previousState.errorText) {
        return { kind: 'error', state };
      }
      if (state.phase !== previousState.phase ||
          state.step !== previousState.step ||
          state.symbol !== previousState.symbol ||
          state.activeTokenIndex !== previousState.activeTokenIndex ||
          state.round !== previousState.round ||
          state.activePoint !== previousState.activePoint) {
        return { kind: 'changed', state };
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  function findEfContinueButton() {
    const footer = document.querySelector('.ef-karte .ef-fuss');
    if (!footer || !isVisible(footer)) return null;
    const button = [...footer.querySelectorAll('button')].find(candidate =>
      ['Weiter', 'Lektion starten'].includes(
        candidate.textContent.replace(/\s+/g, ' ').trim()
      ) &&
      !candidate.disabled &&
      candidate.getAttribute('aria-disabled') !== 'true'
    ) || null;
    if (!button) return null;
    return {
      button,
      label: button.textContent.replace(/\s+/g, ' ').trim()
    };
  }

  async function waitForEfAdvance(previousState) {
    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const state = readEfPracticeState();
      if (state && (state.phase !== previousState.phase ||
          state.step !== previousState.step ||
          state.symbol !== previousState.symbol ||
          state.card !== previousState.card)) {
        return { kind: 'state', state };
      }
      if (!state) {
        const progress = readProgress();
        const text = readLessonText();
        if (progress && text) return { kind: 'lesson', progress, text };
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  async function startSelfPracticeWithinRun() {
    const button = findSelfPracticeButton();
    if (!button) return false;
    button.focus({ preventScroll: true });
    button.click();
    logEvent('已触发 Selbst probieren，等待练习阶段。');

    let enteredPractice = await waitForSelfPracticePhaseChange(1500);
    if (!enteredPractice) {
      logEvent('按钮触发后阶段未变化，尝试页面提示的 Enter 快捷键。', 'warn');
      dispatchLessonKey(document, '\n');
      enteredPractice = await waitForSelfPracticePhaseChange(1500);
    }
    return enteredPractice;
  }

  async function runEfLesson(mode) {
    if (typing) return;
    typing = true;
    stopRequested = false;
    if (mode === 'continue') markContinuousKey3Active();
    let handoff = null;
    let completedSteps = 0;
    let advancedSteps = 0;
    let alreadyComplete = false;
    try {
      logEvent('开始处理新键练习，模式 ' +
        (mode === 'single' ? '1' : mode === 'finish' ? '2' : '3') + '。');
      const completed = new Set();
      let rounds = 0;

      while (rounds < 6) {
        if (stopRequested) throw new Error('Automation stopped.');
        let state = readEfPracticeState();
        if (!state) break;

        if (state.phase === 'zeigen') {
          if (!await startSelfPracticeWithinRun()) {
            throw new Error('Selbst probieren did not enter the practice phase.');
          }
          logEvent('Selbst probieren 已进入练习阶段。');
          state = readEfPracticeState();
          if (!state) break;
        }

        if (state.phase === 'fertig') {
          if (mode === 'single') {
            logEvent('当前 AltGr 符号步骤已经完成；按 3 才会点击 Weiter。', 'warn');
            showStatus('This symbol is already complete. Press 3 to continue.');
            alreadyComplete = true;
            break;
          }

          const continueAction = findEfContinueButton();
          if (!continueAction) {
            throw new Error('The completed new-key step has no available continue button.');
          }
          continueAction.button.focus({ preventScroll: true });
          continueAction.button.click();
          advancedSteps += 1;
          logEvent('新键步骤已完成，按 3 点击“' + continueAction.label + '”（第 ' +
            advancedSteps + ' 次）。');
          const advance = await waitForEfAdvance(state);
          if (!advance) {
            throw new Error(continueAction.label + ' was clicked, but the next page state did not appear.');
          }
          if (advance.kind === 'lesson') {
            logEvent('“' + continueAction.label + '”后已进入普通打字练习。');
            break;
          }
          rounds += 1;
          continue;
        }

        if (state.phase !== 'nachmachen') {
          logEvent('当前 EF 练习阶段为 ' + (state.phase || '未知') + '，等待状态变化。', 'warn');
          await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
          rounds += 1;
          continue;
        }

        const stepKey = state.step + '|' + state.targetSymbol;
        if (completed.has(stepKey)) {
          break;
        }
        if (!state.targetSymbol || !state.round || !state.total) {
          throw new Error('Could not read the new-key target or repetition count.');
        }

        logEvent(state.step + '：练习目标 ' + state.targetSymbol + '，序列当前键 ' + state.symbol +
          '，需要 ' + state.total + ' 轮；当前 ' +
          state.round + '/' + state.total + '。');
        let stepFinished = false;

        while (!stepFinished) {
          if (stopRequested) throw new Error('Automation stopped.');
          state = readEfPracticeState();
          if (!state || state.phase !== 'nachmachen' ||
              state.step + '|' + state.targetSymbol !== stepKey) {
            stepFinished = true;
            break;
          }
          if (state.activeTokenIndex < 0 && state.round >= state.total) {
            stepFinished = true;
            break;
          }
          if (!state.symbol) {
            throw new Error('The active key in the new-key sequence could not be read.');
          }

          const mapping = findPracticeKeyMapping(state.symbol, state.targetSymbol);
          const target = state.card.querySelector('.ef-flaeche');
          if (!mapping || !target) {
            throw new Error('Could not map ' + state.symbol + ' to a keyboard key and modifiers.');
          }
          target.focus({ preventScroll: true });
          dispatchPracticeCharacter(target, mapping);
          const modifierLabel = (mapping.shiftKey ? 'Shift+' : '') +
            (mapping.altGraph ? 'AltGr+' : '') + mapping.keyId;
          logEvent('发送序列键 ' + state.symbol + '（' + modifierLabel + '），目标 ' +
            state.targetSymbol + '，第 ' + state.round + '/' + state.total + ' 轮。');

          const update = await waitForEfPracticeChange(state);
          if (!update) {
            throw new Error('No progress change after ' + modifierLabel + '.');
          }
          if (update.kind === 'error') {
            throw new Error('Page reported a typing error: ' + update.state.errorText);
          }
          if (update.kind === 'gone') {
            stepFinished = true;
            break;
          }
          state = update.state;
          if (state.phase !== 'nachmachen' ||
              state.step + '|' + state.targetSymbol !== stepKey ||
              (state.activeTokenIndex < 0 && state.round >= state.total)) {
            stepFinished = true;
          }
        }

        completed.add(stepKey);
        completedSteps += 1;
        logEvent('新键步骤完成：' + stepKey + '。');
        if (mode === 'single') break;
        rounds += 1;
      }

      const progress = readProgress();
      const text = readLessonText();
      if (mode !== 'single' && progress && text) {
        handoff = {
          mode: mode === 'continue' ? 'continue' : 'finish',
          progress,
          text
        };
        logEvent('新键练习结束，接入普通文本练习 ' +
          progress.current + '/' + progress.maximum + '。');
      } else if (completedSteps > 0 || advancedSteps > 0) {
        logEvent('新键练习完成 ' + completedSteps + ' 个步骤，点击继续按钮 ' + advancedSteps + ' 次。');
        showStatus('Finished ' + completedSteps + ' new-key step(s); continued ' + advancedSteps + ' time(s).');
      } else if (alreadyComplete) {
        // The current symbol was already completed before this shortcut was pressed.
      } else {
        throw new Error('No AltGr practice step was completed.');
      }
    } catch (error) {
      if (stopRequested) {
        logEvent('用户按空格停止新键练习。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('新键练习失败：' + error.message, 'error');
        showStatus(error.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
      if (mode === 'continue' && !handoff) {
        clearContinuousKey3Active();
      }
    }

    if (handoff) {
      void runLesson(handoff.mode, handoff.text, handoff.progress);
    }
  }

  async function activateContinueButton() {
    const findButton = () => {
      const resultButtons = document.querySelector('.tf-ergebnis-knoepfe');
      if (!resultButtons || !isVisible(resultButtons)) return null;

      const buttons = [...resultButtons.querySelectorAll('button')];
      return buttons.find(candidate =>
        candidate.textContent.replace(/\s+/g, ' ').trim() === 'Weiter'
      ) || buttons.find(candidate => candidate.classList.contains('primary'));
    };

    for (let round = 1; round <= 2; round += 1) {
      const startingUrl = location.href;
      const startingButtons = document.querySelector('.tf-ergebnis-knoepfe');
      if (!startingButtons || !isVisible(startingButtons)) {
        logEvent('第 ' + round + ' 轮：没有找到可见的结算按钮区域。', 'warn');
      } else {
        logEvent('Weiter 点击第 ' + round + ' 轮开始，最多点击 3 次。');
      }

      for (let clickNumber = 1; clickNumber <= 3; clickNumber += 1) {
        if (stopRequested) throw new Error('Automation stopped.');
        const button = findButton();
        if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') {
          const currentButtons = [...document.querySelectorAll('.tf-ergebnis-knoepfe button')]
            .map(candidate => {
              const label = candidate.textContent.replace(/\s+/g, ' ').trim() || '(无文字)';
              return label + (candidate.disabled ? ' [disabled]' : '');
            });
          logEvent('第 ' + round + ' 轮第 ' + clickNumber +
            ' 次：Weiter 按钮未找到或不可用；当前结算按钮：' +
            (currentButtons.join(' | ') || '(按钮区域不存在)'), 'warn');
          break;
        }

        button.focus({ preventScroll: true });
        button.click();
        logEvent('第 ' + round + ' 轮：已发送第 ' + clickNumber + '/3 次 Weiter 点击。');
        await new Promise(resolve => setTimeout(resolve, 100));

        if (location.href !== startingUrl ||
            !startingButtons ||
            !startingButtons.isConnected ||
            !isVisible(startingButtons)) {
          logEvent('第 ' + round + ' 轮：页面已离开结算页，停止继续点击。');
          return true;
        }
      }

      const responseDeadline = Date.now() + 1000;
      while (Date.now() < responseDeadline) {
        if (stopRequested) throw new Error('Automation stopped.');
        if (location.href !== startingUrl ||
            !startingButtons ||
            !startingButtons.isConnected ||
            !isVisible(startingButtons)) {
          logEvent('第 ' + round + ' 轮：等待期间检测到页面已切换。');
          return true;
        }
        await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
      }

      logEvent('第 ' + round + ' 轮点击后等待 1 秒，页面没有变化。', 'warn');
    }
    logEvent('两轮 Weiter 点击都没有让页面离开结算页。', 'error');
    return false;
  }

  async function waitForLessonAfterRetry() {
    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const resultButtons = document.querySelector('.tf-ergebnis-knoepfe');
      const resultStillVisible = resultButtons && isVisible(resultButtons);
      const progress = readProgress();
      const text = readLessonText();
      if (!resultStillVisible && progress && text) {
        return { progress, text };
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  async function waitForNextExercise() {
    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      const progress = readProgress();
      const text = readLessonText();
      const resultButtons = document.querySelector('.tf-ergebnis-knoepfe');
      const resultVisible = resultButtons && isVisible(resultButtons);
      if (!resultVisible) {
        const efState = readEfPracticeState();
        if (efState && isVisible(efState.card)) return { kind: 'new-key' };
        if (progress && text) return { kind: 'typing', progress, text };
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }
    return null;
  }

  async function resumeContinuousKey3() {
    if (!hasRecentContinuousKey3Session()) return;
    logEvent('检测到上一页按 3 的连续运行记录，正在等待下一题。');

    const deadline = Date.now() + PART_TRANSITION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (!key3Enabled) {
        clearContinuousKey3Active();
        logEvent('按 3 开关已关闭，取消跨页面自动继续。', 'warn');
        return;
      }
      const efState = readEfPracticeState();
      if (efState && isVisible(efState.card)) {
        logEvent('检测到下一题是新键练习，按 3 接着处理。');
        void runEfLesson('continue');
        return;
      }
      const progress = readProgress();
      const text = readLessonText();
      if (progress && text) {
        logEvent('下一题已加载，按 3 继续自动输入。');
        void runLesson('continue', text, progress);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, PART_POLL_INTERVAL_MS));
    }

    clearContinuousKey3Active();
    logEvent('没有等到下一题，结束跨页面自动运行。', 'error');
    showStatus('The next exercise did not load. Continuous mode stopped.', true);
  }

  async function runLesson(mode, firstText, initialProgress) {
    if (typing) return;
    typing = true;
    stopRequested = false;
    if (mode === 'continue') {
      markContinuousKey3Active();
    }
    let handoffToNewKeyLesson = false;
    try {
      logEvent('开始按 ' + (mode === 'single' ? '1' : mode === 'finish' ? '2' : '3') +
        ' 运行；当前进度 ' + (initialProgress ? initialProgress.current + '/' + initialProgress.maximum : '未知') + '。');
      const typeDelayMs = await readTypeDelay();
      let text = firstText;
      let progress = initialProgress;
      let totalPartsSent = 0;

      while (text) {
        const runAllParts = mode !== 'single';
        let partsSentThisRound = 0;

        while (text) {
          if (stopRequested) throw new Error('Automation stopped.');
          if (mode === 'continue') markContinuousKey3Active();
          const target = getTypingTarget();
          if (!target) {
            throw new Error('Click the Digiversum exercise text first.');
          }

          await typeCharacters(target, text, typeDelayMs);
          partsSentThisRound += 1;
          logEvent('第 ' + partsSentThisRound + ' 段文字已发送（本轮）。');

          if (!runAllParts || !progress || progress.current >= progress.maximum) {
            break;
          }

          const nextProgress = await waitForNextPart(progress.current);
          if (!nextProgress) {
            throw new Error('The next exercise part did not appear. Check that the current part was completed.');
          }

          progress = nextProgress;
          text = readLessonText();
          if (!text) {
            throw new Error('The next exercise part appeared, but its text could not be read.');
          }
        }

        totalPartsSent += partsSentThisRound;
        if (mode === 'single') {
          showStatus('Finished the current exercise part (' + firstText.length + ' characters).');
          break;
        }

        showStatus('Waiting for the exercise result…');
        const result = await waitForResultState();
        if (!result) {
          throw new Error('The exercise result did not appear.');
        }
        logEvent('结算结果已识别：' + result.kind +
          (Number.isFinite(result.accuracy) ? '，准确率 ' + result.accuracy + '%' : '') + '。');
        if (result.kind === 'retry') {
          if (!clickResultButton('Nochmal')) {
            throw new Error('A difficult key was found, but the Nochmal button was not available.');
          }
          showStatus('Difficult keys found. Starting another attempt…');
          const restart = await waitForLessonAfterRetry();
          if (!restart) {
            throw new Error('The exercise did not restart after clicking Nochmal.');
          }
          text = restart.text;
          progress = restart.progress;
          continue;
        }
        if (result.kind === 'unreadable') {
          throw new Error('The Genauigkeit value could not be read from the result page.');
        }
        if (result.kind === 'not-perfect') {
          logEvent('没有找到困难字符提示，准确率未达到 100%，停止自动流程。', 'warn');
          showStatus('Accuracy is ' + result.accuracy + '%. Automation stopped without continuing.');
          break;
        }

        if (mode === 'continue') {
          markContinuousKey3Active();
          if (!await activateContinueButton()) {
            throw new Error('Weiter did not advance after 2 rounds of up to 3 clicks.');
          }
          logEvent('Weiter 已触发，等待下一题加载。');
          const nextExercise = await waitForNextExercise();
          if (!nextExercise) {
            throw new Error('Weiter activated, but the next exercise did not load.');
          }
          if (nextExercise.kind === 'new-key') {
            logEvent('Weiter 后加载了新键练习，移交给按 3 的新键流程。');
            showStatus('New-key practice loaded. Continuing automatically.');
            handoffToNewKeyLesson = true;
            break;
          }
          text = nextExercise.text;
          progress = nextExercise.progress;
          logEvent('下一题进度 ' + progress.current + '/' + progress.maximum + '，自动继续输入。');
          showStatus('Next exercise loaded. Continuing automatically.');
          continue;
        } else {
          showStatus('Accuracy reached 100%. Automation stopped after ' + totalPartsSent + ' part(s).');
        }
        break;
      }
    } catch (error) {
      if (stopRequested) {
        logEvent('用户按空格停止自动运行。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('自动流程报错：' + error.message, 'error');
        showStatus(error.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
      if (mode === 'continue' && !handoffToNewKeyLesson) {
        clearContinuousKey3Active();
      }
    }

    if (handoffToNewKeyLesson) {
      void runEfLesson('continue');
    }
  }

  // ============================================================
  //  Wörterregen 自动玩
  // ============================================================

  const WOERTER_IDLE_TIMEOUT_MS = 15000;
  const WOERTER_SPACE_ROUNDS = 3;
  const WOERTER_SPACE_PER_ROUND = 3;
  const WOERTER_SPACE_GAP_MS = 50;
  const WOERTER_ROUND_WAIT_MS = 1000;

  function isWoerterregenActive() {
    return !!document.querySelector('.sp-flaeche[aria-label*="Wörterregen"]') ||
           !!document.querySelector('.sp-spiel .sp-wort');
  }

  function isWoerterResultScreenVisible() {
    const weiter = document.querySelector('.lv-weiter');
    if (weiter && isVisible(weiter)) return true;
    const karte = document.querySelector('.lv-karte.lv-lage');
    if (karte && isVisible(karte)) return true;
    const feier = document.querySelector('.lv-feier');
    if (feier && isVisible(feier)) return true;
    return false;
  }

  function readWoerterLevelLabel() {
    const titel = document.querySelector('#lv-geschafft-titel');
    if (titel && isVisible(titel)) return titel.textContent.trim();
    const feierTitel = document.querySelector('#lv-feier-titel');
    if (feierTitel && isVisible(feierTitel)) return feierTitel.textContent.trim();
    const level = document.querySelector('.lv-kopf-level .tf-wert');
    return level && isVisible(level) ? level.textContent.trim() : '';
  }

  function ensureWoerterFocus() {
    const flaeche = document.querySelector('.sp-flaeche');
    if (!flaeche) return false;

    if (flaeche.getAttribute('data-fokus') === 'nein') {
      const fokusBtn = document.querySelector('.tf-fokus');
      if (fokusBtn && isVisible(fokusBtn)) {
        fokusBtn.click();
        flaeche.focus({ preventScroll: true });
        return true;
      }
    }
    if (document.activeElement !== flaeche) {
      flaeche.focus({ preventScroll: true });
    }
    return true;
  }

  function readWoerter() {
    const result = [];
    for (const el of document.querySelectorAll('.sp-wort')) {
      const getipptEl = el.querySelector('.sp-wort-getippt');
      const typed = getipptEl ? getipptEl.textContent : '';
      let rest = '';
      for (const child of el.children) {
        if (child !== getipptEl) rest += child.textContent;
      }
      if (!rest) continue;
      const y = parseFloat(el.style.getPropertyValue('--y')) || 0;
      result.push({ el, typed, fullText: typed + rest, remaining: rest, y });
    }
    return result;
  }

  function dispatchWoerterKey(target, character) {
    let code = 'Unidentified';
    let shiftKey = false;
    let legacyKeyCode = 0;
    let legacyCharCode = 0;

    if (character === '\b') {
      code = 'Backspace';
      legacyKeyCode = 8;
    } else if (character === '\n') {
      code = 'Enter';
      legacyKeyCode = 13;
      legacyCharCode = 13;
    } else if (character === ' ') {
      code = 'Space';
      legacyKeyCode = 32;
      legacyCharCode = 32;
    } else if (/^[a-zA-Z]$/.test(character)) {
      const lower = character.toLowerCase();
      let codeLetter;
      if (lower === 'z') codeLetter = keyboardLayout === 'de' ? 'Y' : 'Z';
      else if (lower === 'y') codeLetter = keyboardLayout === 'de' ? 'Z' : 'Y';
      else codeLetter = lower.toUpperCase();
      code = 'Key' + codeLetter;
      shiftKey = character !== lower;
      legacyKeyCode = lower.toUpperCase().charCodeAt(0);
      legacyCharCode = character.charCodeAt(0);
    } else if (/^[0-9]$/.test(character)) {
      code = 'Digit' + character;
      legacyKeyCode = character.charCodeAt(0);
      legacyCharCode = character.charCodeAt(0);
    } else {
      const map = {
        'ä': { code: 'Quote',       keyCode: 222, shift: false },
        'Ä': { code: 'Quote',       keyCode: 222, shift: true  },
        'ö': { code: 'Semicolon',   keyCode: 192, shift: false },
        'Ö': { code: 'Semicolon',   keyCode: 192, shift: true  },
        'ü': { code: 'BracketLeft', keyCode: 219, shift: false },
        'Ü': { code: 'BracketLeft', keyCode: 219, shift: true  },
        'ß': { code: 'Minus',       keyCode: 189, shift: false },
        'ẞ': { code: 'Minus',       keyCode: 189, shift: true  }
      };
      const m = map[character];
      if (m) {
        code = m.code;
        legacyKeyCode = m.keyCode;
        shiftKey = m.shift;
        legacyCharCode = character.charCodeAt(0);
      }
    }

    const keyName = character === '\b' ? 'Backspace' : character === '\n' ? 'Enter' : character;
    const build = type => {
      const evt = new KeyboardEvent(type, {
        key: keyName,
        code,
        bubbles: true,
        cancelable: true,
        composed: true,
        shiftKey,
        keyCode: legacyKeyCode,
        which: legacyKeyCode,
        charCode: type === 'keypress' ? legacyCharCode : 0
      });
      try {
        Object.defineProperty(evt, 'keyCode', { get: () => legacyKeyCode });
        Object.defineProperty(evt, 'which',   { get: () => legacyKeyCode });
        Object.defineProperty(evt, 'charCode', {
          get: () => type === 'keypress' ? legacyCharCode : 0
        });
      } catch (_) { /* 环境不允许重定义时忽略 */ }
      return evt;
    };

    target.dispatchEvent(build('keydown'));
    if (character !== '\b') target.dispatchEvent(build('keypress'));
    target.dispatchEvent(build('keyup'));
  }

  async function waitForWoerterLevelGone(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (stopRequested) throw new Error('Automation stopped.');
      if (!isWoerterResultScreenVisible()) return true;
      const words = readWoerter();
      if (words.length > 0) return true;
      await new Promise(r => setTimeout(r, 60));
    }
    return false;
  }

  async function runWoerterregen() {
    if (typing) return;
    typing = true;
    stopRequested = false;
    try {
      const typeDelayMs = await readTypeDelay();
      logEvent('开始 Wörterregen 自动输入。');
      let noWordSince = Date.now();
      let totalTyped = 0;
      let loopGuard = 0;
      let levelsPassed = 0;

      while (!stopRequested && loopGuard < 100000) {
        loopGuard++;

        if (isWoerterResultScreenVisible()) {
          const levelLabel = readWoerterLevelLabel();
          logEvent('检测到结算页：' + (levelLabel || '未知关卡') + '，只用回车自动继续。');
          showStatus('Level geschafft, 尝试回车继续…');

          let advanced = false;
          for (let round = 1; round <= WOERTER_SPACE_ROUNDS && !stopRequested; round++) {
            for (let i = 0; i < WOERTER_SPACE_PER_ROUND; i++) {
              if (stopRequested) break;
              dispatchWoerterKey(document, '\n');
              await new Promise(r => setTimeout(r, WOERTER_SPACE_GAP_MS));
            }
            logEvent('结算页第 ' + round + '/' + WOERTER_SPACE_ROUNDS +
              ' 轮：已派发 ' + WOERTER_SPACE_PER_ROUND + ' 次回车，等待 1 秒检查。');

            advanced = await waitForWoerterLevelGone(WOERTER_ROUND_WAIT_MS);
            if (advanced) {
              logEvent('第 ' + round + ' 轮回车生效，已进入下一关。');
              break;
            }

            if (round < WOERTER_SPACE_ROUNDS) {
              logEvent('第 ' + round + ' 轮回车后结算页仍在，等待 1 秒后重试。', 'warn');
              await new Promise(r => setTimeout(r, WOERTER_ROUND_WAIT_MS));
            }
          }

          if (advanced) {
            levelsPassed++;
            logEvent('已通过 ' + levelsPassed + ' 关，等待下一关加载。');
            noWordSince = Date.now();
            continue;
          }

          logEvent('结算页按回车 ' + WOERTER_SPACE_ROUNDS + ' 轮（共 ' +
            (WOERTER_SPACE_ROUNDS * WOERTER_SPACE_PER_ROUND) +
            ' 次）后仍无效，停止自动化。', 'error');
          showStatus('结算页无法通过，已停止运行。', true);
          break;
        }

        if (!isWoerterregenActive()) {
          logEvent('Wörterregen 游戏区域已消失，结束。共通过 ' + levelsPassed + ' 关。');
          break;
        }

        ensureWoerterFocus();

        const words = readWoerter();
        if (words.length === 0) {
          if (Date.now() - noWordSince > WOERTER_IDLE_TIMEOUT_MS) {
            logEvent('长时间无词且无结算页，结束。', 'warn');
            break;
          }
          await new Promise(r => setTimeout(r, 80));
          continue;
        }
        noWordSince = Date.now();

        words.sort((a, b) => b.y - a.y);
        const target = words[0];
        logEvent('目标词：' + target.fullText + '（剩余 ' +
          target.remaining.length + ' 字符，y=' + target.y.toFixed(3) + '）');

        let charGuard = 0;
        while (!stopRequested && charGuard < 200) {
          charGuard++;
          const current = readWoerter().find(w => w.el === target.el);
          if (!current || !current.remaining) break;
          const ch = current.remaining[0];
          if (!ch) break;

          ensureWoerterFocus();
          const flaeche = document.querySelector('.sp-flaeche');
          if (!flaeche) break;
          dispatchWoerterKey(flaeche, ch);
          totalTyped++;
          await new Promise(r => setTimeout(r, typeDelayMs));
        }
      }
      logEvent('Wörterregen 结束，共输入 ' + totalTyped + ' 字符，通过 ' + levelsPassed + ' 关。');
      showStatus('Wörterregen：' + totalTyped + ' 字符 / ' + levelsPassed + ' 关');
    } catch (e) {
      if (stopRequested) {
        logEvent('Wörterregen 被用户停止。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('Wörterregen 出错：' + e.message, 'error');
        showStatus(e.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
    }
  }

  // ============================================================
  //  Duell / Rennen 自动玩（对战/竞速打字游戏）
  // ============================================================

  function isDuellActive() {
    return !!document.querySelector('.sp-duell') ||
           !!document.querySelector('.duell-feld') ||
           !!document.querySelector('.sp-rennen');
  }

  function getRaceGameName() {
    const h1 = document.querySelector('.tf-kopf h1');
    const title = h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : '';
    return title || 'Duell';
  }

  function ensureDuellFocus() {
    const tf = document.querySelector('.tf[data-textstreifen]');
    if (!tf) return false;

    if (tf.getAttribute('data-fokus') === 'nein') {
      const fokusBtn = document.querySelector('.tf-fokus');
      if (fokusBtn && isVisible(fokusBtn)) {
        fokusBtn.click();
      }
    }
    if (document.activeElement !== tf) {
      tf.focus({ preventScroll: true });
    }
    return true;
  }

  function readDuellCurrentChar() {
    const aktuell = document.querySelector('.tf-aktuell');
    if (!aktuell) return '';
    const text = aktuell.textContent || '';
    return text.slice(0, 1);
  }

  async function runDuell() {
    if (typing) return;
    typing = true;
    stopRequested = false;
    const gameName = getRaceGameName();
    try {
      const typeDelayMs = await readTypeDelay();
      logEvent('开始 ' + gameName + ' 自动输入。');
      let loopGuard = 0;
      let totalTyped = 0;
      let levelsPassed = 0;
      let idleSince = Date.now();

      while (!stopRequested && loopGuard < 200000) {
        loopGuard++;

        if (isWoerterResultScreenVisible()) {
          const levelLabel = readWoerterLevelLabel();
          logEvent(gameName + ' 结算页：' + (levelLabel || '未知关卡') + '，用回车继续。');

          let advanced = false;
          for (let round = 1; round <= WOERTER_SPACE_ROUNDS && !stopRequested; round++) {
            for (let i = 0; i < WOERTER_SPACE_PER_ROUND; i++) {
              if (stopRequested) break;
              dispatchWoerterKey(document, '\n');
              await new Promise(r => setTimeout(r, WOERTER_SPACE_GAP_MS));
            }
            logEvent(gameName + ' 结算页第 ' + round + '/' + WOERTER_SPACE_ROUNDS +
              ' 轮：已派发 ' + WOERTER_SPACE_PER_ROUND + ' 次回车。');
            advanced = await waitForWoerterLevelGone(WOERTER_ROUND_WAIT_MS);
            if (advanced) {
              logEvent('第 ' + round + ' 轮回车生效。');
              break;
            }
            if (round < WOERTER_SPACE_ROUNDS) {
              await new Promise(r => setTimeout(r, WOERTER_ROUND_WAIT_MS));
            }
          }

          if (advanced) {
            levelsPassed++;
            idleSince = Date.now();
            continue;
          }

          logEvent(gameName + ' 结算页无法通过，停止。', 'error');
          showStatus(gameName + ' 结算页无法通过。', true);
          break;
        }

        if (!isDuellActive()) {
          logEvent(gameName + ' 页面消失，共通过 ' + levelsPassed + ' 局。');
          break;
        }

        ensureDuellFocus();

        const target = document.querySelector('.tf[data-textstreifen]');
        if (!target) break;

        const ch = readDuellCurrentChar();
        if (!ch) {
          if (Date.now() - idleSince > 15000) {
            logEvent('15 秒无字符，结束。', 'warn');
            break;
          }
          await new Promise(r => setTimeout(r, 100));
          continue;
        }

        idleSince = Date.now();
        dispatchLessonKey(target, ch);
        totalTyped++;

        const effDelay = Math.max(typeDelayMs, 15);
        await new Promise(r => setTimeout(r, effDelay));
      }

      logEvent(gameName + ' 结束，共输入 ' + totalTyped + ' 字符，通过 ' + levelsPassed + ' 局。');
      showStatus(gameName + '：' + totalTyped + ' 字符 / ' + levelsPassed + ' 局');
    } catch (e) {
      if (stopRequested) {
        logEvent(gameName + ' 被停止。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent(gameName + ' 出错：' + e.message, 'error');
        showStatus(e.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
    }
  }

  // ============================================================
  //  Tresor knacken 自动玩（记忆序列 / Simon-Says）
  // ============================================================

  function isTresorActive() {
    return !!document.querySelector('.sp-flaeche[aria-label*="Tresor knacken"]') ||
           !!document.querySelector('.tr-tresor');
  }

  function ensureTresorFocus() {
    const flaeche = document.querySelector('.sp-flaeche');
    if (!flaeche) return false;

    if (flaeche.getAttribute('data-fokus') === 'nein') {
      const fokusBtn = document.querySelector('.tf-fokus');
      if (fokusBtn && isVisible(fokusBtn)) {
        fokusBtn.click();
      }
    }
    if (document.activeElement !== flaeche) {
      flaeche.focus({ preventScroll: true });
    }
    return true;
  }

  function readTresorStatus() {
    const status = document.querySelector('.tr-status');
    return status ? status.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  async function runTresor() {
    if (typing) return;
    typing = true;
    stopRequested = false;
    let pollTimer = null;
    try {
      const typeDelayMs = await readTypeDelay();
      logEvent('开始 Tresor knacken 自动玩。');

      const kappenSel = '.tr-folge .tr-kappe';
      let sequence = [];
      let lastSnapshot = [];
      let lastStatus = '';
      let idleLoops = 0;
      let boxesPassed = 0;
      let replayAttempted = false;

      const snap = () => {
        const arr = [];
        for (const el of document.querySelectorAll(kappenSel)) {
          arr.push((el.getAttribute('data-z') || '') + '|' +
            (el.className || '') + '|' + el.textContent.trim());
        }
        return arr;
      };

      lastSnapshot = snap();

      const pollKappen = () => {
        const kappen = [...document.querySelectorAll(kappenSel)];
        for (let i = 0; i < kappen.length; i++) {
          const el = kappen[i];
          const dataZ = el.getAttribute('data-z') || '';
          const cls = el.className || '';
          const text = el.textContent.trim();
          const sig = dataZ + '|' + cls + '|' + text;
          if (sig === (lastSnapshot[i] || '')) continue;

          const prevZ = (lastSnapshot[i] || '').split('|')[0];
          if (dataZ === 'an' && prevZ !== 'an') {
            sequence.push({ index: i, text });
            logEvent('k' + (i + 1) + ' 亮起：t=' + text);
          }
          lastSnapshot[i] = sig;
        }
      };

      pollTimer = setInterval(pollKappen, 50);

      let loopGuard = 0;
      while (!stopRequested && loopGuard < 10000) {
        loopGuard++;

        if (isWoerterResultScreenVisible()) {
          logEvent('Tresor 结算页，回车继续。');
          for (let round = 1; round <= WOERTER_SPACE_ROUNDS && !stopRequested; round++) {
            for (let i = 0; i < WOERTER_SPACE_PER_ROUND; i++) {
              if (stopRequested) break;
              dispatchWoerterKey(document, '\n');
              await new Promise(r => setTimeout(r, WOERTER_SPACE_GAP_MS));
            }
            if (await waitForWoerterLevelGone(WOERTER_ROUND_WAIT_MS)) break;
            if (round < WOERTER_SPACE_ROUNDS) {
              await new Promise(r => setTimeout(r, WOERTER_ROUND_WAIT_MS));
            }
          }
          continue;
        }

        if (!isTresorActive()) {
          logEvent('Tresor 页面消失，共破解 ' + boxesPassed + ' 个。');
          break;
        }

        ensureTresorFocus();

        const anyFalsch = [...document.querySelectorAll(kappenSel)].some(
          el => el.getAttribute('data-z') === 'falsch'
        );
        if (anyFalsch) {
          logEvent('检测到 falsch（按错），停止自动化。', 'error');
          showStatus('Tresor 按错，已停止。', true);
          break;
        }

        const status = readTresorStatus();
        if (status !== lastStatus) {
          logEvent('Tresor 状态：' + status);
          lastStatus = status;
          idleLoops = 0;
          replayAttempted = false;
        } else {
          idleLoops++;
        }

        if (/bereit/i.test(status)) {
          sequence = [];
          replayAttempted = false;
          lastSnapshot = snap();
          const flaeche = document.querySelector('.sp-flaeche') || document;
          dispatchWoerterKey(flaeche, ' ');
          logEvent('按空格开始新序列。');
          await new Promise(r => setTimeout(r, 400));
          continue;
        }

        if (/jetzt blind/i.test(status)) {
          if (sequence.length === 0) {
            if (idleLoops > 30) {
              logEvent('序列为空（启动时机可能不对），退出。', 'warn');
              break;
            }
            await new Promise(r => setTimeout(r, 200));
            continue;
          }
          if (replayAttempted) {
            await new Promise(r => setTimeout(r, 300));
            continue;
          }
          replayAttempted = true;

          const seq = sequence.slice();
          sequence = [];
          logEvent('重放序列（' + seq.length + ' 项）：' +
            seq.map(ev => 'k' + (ev.index + 1) + '(' + ev.text + ')').join(' → '));

          const hasText = seq.every(ev => ev.text && ev.text.length === 1);
          const delay = Math.max(80, typeDelayMs || 120);
          logEvent('重放模式：' + (hasText ? '按显示的字符' : '1/2/3 位置') +
            '，间隔 ' + delay + 'ms');

          const flaeche = document.querySelector('.sp-flaeche') || document;
          for (const ev of seq) {
            if (stopRequested) break;
            const key = hasText ? ev.text : String(ev.index + 1);
            logEvent('发送 ' + JSON.stringify(key));
            dispatchWoerterKey(flaeche, key);
            await new Promise(r => setTimeout(r, delay));

            const nowFalsch = [...document.querySelectorAll(kappenSel)].some(
              el => el.getAttribute('data-z') === 'falsch'
            );
            if (nowFalsch) {
              logEvent('按键 ' + JSON.stringify(key) + ' 后出现 falsch，停止。', 'error');
              break;
            }
          }

          await new Promise(r => setTimeout(r, 1500));
          continue;
        }

        if (/knack|geschafft/i.test(status)) {
          boxesPassed++;
          sequence = [];
          replayAttempted = false;
          logEvent('保险箱破解！共 ' + boxesPassed + ' 个。');
          await new Promise(r => setTimeout(r, 800));
          continue;
        }

        if (/alarm|fehler/i.test(status)) {
          logEvent('警报/错误！', 'error');
          showStatus('Tresor 警报。', true);
          break;
        }

        if (idleLoops > 100) {
          logEvent('状态长时间无变化，退出。', 'warn');
          break;
        }

        await new Promise(r => setTimeout(r, 150));
      }

      logEvent('Tresor 结束，共破解 ' + boxesPassed + ' 个。');
      showStatus('Tresor：' + boxesPassed + ' 个保险箱');
    } catch (e) {
      if (stopRequested) {
        logEvent('Tresor 被停止。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('Tresor 出错：' + e.message, 'error');
        showStatus(e.message, true);
      }
    } finally {
      if (pollTimer) clearInterval(pollTimer);
      typing = false;
      stopRequested = false;
    }
  }

  // ============================================================
  //  Blitzwissen 自动玩（本地词库 + 奥地利菜专库 + 括号过滤 + 维基兜底）
  // ============================================================

  const BLITZWISSEN_WORDS = {
    schwimmbad: [
      'Becken','Sprungturm','Rutsche','Liegewiese','Umkleide','Schwimmbrille','Badekappe','Schwimmflügel','Duschen','Kiosk','Pommes','Eis','Handtuch','Badeanzug','Sprungbrett','Kassa','Schließfach','Wasserball','Luftmatratze','Schwimmreifen','Chlor','Sauna','Whirlpool','Wellenbad','Planschbecken','Kinderbecken','Fliesen','Sonnenschirm','Bademeister','Wasserrutsche','Startblock','Schwimmweste','Kälte','Bahnen','Schwimmkurs'
    ],
    musikstile: [
      'Jazz','Rock','Pop','Blues','Soul','Techno','Klassik','Oper','Walzer','Polka','Reggae','Punk','Metal','Folk','Schlager','Hiphop','Country','Funk','Disco','House','Swing','Chanson','Tango','Salsa','Samba','Rap','Dubstep','Ska','Gospel','Musical','Operette'
    ],
    filmgenres: [
      'Krimi','Komödie','Western','Drama','Thriller','Horror','Musical','Märchen','Doku','Action','Abenteuer','Fantasy','Trickfilm','Animationsfilm','Liebesfilm','Kriegsfilm','Historienfilm','Science-Fiction','Sportfilm','Familienfilm','Mystery','Satire','Groteske','Parodie','Biopic','Kinderfilm'
    ],
    werkzeuge: [
      'Hammer','Zange','Schraubenzieher','Säge','Bohrer','Feile','Meißel','Hobel','Schraubenschlüssel','Wasserwaage','Maßband','Axt','Beil','Leiter','Schere','Pinsel','Schleifpapier','Akkuschrauber','Kneifzange','Lötkolben','Nagel','Schraube','Dübel','Spachtel','Pinzette','Rohrzange','Sägeblatt','Stemmeisen','Fuchsschwanz'
    ],
    schulsachen: [
      'Heft','Stift','Lineal','Radiergummi','Tafel','Kreide','Rucksack','Mäppchen','Schere','Kleber','Zirkel','Buch','Atlas','Füller','Filzstift','Taschenrechner','Block','Ordner','Schultasche','Bleistift','Anspitzer','Kugelschreiber','Klebestift','Notizbuch','Hefter','Pinsel','Wasserfarbe','Malblock','Federmäppchen'
    ],
    gewuerze: [
      'Salz','Pfeffer','Zimt','Paprika','Curry','Kümmel','Oregano','Thymian','Basilikum','Majoran','Vanille','Ingwer','Muskat','Lorbeer','Nelke','Kurkuma','Chili','Anis','Dill','Rosmarin','Safran','Wacholder','Koriander','Estragon','Piment','Kardamom','Senf','Sesam','Mohn','Fenchel','Sumach'
    ],
    backwaren: [
      'Brot','Semmel','Brezel','Croissant','Strudel','Krapfen','Kipferl','Zopf','Baguette','Fladen','Weckerl','Striezel','Kuchen','Torte','Muffin','Keks','Plunder','Gugelhupf','Ciabatta','Bagel','Laugenstange','Stollen','Berliner','Donut','Brioche','Focaccia','Pretzel','Fougasse'
    ],
    kaesesorten: [
      'Emmentaler','Gouda','Edamer','Brie','Camembert','Parmesan','Mozzarella','Feta','Bergkäse','Tilsiter','Harzer','Limburger','Gorgonzola','Romadur','Butterkäse','Cheddar','Ricotta','Mascarpone','Raclette','Bergkäse','Appenzeller','Tête','Provolone','Halloumi','Roquefort','Manchego','Pecorino'
    ],
    fische: [
      'Forelle','Hecht','Karpfen','Barsch','Aal','Lachs','Hering','Makrele','Thunfisch','Zander','Saibling','Scholle','Seezunge','Dorsch','Sardine','Sardelle','Stör','Wels','Schleie','Brasse','Rotauge','Döbel','Kabeljau','Tintenfisch','Stint','Renke','Äsche','Lachsforelle','Goldfisch','Piranha','Hai','Rochen','Hummer','Krabbe'
    ],
    fluesse: [
      'Donau','Rhein','Elbe','Oder','Weser','Isar','Inn','Mosel','Main','Ems','Save','Drau','Mur','Enns','Traun','Ill','Salzach','Ruhr','Neckar','Spree','Havel','Saale','Lech','Nil','Amazonas','Mississippi','Ganges','Themse','Seine','Loire','Rhône','Po','Tiber','Ebro','Tejo','Wolga','Dnepr','Don','Jangtse','Mekong','Indus','Euphrat','Tigris','Niger','Kongo','Sambesi','Orinoco','Yukon','Hudson','Missouri'
    ],
    berge: [
      'Zugspitze','Großglockner','Watzmann','Matterhorn','Eiger','Mönch','Jungfrau','Dachstein','Ortler','Triglav','Olymp','Everest','Kilimandscharo','Ararat','Ätna','Vesuv','Hochkönig','Mont','Blanc','Elbrus','Aconcagua','Kasbek','Montblanc','Schneeberg','Schöckl','Hochschwab','Wetterstein','Karwendel','Glockner','Nanga','Parbat','Kanchenjunga'
    ],
    meere: [
      'Atlantik','Pazifik','Indik','Arktik','Nordsee','Ostsee','Mittelmeer','Schwarzes','Meer','Karibik','Adria','Ägäis','Ozean','Roter','Meer','Kaspisches','Meer','Baltikum','Sargasso','Tasmansee','Ostchinesisch','Golf','Bucht','Fjord','Ärmelkanal'
    ],
    sportgeraete: [
      'Ball','Schläger','Netz','Hantel','Reck','Barren','Stange','Matte','Pferd','Ringe','Seil','Trampolin','Schwebebalken','Puck','Stock','Tor','Helm','Ski','Hürde','Speer','Diskus','Kugel','Keule','Degen','Bogen','Pfeil','Gewicht','Schaukel','Kette','Bank','Schwimmflosse'
    ],
    brettspiele: [
      'Schach','Dame','Mensch','Monopoly','Memory','Domino','Mühle','Halma','Quartett','Scrabble','Uno','Poker','Skat','Bridge','Canasta','Schnapsen','Tarock','Backgammon','Kniffel','Risiko','Puzzle','Würfel','Karten','Kreisel','Jenga','Activity','Pictionary','Stadt','Land','Fluss','Wer','wird','Millionär','Ludo','Halma'
    ],
    schiffe: [
      'Fähre','Kutter','Segelschiff','Frachter','Tanker','Kreuzer','Dampfer','Ruderboot','Floß','Kanu','Kajak','Schlepper','Yacht','Katamaran','Fregatte','Zerstörer','Korvette','Galeere','Schoner','Ozeanriese','U-Boot','Schiffe','Barke','Schaluppe','Kahn','Gondel','Jolle','Trawler','Containerschiff','Segelboot'
    ],
    automarken: [
      'Audi','BMW','Opel','Ford','Fiat','Skoda','Seat','Volvo','Toyota','Honda','Mazda','Renault','Peugeot','Citroen','Mercedes','Porsche','Tesla','Kia','Hyundai','Dacia','Lada','Mini','Jeep','Subaru','Suzuki','Nissan','Mitsubishi','Lexus','Jaguar','Saab','Alfa','Lancia','Dodge','Chevrolet','Cadillac','Ferrari','Lamborghini','Bugatti','Maserati'
    ],
    planeten: [
      'Merkur','Venus','Erde','Mars','Jupiter','Saturn','Uranus','Neptun','Pluto','Mond','Sonne','Ceres','Eris','Titan','Phobos','Deimos','Europa','Ganymed','Kallisto','Io','Charon','Komet','Asteroid','Meteor','Sterne','Galaxie','Nebel'
    ],
    kontinente: [
      'Europa','Asien','Afrika','Amerika','Australien','Antarktis','Ozeanien','Nordamerika','Südamerika','Eurasien','Afrikanisch','Arktis','Kontinent','Erdteil','Grönland','Madagaskar','Neuguinea','Tasmanien'
    ],
    edelsteine: [
      'Diamant','Rubin','Saphir','Smaragd','Perle','Opal','Topas','Amethyst','Turmalin','Achat','Jade','Karneol','Onyx','Granat','Aquamarin','Bernstein','Koralle','Malachit','Lapislazuli','Türkis','Citrin','Jaspis','Obsidian','Moosachat','Rosenquarz','Zirkon','Tigerauge','Chalzedon','Peridot'
    ],
    sprachen: [
      'Deutsch','Englisch','Französisch','Spanisch','Italienisch','Russisch','Chinesisch','Japanisch','Arabisch','Türkisch','Griechisch','Latein','Portugiesisch','Niederländisch','Schwedisch','Polnisch','Ungarisch','Tschechisch','Hindi','Koreanisch','Suaheli','Dänisch','Norwegisch','Finnisch','Kroatisch','Serbisch','Bulgarisch','Rumänisch','Hebräisch','Persisch','Thai','Vietnamesisch'
    ],
    winter: [
      'Ski','Schi','Schlitten','Schneemann','Schneeball','Schneeflocke','Schnee','Eis',
      'Eiszapfen','Piste','Lift','Iglu','Glühwein','Mütze','Schal','Handschuhe','Stiefel',
      'Winterjacke','Skibrille','Helm','Stöcke','Snowboard','Skifahren','Snowboarden',
      'Rodeln','Rodelbahn','Bobfahren','Skispringen','Langlauf','Biathlon','Curling',
      'Eishockey','Eiskunstlauf','Schlittschuh','Schneeschuh','Gletscher','Freeride',
      'Funpark','Skipass','Skilift','Kufe','Kälte','Frost','Glatteis','Winterreifen',
      'Thermoskanne','Kamin','Ofen','Eisbahn','Schneeschaufel','Skihütte','Almhütte',
      'Heizung','Decke','Tee','Kakao','Punsch','Lebkuchen'
    ],
    eissorten: [
      'Vanille','Schokolade','Schoko','Erdbeere','Zitrone','Stracciatella','Pistazie',
      'Haselnuss','Nougat','Karamell','Mango','Kaffee','Mokka','Minze','Himbeere',
      'Joghurt','Banane','Kirsche','Nuss','Tiramisu','Zimt','Maracuja','Waldmeister',
      'Cookies','Keks','Sahne','Malaga','Mandel','Walnuss','Brombeere','Heidelbeere',
      'Apfel','Birne','Orange','Krokant','Marzipan','Rum','Lakritz','Honig','Sorbet',
      'Frucht','Pfirsich','Kokos','Aprikose','Mascarpone','Snickers','Toffee'
    ],
    haushaltsgeraete: [
      'Herd','Ofen','Backofen','Mixer','Toaster','Föhn','Radio','Lampe','Fernseher',
      'Kühlschrank','Gefrierschrank','Mikrowelle','Waschmaschine','Trockner',
      'Geschirrspüler','Staubsauger','Bügeleisen','Wasserkocher','Kaffeemaschine',
      'Ventilator','Dunstabzug','Pürierstab','Küchenmaschine','Waage','Wecker'
    ],
    oesterreichische_speisen: [
      'Schnitzel','Wiener','Tafelspitz','Gulasch','Rindsgulasch','Erdäpfelgulasch',
      'Kaiserschmarrn','Schmarren','Apfelstrudel','Topfenstrudel','Millirahmstrudel',
      'Germknödel','Semmelknödel','Leberknödel','Grießnockerl','Grießnockerlsuppe',
      'Käsespätzle','Spätzle','Kasspatzen','Kasnudeln','Kärntner','Brettljause',
      'Jause','Liptauer','Powidltascherl','Palatschinken','Buchteln','Marillenknödel',
      'Topfenknödel','Zwetschkenknödel','Mohnnudeln','Sterz','Tirschen','Brenntar',
      'Bauernkrapfen','Krapfen','Faschingskrapfen','Punschkrapfen','Sachertorte',
      'Linzer','Linzertorte','Esterházytorte','Salzburger','Nockerl','Schlutzkrapfen',
      'Grösti','Erdäpfelsalat','Kartoffelsalat','Erdäpfelpuffer','Krautsalat',
      'Rotkraut','Blaukraut','Selchfleisch','Geselchtes','Speck','Grammelschmalz',
      'Griebenschmalz','Leberkäse','Käsekrainer','Frankfurter','Burenwurst',
      'Debreziner','Waldviertler','Bratwurst','Backhendl','Hendl','Huhn',
      'Forelle','Saibling','Karpfen','Zander','Kren','Senf','Kürbiskernöl',
      'Kernöl','Frittaten','Frittatensuppe','Leberknödelsuppe','Rindsuppe',
      'Gemüsesuppe','Kürbiskernsuppe','Knoblauchsuppe','Spargel','Spargelsuppe',
      'Erbsensuppe','Bohnensuppe','Linsensuppe','Kartoffelsuppe','Gulaschsuppe',
      'Bohnensalat','Erbsensalat','Gurkensalat','Paradeiser','Erdäpfel','Kartoffel',
      'Kraut','Semmel','Weckerl','Laibchen','Stangerl','Salzstangerl','Kornspitz',
      'Brot','Baguette','Toast','Gugelhupf','Reindling','Striezel','Brioche',
      'Kipferl','Vanillekipferl','Linzer Augen','Spitzbuben','Husarenkrapfen',
      'Mürbchen','Biskuit','Schaumrolle','Schneeballen','Strauben','Kiachln',
      'Zelten','Pofesen','Germteig','Milchrahmstrudel','Kaiserspitz','Kaiserschmarren',
      'Marillenpalatschinken','Topfenpalatschinken','Mohnpalatschinken','Grieß-Palatschinken'
    ],
    insekten: [
      'Biene','Wespe','Hornisse','Hummel','Ameise','Fliege','Mücke','Bremse',
      'Käfer','Marienkäfer','Maikäfer','Hirschkäfer','Mistkäfer','Laufkäfer',
      'Borkenkäfer','Rüsselkäfer','Blattkäfer','Schmetterling','Falter','Raupe',
      'Libelle','Heuschrecke','Grille','Zikade','Ohrwurm','Schabe','Kakerlake',
      'Termite','Laus','Floh','Wanze','Bettwanze','Feuerwanze','Wasserläufer',
      'Rückenschwimmer','Taumelkäfer','Schwimmkäfer','Skorpion','Spinne',
      'Kreuzspinne','Vogelspinne','Tarantel','Weberknecht','Zecke','Milbe',
      'Assel','Kellerassel','Tausendfüßer','Hundertfüßer','Silberfischchen',
      'Eintagsfliege','Köcherfliege','Schlupfwespe','Blattwespe','Holzwespe',
      'Florfliege','Schwebfliege','Raubfliege','Stubenfliege','Fruchtfliege',
      'Essigfliege','Schmeißfliege','Stechmücke','Schnake','Zuckmücke',
      'Kriebelmücke','Gnitze','Gottesanbeterin','Grashüpfer',
      'Feldgrille','Hausgrille','Waldspinne','Winkelspinne','Springspinne',
      'Radnetzspinne','Webspinne','Laufspinne','Dornspinne','Krabbenspinne'
    ],
    tierkoerperteile: [
      'Schnabel','Pfote','Schwanz','Fell','Feder','Flügel','Kralle','Huf','Horn',
      'Geweih','Rüssel','Ohr','Auge','Nase','Zunge','Zahn','Reißzahn','Kiefer',
      'Kopf','Hals','Bauch','Rücken','Bein','Fuß','Tatze','Klaue','Panzer',
      'Schuppe','Flosse','Kieme','Antenne','Fühler','Stachel','Mähne','Wolle',
      'Borste','Schnurrhaar','Stoßzahn','Hauer','Gebiss','Schnauze','Maul',
      'Kehle','Brust','Hinterlauf','Vorderlauf','Bürzel','Kamm','Kehllappen',
      'Sporn','Rückenflosse','Schwanzflosse','Afterflosse','Schwimmhaut',
      'Pranke','Lunte','Hinterfuß','Vorderfuß','Zähne','Beine','Füße','Pfoten',
      'Krallen','Flossen','Federn'
    ],
    zeit: [
      'Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag',
      'Januar','Februar','März','April','Mai','Juni','Juli','August',
      'September','Oktober','November','Dezember','Sekunde','Minute','Stunde',
      'Tag','Woche','Monat','Jahr','Jahrzehnt','Jahrhundert','Frühling',
      'Frühjahr','Sommer','Herbst','Winter','Morgen','Vormittag','Mittag',
      'Nachmittag','Abend','Nacht','Mitternacht','heute','gestern','morgen',
      'übermorgen','vorgestern','jetzt','bald','früher','später','immer',
      'nie','oft','selten','manchmal','damals','gleich','Zeitpunkt','Zeitraum',
      'Datum','Kalender','Uhr','Uhrzeit','Wochenende','Werktag','Feiertag',
      'Geburtstag','Jahreszeit','Monate','Tage','Stunden','Minuten','Sekunden',
      'Wochen','Jahre','Jahrzehnte','Jahrhunderte','Viertelstunde','Halbstunde',
      'Augenblick','Moment'
    ],
    fruehstueck: [
      'Brot','Brötchen','Semmel','Toast','Butter','Marmelade','Konfitüre',
      'Honig','Käse','Frischkäse','Quark','Schinken','Wurst','Salami',
      'Ei','Eier','Rührei','Spiegelei','Müsli','Cornflakes',
      'Haferflocken','Joghurt','Fruchtjoghurt','Milch','Buttermilch','Kefir',
      'Kakao','Kaffee','Tee','Saft','Orangensaft','Apfelsaft','Banane',
      'Apfel','Birne','Orange','Traube','Melone','Erdbeere','Heidelbeere',
      'Pfirsich','Croissant','Hörnchen','Brezel','Laugenbrezel','Kornspitz',
      'Weckerl','Zopf','Striezel','Pfannkuchen','Waffel','Krapfen','Donut',
      'Bagel','Nussnougatcreme','Schokocreme','Erdnussbutter','Zucker',
      'Salz','Pfeffer','Porridge','Haferbrei','Grießbrei','Milchreis',
      'Obstsalat','Fruchtsalat','Smoothie','Pudding','Butterbrot','Brotzeit',
      'Bratkäse','Schafskäse','Gouda','Emmentaler','Camembert','Lachs',
      'Avocado','Tomate','Gurke','Paprika','Kräuter','Schnittlauch'
    ],
    sommer_urlaub: [
      'Eis','Salat','Sonne','Strand','Meer','See','Pool','Freibad','Schwimmbad',
      'Badehose','Bikini','Badeanzug','Handtuch','Sonnencreme','Sonnenbrille',
      'Hut','Sandale','Flipflop','Ball','Wassermelone','Melone','Erdbeere',
      'Grillwurst','Picknick','Decke','Korb','Fahrrad','Urlaub','Ferien',
      'Reise','Hitze','Schatten','Baum','Limonade','Wasser','Schwimmring',
      'Luftmatratze','Sonnenschirm','Liegestuhl','Hängematte','Garten','Blume',
      'Mücke','Wespe','Ventilator','Klimaanlage','Gewitter','T-Shirt','Shorts',
      'Kleid','Sandkasten','Spielplatz','Koffer','Hotel','Camping','Zelt',
      'Rucksack','Wandern','Berg','Gipfel','Insel','Boot','Segelboot','Surfen',
      'Tauchen','Schnorchel','Muschel','Sandburg','Eimer','Schaufel'
    ],
    garten_wald: [
      'Baum','Blume','Gras','Strauch','Busch','Hecke','Rasen','Blatt','Wurzel',
      'Zweig','Rinde','Frucht','Samen','Erde','Boden','Beet','Gießkanne',
      'Schaufel','Rechen','Harke','Gartenschlauch','Zaun','Gartenhaus',
      'Schuppen','Bank','Tisch','Stuhl','Grill','Feuerstelle','Teich',
      'Schmetterling','Biene','Ameise','Regenwurm','Schnecke',
      'Marienkäfer','Libelle','Pilz','Moos','Farn','Eiche','Buche','Birke',
      'Kiefer','Fichte','Tanne','Ahorn','Linde','Kastanie','Apfelbaum',
      'Waldweg','Lichtung'
    ],
    vogel: [
      'Amsel','Meise','Spatz','Star','Rabe','Krähe','Elster','Dohle','Eichelhäher',
      'Taube','Möwe','Schwan','Ente','Gans','Reiher','Storch','Adler','Falke',
      'Bussard','Habicht','Eule','Specht','Pinguin','Strauß','Pfau','Papagei',
      'Wellensittich','Kanarienvogel','Fink','Zeisig','Stieglitz','Girlitz',
      'Rotkehlchen','Zaunkönig','Bachstelze','Schwalbe','Segler','Lerche','Drossel',
      'Nachtigall','Pirol','Kuckuck','Wiedehopf','Eisvogel','Kleiber',
      'Kohlmeise','Blaumeise','Tannenmeise','Schwanzmeise','Dompfaff','Kernbeißer',
      'Grünfink','Buchfink','Haussperling','Feldsperling','Turmfalke','Wanderfalke',
      'Milan','Weihe','Geier','Albatros','Kormoran','Pelikan','Flamingo','Kiwi',
      'Kolibri','Nektarvogel','Paradiesvogel','Hornvogel'
    ],
    obst: [
      'Apfel','Birne','Banane','Orange','Zitrone','Limette','Traube','Erdbeere',
      'Himbeere','Blaubeere','Brombeere','Johannisbeere','Stachelbeere','Kirsche',
      'Pflaume','Zwetschke','Pfirsich','Nektarine','Aprikose','Marille','Melone',
      'Wassermelone','Honigmelone','Ananas','Mango','Kiwi','Papaya','Feige','Dattel',
      'Granatapfel','Quitte','Mispel','Holunder','Sanddorn','Hagebutte','Preiselbeere',
      'Heidelbeere','Cranberry','Avocado','Passionsfrucht','Guave','Litschi','Mandarine',
      'Clementine','Grapefruit','Pomelo','Kaki','Rosine'
    ],
    gemuese: [
      'Kartoffel','Tomate','Gurke','Karotte','Mohrrübe','Zwiebel','Knoblauch',
      'Lauch','Porree','Sellerie','Paprika','Zucchini','Aubergine','Kürbis',
      'Brokkoli','Blumenkohl','Kohl','Weißkohl','Rotkohl','Wirsing','Rosenkohl',
      'Kohlrabi','Spinat','Mangold','Chicorée','Endivie','Radicchio','Rucola',
      'Feldsalat','Kopfsalat','Eisbergsalat','Römersalat','Chinakohl','Rettich',
      'Radieschen','Rübe','Rote Bete','Erbse','Bohne','Linse','Kichererbse','Mais',
      'Spargel','Artischocke','Fenchel','Pilz','Champignon','Pfifferling',
      'Steinpilz','Mairübe','Pastinake','Schwarzwurzel','Grünkohl'
    ],
    getraenke: [
      'Wasser','Mineralwasser','Sodawasser','Limonade','Cola','Eistee','Tee',
      'Kaffee','Kakao','Milch','Buttermilch','Joghurtgetränk','Saft','Apfelsaft',
      'Orangensaft','Traubensaft','Tomatensaft','Multivitaminsaft','Sirup',
      'Smoothie','Punsch','Glühwein','Bier','Wein','Sekt','Prosecco','Champagner',
      'Cocktail','Mojito','Eiskaffee','Milchshake','Energydrink','Sportgetränk',
      'Kräutertee','Früchtetee','Kamillentee','Pfefferminztee'
    ],
    suessigkeiten: [
      'Schokolade','Praline','Bonbon','Lutscher','Gummibärchen','Kaugummi',
      'Keks','Plätzchen','Waffel','Eis','Pudding','Mousse','Torte','Kuchen',
      'Muffin','Cupcake','Donut','Krapfen','Strudel','Marzipan','Nougat','Toffee',
      'Karamell','Zuckerwatte','Lakritz','Milchriegel','Nussschokolade',
      'Vollmilchschokolade','Zartbitterschokolade'
    ],
    essen: [
      'Ei','Brot','Reis','Salz','Öl','Tee','Eis','Obst','Wurst','Käse','Milch','Saft',
      'Suppe','Salat','Kuchen','Butter','Honig','Nudel','Apfel','Birne','Zitrone','Banane',
      'Kartoffel','Tomate','Gurke','Karotte','Zwiebel','Fleisch','Fisch','Gemüse','Joghurt',
      'Pizza','Pasta','Müsli','Marmelade','Semmel','Gulasch','Knödel','Strudel','Pommes',
      'Bratwurst','Spinat','Knoblauch','Pilz','Erbse','Bohne','Quark','Sahne','Mehl',
      'Brötchen','Toast','Pfannkuchen','Waffel','Keks','Bonbon','Traube','Pfirsich','Kirsche',
      'Pflaume','Himbeere','Blaubeere','Melone','Ananas','Mango','Kiwi','Paprika','Mais',
      'Brokkoli','Blumenkohl','Kohl','Rettich','Rübe','Sellerie','Lauch','Kürbis','Aubergine',
      'Zucchini','Senf','Ketchup','Zimt','Vanille','Nuss','Mandel','Haselnuss','Walnuss',
      'Erdnuss','Rosine','Dattel','Feige','Avocado','Tofu','Lachs','Thunfisch','Garnele',
      'Schinken','Speck','Salami','Leberkäse','Eintopf','Auflauf','Lasagne','Spaghetti',
      'Risotto','Popcorn','Chips','Flammkuchen','Lebkuchen','Marzipan','Pudding','Kompott',
      'Smoothie','Limonade','Kaffee','Kakao','Wasser','Apfelsaft','Traubensaft','Schokolade'
    ],
    gebaeude: [
      'Bank','Post','Kino','Café','Burg','Tor','Hof','Haus','Schule','Kirche','Bahnhof',
      'Museum','Theater','Apotheke','Bäckerei','Metzgerei','Konditorei','Restaurant',
      'Gasthaus','Kiosk','Parkhaus','Tiefgarage','Parkplatz','Brücke','Tunnel','Straße',
      'Platz','Marktplatz','Park','Spielplatz','Sportplatz','Schwimmbad','Stadion',
      'Turnhalle','Universität','Hochschule','Kindergarten','Gericht','Polizeistation',
      'Feuerwehr','Bauernhof','Fabrik','Bürogebäude','Hochhaus','Wohnhaus','Reihenhaus',
      'Mietshaus','Villa','Schloss','Turm','Denkmal','Brunnen','Stadttor','Stadtmauer',
      'Arena','Messe','Flughafen','Hafen','Bahnsteig','Haltestelle','Bushaltestelle',
      'Tankstelle','Werkstatt','Autohaus','Buchladen','Schuhgeschäft','Möbelhaus',
      'Baumarkt','Friseursalon','Arztpraxis','Zahnarztpraxis','Klinik','Altenheim',
      'Pflegeheim','Jugendzentrum','Gemeindezentrum','Kulturhaus','Musikschule','Tanzschule',
      'Volkshochschule','Sternwarte','Planetarium','Zoo','Tierpark','Gewächshaus','Freibad',
      'Hallenbad','Sauna','Fitnessstudio','Bowlingbahn','Eislaufplatz','Berghütte',
      'Aussichtsturm','Windmühle','Leuchtturm','Kaufhaus','Einkaufszentrum','Krankenhaus',
      'Rathaus','Bibliothek','Supermarkt','Hotel','Gasse','Weg','Allee'
    ],
    vornamen: [
      'Anna','Mia','Lea','Eva','Ida','Pia','Ute','Anja','Lara','Sara','Nora','Lisa',
      'Emma','Lena','Maria','Sophie','Sophia','Hannah','Hanna','Laura','Julia','Marie',
      'Clara','Klara','Johanna','Charlotte','Lina','Emilia','Frieda','Greta','Paula',
      'Nina','Sarah','Tara','Mara','Flora','Amelie','Emily','Lilly','Lili','Melina',
      'Milena','Selina','Elena','Helena','Magdalena','Katharina','Christina','Sabine',
      'Susanne','Barbara','Petra','Monika','Andrea','Claudia','Nicole','Verena','Theresa',
      'Teresa','Vanessa','Jessica','Jennifer','Melissa','Michelle','Angelina','Valentina',
      'Isabel','Isabella','Gabriela','Daniela','Michaela','Franziska','Stefanie','Alexandra',
      'Kathrin','Katrin','Evelyn','Gudrun','Ingrid','Helga','Renate','Ursula','Brigitte',
      'Elisabeth','Elise','Luise','Louisa','Alina','Amina','Aylin','Elif','Fatima','Zeynep',
      'Leyla','Yasmin','Miriam','Rachel','Rahel','Esther','Ruth','Judith','Rebecca',
      'Tanja','Sonja','Bianca','Diana','Fiona','Irene','Jasmin','Karin','Caroline','Leonie',
      'Luisa','Maike','Maren','Martina','Melanie','Nadine','Natalie','Pauline','Ramona',
      'Regina','Rita','Rosa','Sandra','Silke','Simone','Sylvia','Ulrike','Valerie','Victoria',
      'Viktoria','Yvonne','Zoe','Jana','Maja','Maya','Mila','Lotta','Martha','Matilda',
      'Thea','Alma','Edda','Ella','Frida','Hedwig','Hilde','Ilse','Inge','Irma','Karla',
      'Lotte','Marlene','Mina','Romy','Steffi','Tina','Vera','Wanda','Wilma','Zita'
    ],
    eigenschaften: [
      'groß','klein','weich','hart','laut','leise','hell','dunkel','heiß','kalt','warm',
      'kühl','nass','trocken','alt','jung','neu','gut','böse','schön','stark','schwach',
      'dick','dünn','hoch','tief','breit','eng','lang','kurz','rund','eckig','glatt',
      'rau','süß','sauer','salzig','bitter','scharf','mild','bunt','blass','rot','blau',
      'grün','gelb','schwarz','weiß','grau','braun','schnell','langsam','leicht','schwer',
      'voll','leer','sauber','schmutzig','müde','wach','froh','traurig','wild','zahm',
      'klug','dumm','fleißig','faul','mutig','ängstlich','lustig','ernst','freundlich',
      'gemein','reich','arm','teuer','billig','fest','stumpf','feucht','frisch','morsch',
      'edel','fein','grob','rein','schmal','zart','derb','matt','glänzend','spröde',
      'biegsam','steif','locker','dicht','flach','steil','gerade','krumm','schief','spitz',
      'schräg','wellig','kraus','lockig','struppig','zerbrechlich','stabil','massiv',
      'hohl','massig','winzig','riesig','enorm','gering'
    ],
    weihnachten: [
      'Advent','Tanne','Engel','Stern','Kerze','Kugel','Keks','Lied','Schnee','Mütze',
      'Schal','Baum','Glocke','Krippe','Geschenk','Rentier','Schlitten','Nikolaus',
      'Lebkuchen','Plätzchen','Stiefel','Mistel','Zweig','Weihnachten','Weihnachtsmann',
      'Weihnachtsmarkt','Weihnachtsbaum','Weihnachtsfest','Weihnachtszeit','Weihnachtslied',
      'Weihnachtskrippe','Weihnachtsduft','Weihnachtsstern','Weihnachtsglocke',
      'Weihnachtsengel','Weihnachtskerze','Weihnachtskugel','Weihnachtskeks',
      'Weihnachtsschmuck','Adventskranz','Lichterkette','Winter','Kälte','Flocke','Eis',
      'Schlittschuh','Ofen','Kamin','Familie','Frieden','Freude','Liebe','Hoffnung',
      'Wunsch','Brief','Karte','Schleife','Band','Papier','Gold','Silber','Schokolade',
      'Mandarine','Orange','Nuss','Apfel','Zimt','Vanille','Tannenzapfen','Schneemann',
      'Schneeball','Rodeln','Schlittenfahrt','Punsch','Gans','Ente','Truthahn','Karpfen',
      'Braten','Stollen','Spekulatius','Zuckerstange','Nikolausstiefel','Geschenkpapier'
    ],
    saeugetiere: [
      'Hund','Katze','Kuh','Pferd','Affe','Bär','Wolf','Fuchs','Hase','Maus','Ratte',
      'Igel','Reh','Elch','Hirsch','Ziege','Schaf','Schwein','Esel','Lamm','Robbe','Wal',
      'Otter','Biber','Kamel','Lama','Alpaka','Giraffe','Zebra','Löwe','Tiger','Elefant',
      'Panda','Koala','Känguru','Fledermaus','Delfin','Maulwurf','Dachs','Marder','Wiesel',
      'Luchs','Gepard','Leopard','Jaguar','Panther','Nashorn','Nilpferd','Flusspferd',
      'Antilope','Gazelle','Büffel','Bison','Yak','Schimpanse','Gorilla','Pavian',
      'Lemur','Faultier','Ameisenbär','Gürteltier','Wombat','Wallaby','Opossum',
      'Spitzmaus','Kaninchen','Polarfuchs','Polarbär','Eisbär','Braunbär','Schwarzbär',
      'Waschbär','Seehund','Seelöwe','Walross','Narwal','Beluga','Pottwal','Blauwal',
      'Buckelwal','Orca','Schweinswal','Grindwal','Eichhörnchen','Baumhörnchen','Mauswiesel',
      'Hermelin','Frettchen','Iltis','Zobel','Fischotter','Zwergotter'
    ],
    tiere: [
      'Hund','Katze','Vogel','Fisch','Pferd','Kuh','Schaf','Ziege','Schwein','Huhn',
      'Ente','Gans','Truthahn','Taube','Möwe','Adler','Falke','Eule','Specht','Spatz',
      'Amsel','Meise','Star','Rabe','Krähe','Elster','Schwan','Reiher','Storch','Pinguin',
      'Strauß','Pfau','Papagei','Wellensittich','Kanarienvogel','Kolibri','Fledermaus',
      'Igel','Maus','Ratte','Hase','Kaninchen','Fuchs','Wolf','Bär','Löwe','Tiger',
      'Leopard','Elefant','Giraffe','Zebra','Affe','Panda','Koala','Känguru','Kamel',
      'Lama','Esel','Maultier','Reh','Hirsch','Elch','Antilope','Büffel','Bison',
      'Nashorn','Flusspferd','Wal','Delfin','Orca','Robbe','Seehund','Otter','Biber',
      'Frosch','Kröte','Molch','Salamander','Schlange','Eidechse','Krokodil','Alligator',
      'Schildkröte','Dinosaurier','Spinne','Skorpion','Biene','Wespe','Ameise','Fliege',
      'Mücke','Käfer','Schmetterling','Raupe','Libelle','Heuschrecke','Grille',
      'Hummel','Marienkäfer','Regenwurm','Schnecke','Tintenfisch','Oktopus','Qualle',
      'Krabbe','Krebs','Hummer','Garnele','Muschel','Seestern','Seeigel'
    ],
    berufe: [
      'Arzt','Ärztin','Lehrer','Lehrerin','Bäcker','Metzger','Koch','Köchin','Kellner',
      'Polizist','Feuerwehr','Bauer','Bäuerin','Maler','Tischler','Schreiner','Maurer',
      'Elektriker','Installateur','Mechaniker','Fahrer','Pilot','Busfahrer','Zugführer',
      'Kapitän','Matrose','Fischer','Gärtner','Friseur','Verkäufer','Kassierer','Banker',
      'Anwalt','Richter','Notar','Apotheker','Zahnarzt','Tierarzt','Krankenpfleger',
      'Hebamme','Psychologe','Architekt','Ingenieur','Programmierer','Informatiker',
      'Journalist','Redakteur','Fotograf','Designer','Künstler','Musiker','Sänger',
      'Schauspieler','Tänzer','Sportler','Trainer','Schiedsrichter','Wissenschaftler',
      'Chemiker','Physiker','Biologe','Mathematiker','Astronom','Bibliothekar','Pfarrer',
      'Priester','Mönch','Nonne','Bestatter','Reinigungskraft','Hausmeister','Postbote',
      'Briefträger','Sekretär','Manager','Chef','Direktor','Dachdecker','Spengler',
      'Schlosser','Schweißer','Zimmerer','Lackierer','Konditor','Fleischer','Barkeeper',
      'Hotelfachmann','Reiseleiter','Flugbegleiter','Lokführer','Taxifahrer',
      'Straßenbahnfahrer','Müllmann','Landwirt','Winzer','Imker','Förster','Jäger',
      'Bergführer'
    ],
    kleidung: [
      'Hose','Hemd','Rock','Kleid','Jacke','Mantel','Pullover','Pulli','Shirt','T-Shirt',
      'Bluse','Socken','Strümpfe','Schuhe','Stiefel','Sandalen','Mütze','Kappe','Hut',
      'Schal','Handschuhe','Gürtel','Krawatte','Fliege','Anzug','Uniform','Badeanzug',
      'Badehose','Unterwäsche','Slip','Boxershorts','Trainingsanzug','Jogginghose','Jeans',
      'Shorts','Weste','Overall','Regenmantel','Winterjacke','Daunenjacke','Fleece',
      'Kapuzenpullover','Polohemd','Tanktop','Leggings','Strumpfhose','Halstuch','Kopftuch',
      'Schleier','Krone','Brille','Sonnenbrille','Armband','Kette','Ring','Ohrring',
      'Tasche','Rucksack','Koffer','Geldbörse','Portemonnaie','Schnürsenkel','Reißverschluss'
    ],
    farben: [
      'rot','blau','grün','gelb','schwarz','weiß','grau','braun','orange','rosa','pink',
      'lila','violett','türkis','beige','gold','silber','bronze','bordeaux','magenta',
      'cyan','ocker','oliv','lindgrün','himmelblau','dunkelblau','hellblau','dunkelgrün',
      'hellgrün','dunkelrot','hellrot','schneeweiß','rauchgrau','elfenbein','creme','sand',
      'koralle','lachs','apricot','senfgelb','zitronengelb','azurblau','marineblau',
      'königsblau','waldgrün','grasgrün','moosgrün','smaragdgrün','kupfer','messing','chrom'
    ],
    sport: [
      'Fußball','Handball','Basketball','Volleyball','Tennis','Tischtennis','Badminton',
      'Golf','Eishockey','Hockey','Rugby','Baseball','Schwimmen','Laufen','Joggen',
      'Sprint','Marathon','Radfahren','Reiten','Turnen','Gymnastik','Yoga','Boxen','Ringen',
      'Judo','Karate','Taekwondo','Fechten','Schießen','Bogenschießen','Klettern','Wandern',
      'Skifahren','Snowboarden','Schlittschuhlaufen','Eiskunstlauf','Eisschnelllauf',
      'Rodeln','Skeleton','Bobfahren','Surfen','Segeln','Rudern','Kanu','Kajak','Tauchen',
      'Wasserski','Fallschirmspringen','Gleitschirmfliegen','Motorsport','Rallye','Kart',
      'Billard','Bowling','Darts','Schach','Skateboarden','Inlineskaten','Parkour'
    ],
    instrumente: [
      'Klavier','Flügel','Keyboard','Orgel','Akkordeon','Geige','Violine','Bratsche',
      'Cello','Kontrabass','Gitarre','Ukulele','Harfe','Flöte','Blockflöte','Querflöte',
      'Oboe','Klarinette','Fagott','Saxofon','Trompete','Posaune','Horn','Tuba','Trommel',
      'Pauke','Xylofon','Marimba','Glockenspiel','Triangel','Becken','Gong','Tamburin',
      'Rassel','Maultrommel','Mundharmonika','Didgeridoo','Sitar','Banjo','Mandoline',
      'Laute','Cembalo','Synthesizer','Theremin'
    ],
    koerperteile: [
      'Kopf','Haar','Stirn','Auge','Nase','Ohr','Mund','Lippe','Zahn','Zunge','Kinn',
      'Wange','Hals','Nacken','Schulter','Arm','Ellbogen','Hand','Handgelenk','Finger',
      'Daumen','Nagel','Brust','Bauch','Rücken','Hüfte','Po','Bein','Knie','Unterschenkel',
      'Fuß','Fußknöchel','Zehe','Ferse','Sohle','Haut','Knochen','Muskel','Blut','Herz',
      'Lunge','Leber','Niere','Magen','Darm','Gehirn','Nerv','Ader','Sehne','Knorpel',
      'Wirbel','Rippe','Becken','Schädel','Kehle','Brustkorb','Bauchnabel','Augenbraue',
      'Wimper','Backenzahn','Schneidezahn','Gaumen','Rachen','Speiseröhre'
    ],
    pflanzen: [
      'Eiche','Buche','Birke','Kiefer','Fichte','Tanne','Lärche','Ahorn','Esche','Ulme',
      'Pappel','Weide','Erle','Hainbuche','Linde','Kastanie','Walnuss','Apfelbaum',
      'Birnbaum','Kirschbaum','Pflaumenbaum','Pfirsichbaum','Ölbaum','Zypresse','Thuja',
      'Mammutbaum','Eukalyptus','Palme','Bambus','Rose','Tulpe','Narzisse','Gänseblümchen',
      'Sonnenblume','Veilchen','Lilie','Nelke','Geranie','Flieder','Jasmin','Lavendel',
      'Kamille','Minze','Rosmarin','Thymian','Salbei','Basilikum','Petersilie','Schnittlauch',
      'Dill','Kresse','Farn','Moos','Alge','Kaktus','Sukkulente','Gras','Klee','Brennnessel',
      'Löwenzahn','Distel','Mohn','Kornblume','Vergissmeinnicht','Stiefmütterchen','Begonie',
      'Fuchsie','Azalee','Rhododendron','Hortensie','Magnolie','Oleander'
    ],
    fahrzeuge: [
      'Auto','Bus','Lkw','Lastwagen','Transporter','Van','Pkw','Motorrad','Roller','Moped',
      'Fahrrad','Rad','E-Bike','Scooter','Taxi','Traktor','Bagger','Kran','Müllwagen',
      'Feuerwehrauto','Krankenwagen','Rettungswagen','Polizeiauto','Zug','Lokomotive',
      'Waggon','Straßenbahn','U-Bahn','S-Bahn','Tram','O-Bus','Schiff','Boot','Segelboot',
      'Motorboot','Yacht','Kreuzfahrtschiff','Fähre','U-Boot','Flugzeug','Hubschrauber',
      'Zeppelin','Ballon','Heißluftballon','Drohne','Rakete','Raumschiff','Schlitten',
      'Kutsche','Pferdewagen','Handwagen','Rollstuhl','Kinderwagen','Leiterwagen'
    ],
    moebel: [
      'Tisch','Stuhl','Bank','Sofa','Couch','Sessel','Hocker','Regal','Schrank','Kommode',
      'Sideboard','Bett','Matratze','Nachttisch','Schreibtisch','Kinderbett','Wiege','Truhe',
      'Vitrine','Kasten','Wandschrank','Bücherregal','Kleiderschrank','Schuhschrank',
      'Fernsehtisch','Couchtisch','Esstisch','Konferenztisch','Schaukelstuhl','Klappstuhl',
      'Gartenstuhl','Liegestuhl','Sonnenliege','Hängematte','Paravent','Spiegel','Lampe',
      'Stehlampe','Tischlampe'
    ],
    wetter: [
      'Sonne','Wolke','Regen','Schnee','Hagel','Wind','Sturm','Orkan','Brise','Nebel',
      'Dunst','Gewitter','Blitz','Donner','Frost','Eis','Glatteis','Hitze','Kälte','Wärme',
      'Kühle','Trockenheit','Dürre','Überschwemmung','Hochwasser','Lawine','Erdrutsch',
      'Tornado','Hurrikan','Zyklon','Taifun','Monsun','Regenbogen','Sonnenschein',
      'Bewölkung','Wolkenbruch','Nieselregen','Sprühregen','Schneefall','Schneesturm',
      'Schneeverwehung','Tauwetter','Föhn','Passat'
    ],
    gefuehle: [
      'Freude','Glück','Liebe','Zuneigung','Hoffnung','Mut','Stolz','Dankbarkeit',
      'Zufriedenheit','Begeisterung','Euphorie','Heiterkeit','Fröhlichkeit','Vergnügen',
      'Spaß','Interesse','Neugier','Vertrauen','Geborgenheit','Sicherheit','Ruhe',
      'Entspannung','Erleichterung','Rührung','Sympathie','Zärtlichkeit','Sehnsucht',
      'Fernweh','Heimweh','Angst','Furcht','Panik','Schreck','Schock','Sorge','Kummer',
      'Trauer','Schmerz','Wut','Zorn','Ärger','Verärgerung','Frust','Enttäuschung',
      'Eifersucht','Neid','Scham','Schuld','Reue','Einsamkeit','Verzweiflung','Hilflosigkeit',
      'Ohnmacht','Stress','Nervosität','Unruhe','Anspannung','Langeweile','Gleichgültigkeit',
      'Überraschung','Staunen','Verwirrung'
    ],
    schulfaecher: [
      'Deutsch','Mathematik','Mathe','Englisch','Französisch','Spanisch','Italienisch',
      'Latein','Griechisch','Russisch','Tschechisch','Slowakisch','Ungarisch','Kroatisch',
      'Slowenisch','Biologie','Physik','Chemie','Geschichte','Geografie','Geographie',
      'Wirtschaft','Recht','Politik','Sozialkunde','Philosophie','Psychologie','Religion',
      'Ethik','Musik','Kunst','Werken','Technik','Informatik','Sport','Turnen','Theater',
      'Medienkunde','Hauswirtschaft','Ernährung','Gesundheit','Umwelt','Verkehrserziehung',
      'Berufsorientierung','Gestaltung','Sachunterricht'
    ],
    laender: [
      'Deutschland','Österreich','Schweiz','Frankreich','Italien','Spanien','Portugal',
      'England','Irland','Schottland','Wales','Niederlande','Belgien','Luxemburg',
      'Dänemark','Schweden','Norwegen','Finnland','Island','Polen','Tschechien','Slowakei',
      'Ungarn','Slowenien','Kroatien','Bosnien','Serbien','Montenegro','Albanien',
      'Griechenland','Bulgarien','Rumänien','Moldau','Ukraine','Weißrussland','Russland',
      'Litauen','Lettland','Estland','Türkei','Zypern','Malta','Kanada','Mexiko',
      'Brasilien','Argentinien','Chile','Peru','Kolumbien','Venezuela','Uruguay','Paraguay',
      'Bolivien','Ecuador','Kuba','Jamaika','China','Japan','Indien','Pakistan',
      'Indonesien','Philippinen','Vietnam','Thailand','Malaysia','Singapur','Australien',
      'Neuseeland','Ägypten','Marokko','Algerien','Tunesien','Libyen','Sudan','Äthiopien',
      'Kenia','Tansania','Uganda','Nigeria','Ghana','Senegal','Namibia','Botswana',
      'Simbabwe','Mosambik','Madagaskar','Israel','Jordanien','Libanon','Syrien','Irak',
      'Iran','Jemen','Oman','Katar','Kuwait','Afghanistan','Kasachstan','Usbekistan',
      'Kirgisistan','Tadschikistan','Mongolei','Nepal','Bhutan','Myanmar','Kambodscha',
      'Laos','Korea','USA','Vatikan','Monaco','Andorra','Liechtenstein','San Marino'
    ],
    staedte: [
      'Wien','Graz','Linz','Salzburg','Innsbruck','Klagenfurt','Bregenz','Eisenstadt',
      'Wels','Steyr','Leonding','Klosterneuburg','Baden','Krems','Amstetten','Lustenau',
      'Dornbirn','Feldkirch','Berlin','Hamburg','München','Köln','Frankfurt','Stuttgart',
      'Düsseldorf','Leipzig','Dortmund','Essen','Bremen','Dresden','Hannover','Nürnberg',
      'Duisburg','Bochum','Wuppertal','Bielefeld','Bonn','Münster','Karlsruhe','Mannheim',
      'Augsburg','Wiesbaden','Kiel','Lübeck','Erfurt','Mainz','Potsdam','Magdeburg',
      'Rostock','Freiburg','Heidelberg','Regensburg','Würzburg','Ulm','Paderborn',
      'Osnabrück','Zürich','Genf','Basel','Bern','Lausanne','Luzern','Lugano','Winterthur',
      'Biel','Thun','Schaffhausen','Chur','Sitten','Neuenburg','Paris','Lyon','Marseille',
      'Toulouse','Nizza','Nantes','Straßburg','Montpellier','Bordeaux','Lille','Rennes',
      'Reims','Toulon','Grenoble','Dijon','Angers','London','Manchester','Birmingham',
      'Liverpool','Leeds','Glasgow','Edinburgh','Cardiff','Belfast','Bristol','Sheffield',
      'Newcastle','Nottingham','Southampton','Oxford','Cambridge','Rom','Mailand','Neapel',
      'Turin','Palermo','Genua','Bologna','Florenz','Venedig','Verona','Bari','Catania',
      'Triest','Parma','Modena','Siena','Pisa','Madrid','Barcelona','Valencia','Sevilla',
      'Zaragoza','Málaga','Bilbao','Granada','Palma','Alicante','Córdoba','Toledo',
      'Amsterdam','Rotterdam','Utrecht','Eindhoven','Groningen','Brüssel','Antwerpen',
      'Gent','Brügge','Lüttich','Luxemburg','Kopenhagen','Aarhus','Odense','Stockholm',
      'Göteborg','Malmö','Uppsala','Linköping','Oslo','Bergen','Trondheim','Stavanger',
      'Helsinki','Espoo','Tampere','Turku','Reykjavik','Warschau','Krakau','Danzig',
      'Breslau','Posen','Lodz','Lublin','Katowice','Szczecin','Prag','Brünn','Ostrau',
      'Pilsen','Bratislava','Kosice','Budapest','Debrezin','Szeged','Pécs','Ljubljana',
      'Maribor','Celje','Zagreb','Split','Rijeka','Osijek','Sarajevo','Mostar',
      'Belgrad','Novi Sad','Nis','Podgorica','Tirana','Skopje','Bitola','Athen','Thessaloniki',
      'Patras','Heraklion','Sofia','Plovdiv','Warna','Bukarest','Cluj','Timișoara','Iași',
      'Kischinau','Kiew','Lwiw','Odessa','Charkiw','Dnipro','Minsk','Gomel','Moskau',
      'Nowosibirsk','Jekaterinburg','Kasan','Samara','Omsk','Rostow','Ufa','Perm',
      'Wolgograd','Istanbul','Ankara','Izmir','Antalya','Bursa','Adana','Gaziantep',
      'Konya','Seattle','Denver','Boston','Washington','Miami','Atlanta','Detroit',
      'Portland','Toronto','Montreal','Vancouver','Calgary','Ottawa','Edmonton','Winnipeg',
      'Quebec','Guadalajara','Monterrey','Brasília','Salvador','Fortaleza','Manaus',
      'Curitiba','Recife','Rosario','Mendoza','Santiago','Valparaíso','Lima','Arequipa',
      'Bogotá','Medellín','Cali','Caracas','Montevideo','Asunción','Quito','Guayaquil',
      'Havanna','Kingston','Peking','Shanghai','Tianjin','Chongqing','Guangzhou',
      'Shenzhen','Wuhan','Chengdu','Hangzhou','Nanjing','Tokio','Osaka','Kyoto',
      'Yokohama','Nagoya','Sapporo','Fukuoka','Kobe','Hiroshima','Seoul','Busan',
      'Incheon','Daegu','Daejeon','Gwangju','Delhi','Mumbai','Kolkata','Chennai',
      'Bangalore','Hyderabad','Ahmedabad','Pune','Surat','Jaipur','Lucknow','Kanpur',
      'Nagpur','Indore','Bhopal','Patna','Vadodara','Ludhiana','Agra','Nashik',
      'Karatschi','Lahore','Islamabad','Faisalabad','Rawalpindi','Multan','Dhaka',
      'Chittagong','Khulna','Jakarta','Surabaya','Bandung','Medan','Semarang','Makassar',
      'Palembang','Manila','Davao','Cebu','Bangkok','Pattaya','Hanoi','Da Nang','Kuala Lumpur',
      'Penang','Johannesburg','Kapstadt','Durban','Pretoria','Kairo',
      'Alexandria','Gizeh','Luxor','Casablanca','Rabat','Marrakesch','Fes','Tunis',
      'Algier','Oran','Tripolis','Bengasi','Khartum','Addis Abeba','Nairobi','Mombasa',
      'Kampala','Daressalam','Dodoma','Lagos','Abuja','Kano','Ibadan','Accra','Abidjan',
      'Dakar','Windhoek','Gaborone','Harare','Maputo','Antananarivo'
    ],
    computer: [
      'Computer','Laptop','Notebook','Tablet','Handy','Smartphone','Monitor',
      'Bildschirm','Tastatur','Maus','Mauspad','Drucker','Scanner','Kopfhörer',
      'Lautsprecher','Mikrofon','Webcam','Festplatte','SSD','USB-Stick','Speicherkarte',
      'Router','Modem','Kabel','Stecker','Buchse','Netzteil','Akku','Batterie',
      'Prozessor','CPU','GPU','Arbeitsspeicher','RAM','Mainboard','Gehäuse','Lüfter',
      'Kühler','Software','Hardware','Programm','App','Betriebssystem','Windows',
      'Linux','MacOS','Android','iOS','Browser','Editor','Compiler','Server','Client',
      'Netzwerk','WLAN','Bluetooth','Internet','E-Mail','Passwort','Benutzername',
      'Datei','Ordner','Desktop','Icon','Fenster','Menü','Tastenkürzel'
    ]
  };

  function isBlitzwissenActive() {
    return !!document.querySelector('.sp-flaeche[aria-label*="Blitzwissen"]') ||
           !!document.querySelector('.bw-spiel');
  }

  function ensureBlitzFocus() {
    const flaeche = document.querySelector('.sp-flaeche');
    if (!flaeche) return false;

    if (flaeche.getAttribute('data-fokus') === 'nein') {
      const fokusBtn = document.querySelector('.tf-fokus');
      if (fokusBtn && isVisible(fokusBtn)) {
        fokusBtn.click();
      }
    }
    if (document.activeElement !== flaeche) {
      flaeche.focus({ preventScroll: true });
    }
    return true;
  }

  function readBlitzCategory() {
    const kat = document.querySelector('.bw-kat');
    return kat ? kat.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function matchBlitzList(category) {
    const cat = category.toLowerCase();
    // 优先匹配具体分类
    if (/eissorte|eiscreme|speiseeis/.test(cat)) return BLITZWISSEN_WORDS.eissorten;
    if (/schwimmbad|freibad|hallenbad/.test(cat)) return BLITZWISSEN_WORDS.schwimmbad;
    if (/musikstil|musikrichtung|musikgenre/.test(cat)) return BLITZWISSEN_WORDS.musikstile;
    if (/filmgenre|filmart|filmtyp/.test(cat)) return BLITZWISSEN_WORDS.filmgenres;
    if (/werkzeug/.test(cat)) return BLITZWISSEN_WORDS.werkzeuge;
    if (/schulsache|schulmaterial|schreibwar|federmäppchen/.test(cat)) return BLITZWISSEN_WORDS.schulsachen;
    if (/gewürz/.test(cat)) return BLITZWISSEN_WORDS.gewuerze;
    if (/backware|gebäck/.test(cat)) return BLITZWISSEN_WORDS.backwaren;
    if (/käsesorte|käsearten/.test(cat)) return BLITZWISSEN_WORDS.kaesesorten;
    if (/fischarten|fischsorten|\bfische\b/.test(cat)) return BLITZWISSEN_WORDS.fische;
    if (/\bflüsse\b|flussnamen|\bfluss\b/.test(cat)) return BLITZWISSEN_WORDS.fluesse;
    if (/\bberge\b|gebirge|gipfel/.test(cat)) return BLITZWISSEN_WORDS.berge;
    if (/\bmeere\b|ozean/.test(cat)) return BLITZWISSEN_WORDS.meere;
    if (/sportgerät|turngerät/.test(cat)) return BLITZWISSEN_WORDS.sportgeraete;
    if (/brettspiel|gesellschaftsspiel|kartenspiel/.test(cat)) return BLITZWISSEN_WORDS.brettspiele;
    if (/schiffe|schiffsarten|schiffstyp/.test(cat)) return BLITZWISSEN_WORDS.schiffe;
    if (/automarke|autohersteller/.test(cat)) return BLITZWISSEN_WORDS.automarken;
    if (/planet|himmelskörper|weltraum/.test(cat)) return BLITZWISSEN_WORDS.planeten;
    if (/kontinent|erdteil/.test(cat)) return BLITZWISSEN_WORDS.kontinente;
    if (/edelstein|schmuckstein/.test(cat)) return BLITZWISSEN_WORDS.edelsteine;
    if (/sprache/.test(cat)) return BLITZWISSEN_WORDS.sprachen;
    if (/(haushaltsgerät|küchengerät|elektrogerät|gerät.*(haushalt|küche))/.test(cat)) return BLITZWISSEN_WORDS.haushaltsgeraete;
    if (/(österreich.*speise|österreich.*küche|österreich.*gericht|österreich.*essen|österreich.*spezial)/.test(cat)) return BLITZWISSEN_WORDS.oesterreichische_speisen;
    if (/(insekt|spinne|spinnen|käfer|kerbtier|gliederfüßer|arachnid)/.test(cat)) return BLITZWISSEN_WORDS.insekten;
    if (/(körperteil.*tier|tier.*körperteil|schnabel|pfote|tatze|krallen)/.test(cat)) return BLITZWISSEN_WORDS.tierkoerperteile;
    if (/(frühstück|fruehstueck|zmorge|morgenessen)/.test(cat)) return BLITZWISSEN_WORDS.fruehstueck;
    if (/(zeit\s*:|monate|tage|einheiten|wochentag|uhrzeit|jahreszeit)/.test(cat)) return BLITZWISSEN_WORDS.zeit;
    if (/(sommer|urlaub|strand|meer|see|ferien|reise|picknick|freibad|schwimmbad|pool)/.test(cat)) return BLITZWISSEN_WORDS.sommer_urlaub;
    if (/(garten|wald|natur|wiese)/.test(cat)) return BLITZWISSEN_WORDS.garten_wald;
    if (/(vogel|vögel|geflügel)/.test(cat)) return BLITZWISSEN_WORDS.vogel;
    if (/(obst|früchte|frucht)/.test(cat)) return BLITZWISSEN_WORDS.obst;
    if (/(gemüse)/.test(cat)) return BLITZWISSEN_WORDS.gemuese;
    if (/(getränk|trinken|durst)/.test(cat)) return BLITZWISSEN_WORDS.getraenke;
    if (/(süßigkeit|schokolade|bonbon|keks)/.test(cat)) return BLITZWISSEN_WORDS.suessigkeiten;
    if (/(wie etwas sein kann|eigenschaft|adjektiv|groß,\s*weich)/.test(cat)) return BLITZWISSEN_WORDS.eigenschaften;
    if (/(weihnacht|advent|xmas)/.test(cat)) return BLITZWISSEN_WORDS.weihnachten;
    if (/(säugetier|saeugetier|haustier|zootier|säuger)/.test(cat)) return BLITZWISSEN_WORDS.saeugetiere;
    if (/(tier|vogel|fisch|insekt|tierart)/.test(cat)) return BLITZWISSEN_WORDS.tiere;
    if (/(essen|speise|lebensmittel|nahrung)/.test(cat)) return BLITZWISSEN_WORDS.essen;
    if (/(gebäude|\borte\b|stadt|sehenswürdig|haus(?!halt))/.test(cat)) return BLITZWISSEN_WORDS.gebaeude;
    if (/(vorname|mädchen|junge|name)/.test(cat)) return BLITZWISSEN_WORDS.vornamen;
    if (/(beruf|arbeit|job)/.test(cat)) return BLITZWISSEN_WORDS.berufe;
    if (/(kleidung|anzie|kleidungsstück)/.test(cat)) return BLITZWISSEN_WORDS.kleidung;
    if (/(farbe)/.test(cat)) return BLITZWISSEN_WORDS.farben;
    if (/(winter|schnee|\bski|rodel|schlitt|eislauf)/.test(cat)) return BLITZWISSEN_WORDS.winter;
    if (/(sport)/.test(cat)) return BLITZWISSEN_WORDS.sport;
    if (/(instrument|musik)/.test(cat)) return BLITZWISSEN_WORDS.instrumente;
    if (/(körperteil|körper)/.test(cat)) return BLITZWISSEN_WORDS.koerperteile;
    if (/(pflanze|blume|baum)/.test(cat)) return BLITZWISSEN_WORDS.pflanzen;
    if (/(fahrzeug|verkehrsmittel)/.test(cat)) return BLITZWISSEN_WORDS.fahrzeuge;
    if (/(möbel|haushalt|zimmer)/.test(cat)) return BLITZWISSEN_WORDS.moebel;
    if (/(wetter)/.test(cat)) return BLITZWISSEN_WORDS.wetter;
    if (/(gefühl|emotion)/.test(cat)) return BLITZWISSEN_WORDS.gefuehle;
    if (/(schulfach|unterricht|schule|klassenzimmer)/.test(cat)) return BLITZWISSEN_WORDS.schulfaecher;
    if (/(computer|technik|internet|gerät)/.test(cat)) return BLITZWISSEN_WORDS.computer;
    if (/(land|staat)/.test(cat)) return BLITZWISSEN_WORDS.laender;
    if (/(stadt|\bort\b)/.test(cat)) return BLITZWISSEN_WORDS.staedte;
    return [];
  }

  function extractExampleWords(category) {
    const ignore = new Set([
      'egal','was','welche','welcher','welches','jede','jeder','jedes',
      'alles','irgendwas','oder','und','wie','etwas','nichts','manches'
    ]);
    const words = [];
    const parenMatch = category.match(/\(([^)]+)\)/);
    if (parenMatch) {
      parenMatch[1]
        .split(/[,;…\s]+/)
        .map(w => w.replace(/[^A-Za-zÄÖÜäöüß]/g, ''))
        .filter(w => w.length >= 3 && !ignore.has(w.toLowerCase()))
        .forEach(w => words.push(w));
    }
    const colonMatch = category.match(/:\s*(.+)$/);
    if (colonMatch) {
      colonMatch[1]
        .split(/[,;]+/)
        .map(w => w.replace(/[^A-Za-zÄÖÜäöüß]/g, '').trim())
        .filter(w => w.length >= 3 && !ignore.has(w.toLowerCase()))
        .forEach(w => {
          const sub = matchBlitzList(w);
          if (sub && sub.length) {
            sub.slice(0, 15).forEach(sw => words.push(sw));
          }
        });
    }
    return [...new Set(words)];
  }

  function extractWikiKeywords(category) {
    const stop = new Set([
      'zum','zur','im','am','an','auf','in','bei','mit','von','für','über',
      'rund','um','was','wie','etwas','sein','kann','wörter','begriffe','dinge',
      'teile','arten','verschiedene','typische','aus','der','die','das','und','oder',
      'man','nicht','auch','noch','mit','dem','den','des','ein','eine','einer',
      'egal','welche','welcher','welches','jede','jeder','jedes','alles'
    ]);
    const cleaned = category.replace(/\(.*?\)/g, ' ').replace(/:/g, ' ');
    const tokens = (cleaned.match(/[A-Za-zÄÖÜäöüß-]+/g) || [])
      .filter(w => w.length >= 3 && !stop.has(w.toLowerCase()));
    const nouns = tokens.filter(w => /^[A-ZÄÖÜ]/.test(w));
    const list = nouns.length > 0 ? nouns : tokens;
    return [...new Set(list)].slice(0, 3);
  }

  async function fetchDynamicWords(category) {
    const keywords = extractWikiKeywords(category);
    if (keywords.length === 0) return [];

    const results = [];
    const seen = new Set();
    const catLowerWords = new Set(
      (category.match(/[A-Za-zÄÖÜäöüß-]+/g) || []).map(w => w.toLowerCase())
    );
    const junk = new Set([
      'liste','geschichte','kategorie','portal','wikipedia','diskussion','benutzer',
      'hilfe','vorlage','begriffsklärung','commons','datei','spezial','medium',
      'wiktionary','literatur','weblink','quelle','anmerkung','siehe','abschnitt',
      'kapitel','index','serie','reihe','gruppe','arten','gattung','familie',
      'ordnung','klasse','stamm','überblick','einführung','allgemein','tabelle',
      'übersicht','merkmal','besonderheit','begriff','grundlagen','thema',
      // 泛化食物概念词过滤
      'speise','speisen','konsistenz','gericht','gerichte','restaurant','büfett',
      'beilage','servieren','mikrowellenherd','österreich','land','schnellrestaurant',
      'speiser','speis','essen','küche','nahrung','lebensmittel','kost','kulinarik',
      'kultur','tradition','geschichte','hausmannskost','speisekarte','menü',
      'vorspeise','hauptspeise','nachspeise','dessert','mahlzeit','portion',
      'rezept','zubereitung','zutat','zutaten','kochen','backen','braten',
      'dünsten','schmoren','grillen','gastronomie','gaststätte','wirtshaus',
      'café','kantine','imbiss','bäckerei','konditorei','metzgerei','nahrungsmittel'
    ]);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1500);

    try {
      await Promise.all(keywords.map(async kw => {
        const query = encodeURIComponent(kw);
        const url = 'https://de.wikipedia.org/w/api.php?action=query&list=search&srnamespace=0&srlimit=50&format=json&origin=*&srsearch=' + query;
        try {
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) return;
          const data = await res.json();
          const titles = (data && data.query && data.query.search)
            ? data.query.search.map(x => x.title)
            : [];
          for (const t of titles) {
            const clean = t.replace(/\s*\(.*?\)\s*/g, '').trim();
            if (!/^[A-Za-zÄÖÜäöüß]{3,18}$/.test(clean)) continue;
            const lower = clean.toLowerCase();
            if (junk.has(lower) || catLowerWords.has(lower) || seen.has(clean)) continue;
            seen.add(clean);
            results.push(clean);
          }
        } catch (_) {}
      }));
    } finally {
      clearTimeout(timeoutId);
    }
    return results;
  }

  function readBlitzProgress() {
    const el = document.querySelector('.lv-kopf-rechts .tf-wert');
    const text = el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    const m = text.match(/(\d+)\s*von\s*(\d+)/i);
    if (!m) return { found: 0, total: 6, text };
    return { found: Number(m[1]), total: Number(m[2]), text };
  }

  function pickBestBlitzCategoryIndex() {
    const cards = [...document.querySelectorAll('.bw-wahl .bw-karte')];
    if (cards.length === 0) return 0;
    let bestIndex = 0;
    let bestScore = -1;
    cards.forEach((card, idx) => {
      const nameEl = card.querySelector('.bw-karte-name');
      const name = nameEl ? nameEl.textContent.replace(/\s+/g, ' ').trim() : '';
      const list = matchBlitzList(name);
      const examples = extractExampleWords(name);
      const score = list.length + examples.length * 5;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = idx;
      }
    });
    return bestIndex;
  }

  async function clearBlitzField(flaeche) {
    for (let i = 0; i < 30; i++) {
      const current = document.querySelector('.bw-feld-text')?.textContent || '';
      if (!current) break;
      dispatchWoerterKey(flaeche, '\b');
      await new Promise(r => setTimeout(r, 12));
    }
  }

  async function runBlitzwissen() {
    if (typing) return;
    typing = true;
    stopRequested = false;
    try {
      const typeDelayMs = await readTypeDelay();
      const charDelay = typeDelayMs;
      logEvent('开始 Blitzwissen 自动玩。');
      let levelsPassed = 0;
      let loopGuard = 0;
      let lastCategory = '';
      let usedWords = new Set();
      let candidates = [];
      let wikiWords = [];
      let wikiOnly = false;
      let dynamicFetching = false;
      let failedCount = 0;

      while (!stopRequested && loopGuard < 20000) {
        loopGuard++;

        if (isWoerterResultScreenVisible()) {
          const levelLabel = readWoerterLevelLabel();
          logEvent('Blitzwissen 结算页：' + (levelLabel || '未知关卡') + '，回车继续。');
          let advanced = false;
          for (let round = 1; round <= WOERTER_SPACE_ROUNDS && !stopRequested; round++) {
            for (let i = 0; i < WOERTER_SPACE_PER_ROUND; i++) {
              if (stopRequested) break;
              dispatchWoerterKey(document, '\n');
              await new Promise(r => setTimeout(r, WOERTER_SPACE_GAP_MS));
            }
            advanced = await waitForWoerterLevelGone(WOERTER_ROUND_WAIT_MS);
            if (advanced) break;
            if (round < WOERTER_SPACE_ROUNDS) {
              await new Promise(r => setTimeout(r, WOERTER_ROUND_WAIT_MS));
            }
          }
          if (advanced) {
            levelsPassed++;
            usedWords = new Set();
            lastCategory = '';
            candidates = [];
            dynamicFetching = false;
            failedCount = 0;
            continue;
          }
          logEvent('Blitzwissen 结算页无法通过，停止。', 'error');
          showStatus('Blitzwissen 结算页无法通过。', true);
          break;
        }

        if (!isBlitzwissenActive()) {
          logEvent('Blitzwissen 页面消失，共通过 ' + levelsPassed + ' 关。');
          break;
        }

        const wahl = document.querySelector('.bw-wahl');
        if (wahl && isVisible(wahl)) {
          ensureBlitzFocus();
          const bestIdx = pickBestBlitzCategoryIndex();
          const cards = [...document.querySelectorAll('.bw-wahl .bw-karte')];
          const chosenCard = cards[bestIdx];
          const chosenName = chosenCard?.querySelector('.bw-karte-name')?.textContent.replace(/\s+/g, ' ').trim() || '';
          logEvent('选择分类 ' + (bestIdx + 1) + '：' + chosenName);
          const flaeche = document.querySelector('.sp-flaeche') || document;
          dispatchWoerterKey(flaeche, String(bestIdx + 1));
          await new Promise(r => setTimeout(r, 450));
          if (document.querySelector('.bw-wahl') && isVisible(document.querySelector('.bw-wahl'))) {
            if (chosenCard) chosenCard.click();
            await new Promise(r => setTimeout(r, 450));
          }
          continue;
        }

        const lauf = document.querySelector('.bw-lauf');
        if (lauf && isVisible(lauf)) {
          ensureBlitzFocus();
          const category = readBlitzCategory();
          const flaeche = document.querySelector('.sp-flaeche') || document;

          if (category !== lastCategory) {
            logEvent('当前分类：' + category);
            lastCategory = category;
            wikiWords = [];
            wikiOnly = false;
            usedWords = new Set();
            candidates = [];
            dynamicFetching = false;
            failedCount = 0;

            const list = matchBlitzList(category);
            const examples = extractExampleWords(category);
            const merged = [...new Set([...examples, ...list])];
            candidates = merged.sort((a, b) => a.length - b.length);
            if (candidates.length > 0) {
              logEvent('本地候选词 ' + candidates.length + ' 个，后台同时查询维基百科…');
            } else {
              logEvent('本地无匹配，立即查询维基百科…');
            }

            dynamicFetching = true;
            const catSnapshot = category;
            fetchDynamicWords(category).then(extra => {
              if (catSnapshot !== lastCategory) return;
              dynamicFetching = false;
              if (extra.length >= 10) {
                wikiWords = extra;
                wikiOnly = true;
                logEvent('维基百科已连接，返回 ' + extra.length + ' 个词；优先使用维基词，本地词库作为备用。');
              } else if (extra.length > 0) {
                candidates = [...new Set([...candidates, ...extra])];
                logEvent('维基百科只返回 ' + extra.length + ' 个词（少于 10 个），仍以本地词库为主。', 'warn');
              } else {
                logEvent('维基百科未返回可用词。', 'warn');
              }
            }).catch(() => {
              if (catSnapshot === lastCategory) dynamicFetching = false;
            });
          }

          const progress = readBlitzProgress();
          if (progress.found >= progress.total) {
            logEvent('达到 ' + progress.found + '/' + progress.total + '，等待结算。');
            await new Promise(r => setTimeout(r, 400));
            continue;
          }

          let word = '';
          const takeWord = () => {
            while (candidates.length > 0) {
              const next = candidates.shift();
              if (next && !usedWords.has(next)) return next;
            }
            return '';
          };
          if (wikiOnly || failedCount >= 3) {
            const wikiWord = wikiWords.find(w => !usedWords.has(w));
            if (wikiWord) word = wikiWord;
          }
          if (!word) word = takeWord();
          if (!word && dynamicFetching) {
            for (let wait = 0; wait < 20 && dynamicFetching && !stopRequested; wait++) {
              await new Promise(r => setTimeout(r, 80));
            }
            word = takeWord();
          }

          if (!word) {
            logEvent('候选词耗尽，等待或结束。', 'warn');
            if (failedCount > 10) break;
            failedCount++;
            await new Promise(r => setTimeout(r, 200));
            continue;
          }

          await clearBlitzField(flaeche);
          logEvent('输入第 ' + (progress.found + 1) + '/' + progress.total + ' 个词：' + word);

          for (const ch of word) {
            if (stopRequested) throw new Error('Automation stopped.');
            dispatchWoerterKey(flaeche, ch);
            await new Promise(r => setTimeout(r, charDelay));
          }
          dispatchWoerterKey(flaeche, '\n');
          await new Promise(r => setTimeout(r, 140));

          const after = readBlitzProgress();
          if (after.found > progress.found) {
            usedWords.add(word);
            failedCount = 0;
            logEvent('命中！进度 ' + after.found + '/' + after.total + '。');
          } else {
            usedWords.add(word);
            failedCount++;
            logEvent('未命中：' + word, 'warn');
            await clearBlitzField(flaeche);
            if (failedCount > 25) {
              logEvent('连续未命中过多，停止。', 'error');
              showStatus('Blitzwissen 连续未命中，已停止。', true);
              break;
            }
          }
          continue;
        }

        await new Promise(r => setTimeout(r, 100));
      }

      logEvent('Blitzwissen 结束，共通过 ' + levelsPassed + ' 关。');
      showStatus('Blitzwissen：' + levelsPassed + ' 关');
    } catch (e) {
      if (stopRequested) {
        logEvent('Blitzwissen 被停止。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('Blitzwissen 出错：' + e.message, 'error');
        showStatus(e.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
    }
  }

  // ============================================================

  document.addEventListener('keydown', event => {
    if (spaceStopEnabled && event.isTrusted &&
        (event.code === 'Space' || event.key === ' ') && typing &&
        !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      stopRequested = true;
      logEvent('收到真实空格按键，正在停止自动运行。', 'warn');
      showStatus('Stopping automation…');
      return;
    }

    if (typing) {
      if (event.isTrusted && !event.repeat &&
          ['1', '2', '3'].includes(event.key) &&
          !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        logEvent('收到按键 ' + event.key + '，但自动流程仍在运行，没有重复启动。', 'warn');
        showStatus('Automation is already running. Press Space to stop.');
      }
      return;
    }

    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
      return;
    }

    let mode = null;
    if (event.key === '1' && key1Enabled) {
      mode = 'single';
    } else if (event.key === '2' && autoRunKey2) {
      mode = 'finish';
    } else if (event.key === '3' && key3Enabled) {
      mode = 'continue';
    }
    if (!mode) {
      return;
    }

    // ★ Wörterregen 分支
    if (isWoerterregenActive()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'continue' || mode === 'finish') {
        void runWoerterregen();
      } else {
        showStatus('Wörterregen 请按 3 启动自动输入。');
      }
      return;
    }

    // ★ Duell / Rennen 分支
    if (isDuellActive()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'continue' || mode === 'finish') {
        void runDuell();
      } else {
        showStatus('Duell / Rennen 请按 3 启动自动输入。');
      }
      return;
    }

    // ★ Tresor 分支
    if (isTresorActive()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'continue' || mode === 'finish') {
        void runTresor();
      } else {
        showStatus('Tresor 请按 3 启动自动输入。');
      }
      return;
    }

    // ★ Blitzwissen 分支
    if (isBlitzwissenActive()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'continue' || mode === 'finish') {
        void runBlitzwissen();
      } else {
        showStatus('Blitzwissen 请按 3 启动自动输入。');
      }
      return;
    }

    if (document.querySelector('.ef-karte')) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'finish') {
        logEvent('新键练习只接受快捷键 1 和 3；按 2 不会启动。', 'warn');
        showStatus('New-key practice supports 1 and 3 only.');
      } else {
        void runEfLesson(mode);
      }
      return;
    }

    const progress = readProgress();
    if (mode !== 'single' && !progress) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      showStatus('Could not read the exercise part count from .tf-lauf.', true);
      return;
    }

    const text = readLessonText();
    if (!text) {
      showStatus('No visible .tf-aktuell or .tf-rest lesson text was found.', true);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    void runLesson(mode, text, progress);
  }, true);
})();