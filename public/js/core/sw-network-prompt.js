// Page-side handler for the service worker's "internet seems flaky, keep
// waiting?" prompt. When a fetch times out (~4s) the SW posts
// KEEP_WAITING_PROMPT on a MessageChannel; we show a small non-blocking toast
// (styled by #swNetworkToast in dark-theme.css) with "Keep waiting" /
// "Use offline". The toast stays up until the user chooses — there is no
// auto-dismiss, so the request never falls back without explicit consent.
(function initNetworkPrompt() {
  if (!('serviceWorker' in navigator)) return;

  let toastEl = null;

  function ensureToast() {
    if (toastEl) return toastEl;
    toastEl = document.createElement('div');
    toastEl.id = 'swNetworkToast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.style.display = 'none';
    document.body.appendChild(toastEl);
    return toastEl;
  }

  function hideToast() {
    if (toastEl) toastEl.style.display = 'none';
  }

  // Show the toast and resolve with the user's choice. The toast stays up
  // until the user taps "Keep waiting" or "Use offline".
  function promptKeepWaiting() {
    return new Promise((resolve) => {
      const el = ensureToast();
      el.innerHTML = '';
      el.style.display = 'flex';

      const msg = document.createElement('span');
      msg.className = 'sw-network-msg';
      msg.textContent = 'Internet seems flaky, keep waiting?';

      const keepBtn = document.createElement('button');
      keepBtn.type = 'button';
      keepBtn.className = 'btn';
      keepBtn.textContent = 'Keep waiting';

      const offlineBtn = document.createElement('button');
      offlineBtn.type = 'button';
      offlineBtn.className = 'btn btn-quiet';
      offlineBtn.textContent = 'Use offline';

      let done = false;
      function finish(value) {
        if (done) return;
        done = true;
        hideToast();
        resolve(value);
      }

      keepBtn.addEventListener('click', () => finish(true));
      offlineBtn.addEventListener('click', () => finish(false));

      el.appendChild(msg);
      el.appendChild(keepBtn);
      el.appendChild(offlineBtn);
    });
  }

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.type !== 'KEEP_WAITING_PROMPT') return;
    const port = event.ports && event.ports[0];
    if (!port) return;
    promptKeepWaiting().then((keepWaiting) => {
      try {
        port.postMessage({ keepWaiting: keepWaiting });
      } catch (e) {
        // Port may already be closed; nothing else to do.
      }
    });
  });
})();