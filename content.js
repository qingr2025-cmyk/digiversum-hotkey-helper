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
    } else if (character === 'ö' || character === 'Ö') {
      code = 'Semicolon';
      shiftKey = character === 'Ö';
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

    if (character === '\n') {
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

    const keyName = character === '\n' ? 'Enter' : character;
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
    target.dispatchEvent(build('keypress'));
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
  //  Duell 自动玩（对战打字游戏）
  // ============================================================

  function isDuellActive() {
    return !!document.querySelector('.sp-duell') ||
           !!document.querySelector('.duell-feld');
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
    try {
      const typeDelayMs = await readTypeDelay();
      logEvent('开始 Duell 自动输入。');
      let loopGuard = 0;
      let totalTyped = 0;
      let levelsPassed = 0;
      let idleSince = Date.now();

      while (!stopRequested && loopGuard < 200000) {
        loopGuard++;

        if (isWoerterResultScreenVisible()) {
          const levelLabel = readWoerterLevelLabel();
          logEvent('Duell 结算页：' + (levelLabel || '未知关卡') + '，用回车继续。');

          let advanced = false;
          for (let round = 1; round <= WOERTER_SPACE_ROUNDS && !stopRequested; round++) {
            for (let i = 0; i < WOERTER_SPACE_PER_ROUND; i++) {
              if (stopRequested) break;
              dispatchWoerterKey(document, '\n');
              await new Promise(r => setTimeout(r, WOERTER_SPACE_GAP_MS));
            }
            logEvent('Duell 结算页第 ' + round + '/' + WOERTER_SPACE_ROUNDS +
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

          logEvent('Duell 结算页无法通过，停止。', 'error');
          showStatus('Duell 结算页无法通过。', true);
          break;
        }

        if (!isDuellActive()) {
          logEvent('Duell 页面消失，共通过 ' + levelsPassed + ' 局。');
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

      logEvent('Duell 结束，共输入 ' + totalTyped + ' 字符，通过 ' + levelsPassed + ' 局。');
      showStatus('Duell：' + totalTyped + ' 字符 / ' + levelsPassed + ' 局');
    } catch (e) {
      if (stopRequested) {
        logEvent('Duell 被停止。', 'warn');
        showStatus('Stopped by Space.');
      } else {
        logEvent('Duell 出错：' + e.message, 'error');
        showStatus(e.message, true);
      }
    } finally {
      typing = false;
      stopRequested = false;
    }
  }

  // ============================================================
  //  Tresor knacken 自动玩（记忆序列 / Simon-Says）
  //   - 只记 data-z='an' 的序列项；dran / falsch / zu 跳过
  //   - 按 kappe 显示的字符（L/G/R/Z...）重放，避免布局/位置混淆
  //   - 每发一个键检查 falsch，按错立刻停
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
          replayAttempted = false;   // ★ 状态变化时允许下一轮重放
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
          sequence = [];   // ★ 立即清空原数组，等下一轮重新记录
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

    // ★ Duell 分支
    if (isDuellActive()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (mode === 'continue' || mode === 'finish') {
        void runDuell();
      } else {
        showStatus('Duell 请按 3 启动自动输入。');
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