(() => {
  'use strict';

  const DEFAULT_TYPE_DELAY_MS = 60;
  let typing = false;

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

    // A containing tf-rest can already hold the text of nested spans. Keep
    // only outermost matching nodes so each character appears exactly once.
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
      .replace(new RegExp(` *${enterMarker} *`, 'g'), '\n');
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
      code = `Key${character.toUpperCase()}`;
      shiftKey = character !== character.toLowerCase();
    } else if (/^[0-9]$/.test(character)) {
      code = `Digit${character}`;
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

  async function typeLessonText(target, text, useTextField) {
    if (typing) return;
    typing = true;
    try {
      const typeDelayMs = await readTypeDelay();
      for (const character of text) {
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
      showStatus(`Sent ${text.length} characters from the Digiversum lesson.`);
    } catch (error) {
      showStatus(error.message, true);
    } finally {
      typing = false;
    }
  }

  document.addEventListener('keydown', event => {
    if (typing) return;
    if (event.key !== '1' || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
      return;
    }

    const target = document.activeElement;
    const text = readLessonText();
    if (!text) {
      showStatus('No visible .tf-aktuell or .tf-rest lesson text was found.', true);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    void typeLessonText(target, text, isEditable(target));
  }, true);
})();
