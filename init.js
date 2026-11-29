// ─────────────────────────────────────────────────────────────────────────────
// INITIALIZATION & EVENT LISTENERS
// ─────────────────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => {
  RD.init();
  const bubblePanel = document.getElementById('ag-circle-panel');
  const bubbleBody = document.getElementById('futures-bubble-body');
  const bubbleMetrics = document.getElementById('bubble-metrics');
  if (bubblePanel && bubbleBody) bubbleBody.appendChild(bubblePanel);
  if (bubbleMetrics && bubbleBody) bubbleBody.appendChild(bubbleMetrics);

  const today = new Date();
  const oneDayAgo = new Date(today);
  oneDayAgo.setDate(today.getDate() - 1);
  const localDateValue = date => {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 10);
  };
  document.getElementById('chart-history-from').value = localDateValue(oneDayAgo);
  document.getElementById('chart-history-to').value = localDateValue(today);
  document.getElementById('replay-date').value = localDateValue(today);
  document.getElementById('sr-date-from').value = localDateValue(oneDayAgo);
  document.getElementById('sr-date-to').value = localDateValue(today);

  restoreActiveSubscriptionsState();

  // ── Restore token from sessionStorage (survives refresh, clears on tab close) ──
  const defaultToken = 'eyJ0eXAiOiJKV1QiLCJrZXlfaWQiOiJza192MS4wIiwiYWxnIjoiSFMyNTYifQ.eyJzdWIiOiIyOENTTEUiLCJqdGkiOiI2YjA5OWFjNWExY2FlNTEzNmQ5M2FhNzYiLCJpc011bHRpQ2xpZW50IjpmYWxzZSwiaXNQbHVzUGxhbiI6ZmFsc2UsImlzRXh0ZW5kZWQiOnRydWUsImlhdCI6MTc5NTc5MTU1NywiaXNzIjoidWRhcGktZ2F0ZXdheS1zZXJ2aWNlIiwiZXhwIjoxODI3MzUyODAwfQ.yQyYGuHlk5rjJu0rBZs_eZfuRZMAnF85rNBkkjob83s';
  const savedToken = sessionStorage.getItem('upstox_token') || defaultToken;
  if (savedToken) {
    const inp = document.getElementById('token-input');
    inp.value = savedToken;
    document.getElementById('tok-msg').textContent = 'Token restored — save when connected';
  }

  // Ctrl + Left-click → add / remove nearest horizontal line
  document.getElementById('chart-con').addEventListener('click', e => {
    if (RD.isDrawing() || !e.ctrlKey || !lwChart || !cSeries) return;
    const rect  = document.getElementById('lw-chart').getBoundingClientRect();
    const y     = e.clientY - rect.top;
    const price = cSeries.coordinateToPrice(y);
    if (price == null) return;
    if (!removeNearestHLine(e.clientY, rect)) addHLine(price);
  });

  // Ctrl + C → clear all horizontal lines
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.key === 'c') {
      if (hLines.length === 0) return;
      e.preventDefault();
      clearAllLines();
    }
  });

  connectWS();
});
