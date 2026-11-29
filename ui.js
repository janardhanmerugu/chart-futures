// ─────────────────────────────────────────────────────────────────────────────
// UI CONTROLS & BUTTONS
// ─────────────────────────────────────────────────────────────────────────────

// ──── Bubble Control ────
function toggleSymbolDrawer() {
  const drawer = document.getElementById('symbol-drawer');
  const toggle = document.getElementById('symbol-drawer-toggle');
  if (!drawer || !toggle) return;
  const collapsed = drawer.classList.toggle('collapsed');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  const chevron = toggle.querySelector('.symbol-drawer-chevron');
  if (chevron) chevron.textContent = collapsed ? '+' : '−';
}

function setCandlesVisible(visible) {
  candlesOn = Boolean(visible);
  if (cSeries) cSeries.applyOptions({visible: candlesOn});
  if (vSeries) vSeries.applyOptions({visible: candlesOn});
  const checkbox = document.getElementById('candles-toggle');
  if (checkbox) checkbox.checked = candlesOn;
}

function toggleCandles() {
  setCandlesVisible(!candlesOn);
}

function setBubblesVisible(visible) {
  bubOn = Boolean(visible);
  const checkbox = document.getElementById('bubbles-toggle');
  if (checkbox) checkbox.checked = bubOn;
  const btn = document.getElementById('bubBtn');
  if (btn) {
    btn.textContent = bubOn ? '● ON' : '○ OFF';
    btn.classList.toggle('off', !bubOn);
  }
  AGBUB.draw();
}

function toggleBubbles() {
  setBubblesVisible(!bubOn);
}

let bubbleRefreshRequestId = 0;
let bubbleRefreshPending = false;

function refreshBubbles() {
  const button = document.getElementById('bub-refresh-btn');
  if (!selSym) {
    showAlert('warn', '⚠ Select and load an instrument before refreshing bubbles.');
    return;
  }
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showAlert('err', '⚠ Connect to the server before refreshing bubbles.');
    return;
  }
  const startDate = document.getElementById('chart-history-from').value;
  const endDate = document.getElementById('chart-history-to').value;
  if (!startDate || !endDate || startDate > endDate) {
    showAlert('warn', '⚠ Choose a valid chart history date range.');
    return;
  }
  if (bubbleRefreshPending) return;

  bubbleRefreshPending = true;
  const requestId = ++bubbleRefreshRequestId;
  if (button) {
    button.disabled = true;
    button.textContent = '…';
  }
  ws.send(JSON.stringify({
    type: 'load_bubble_history',
    instrument: selSym,
    start_date: startDate,
    end_date: endDate,
    request_id: requestId,
  }));
}

function finishBubbleRefresh(requestId) {
  if (requestId !== bubbleRefreshRequestId) return false;
  bubbleRefreshPending = false;
  const button = document.getElementById('bub-refresh-btn');
  if (button) {
    button.disabled = false;
    button.textContent = '↻';
  }
  return true;
}

function cancelBubbleRefresh() {
  if (!bubbleRefreshPending) return;
  bubbleRefreshRequestId++;
  bubbleRefreshPending = false;
  const button = document.getElementById('bub-refresh-btn');
  if (button) {
    button.disabled = false;
    button.textContent = '↻';
  }
}

function applyBubbleHistory(msg) {
  if (!finishBubbleRefresh(msg.request_id)) return;
  if (msg.instrument !== selSym) return;

  const ticks = Array.isArray(msg.ticks) ? msg.ticks : [];
  const latestHistoryTime = ticks.reduce(
    (latest, tick) => Math.max(latest, Number(tick.timestamp) || 0), 0,
  );
  const rangeStart = Date.parse(`${msg.start_date}T00:00:00+05:30`);
  const rangeEnd = Date.parse(`${msg.end_date}T00:00:00+05:30`) + 86400000;
  const liveItems = AGBUB.items.filter(item =>
    item.source === 'live' &&
    item.timeMs >= rangeStart && item.timeMs < rangeEnd,
  );
  const livePrevVtt = AGBUB.prevVtt;
  const livePrevTime = AGBUB.prevTimeEpochMs;

  AGBUB.clear();
  ticks.forEach(t => AGBUB.push(
    t.ltp, t.best_ask, t.best_bid, t.vtt, t.timestamp, false, t.contracts,
  ));
  const existingTicks = new Set(AGBUB.items.map(item =>
    `${item.timeMs}:${item.ltp}:${item.contracts}:${item.type}`,
  ));
  liveItems.forEach(item => {
    const key = `${item.timeMs}:${item.ltp}:${item.contracts}:${item.type}`;
    if (!existingTicks.has(key)) {
      AGBUB.items.push(item);
      existingTicks.add(key);
    }
  });
  if (AGBUB.items.length > AGBUB.MAX) {
    AGBUB.items.splice(0, AGBUB.items.length - AGBUB.MAX);
  }
  if (livePrevTime != null && livePrevTime >= latestHistoryTime) {
    AGBUB.prevVtt = livePrevVtt;
    AGBUB.prevTimeEpochMs = livePrevTime;
  }
  const bubbleCount = document.getElementById('s-bubs');
  if (bubbleCount) bubbleCount.textContent = AGBUB.items.length;
  AGBUB.draw();

  showAlert(ticks.length ? 'ok' : 'warn', ticks.length
    ? `✅ Refreshed bubbles from ${ticks.length} saved ticks (${AGBUB.items.length} visible bubbles).`
    : '⚠ No saved ticks found for the selected instrument and date range.');
}

function applyBubbleHistoryError(msg) {
  if (!finishBubbleRefresh(msg.request_id)) return;
  showAlert('err', '⚠ Bubble refresh failed: ' + (msg.message || 'unknown error'), false);
}

// ──── Crosshair Mode ────
let crosshairMagnet = false;
function toggleCrosshair() {
  crosshairMagnet = !crosshairMagnet;
  const btn = document.getElementById('xhair-btn');
  if (lwChart) lwChart.applyOptions({ crosshair: { mode: crosshairMagnet ? 1 : 0 } });
  btn.textContent  = crosshairMagnet ? '🧲 Magnet' : '✥ Free';
  btn.style.borderColor = crosshairMagnet ? 'var(--accent)' : 'var(--muted)';
  btn.style.color       = crosshairMagnet ? 'var(--accent)' : 'var(--muted)';
}

// ──── Horizontal Lines ────
let hLines = [];
let priceZones = [];
let priceZoneLines = [];
let priceZonesVisible = false;

function addHLine(price) {
  if (!cSeries) return;
  const pl = cSeries.createPriceLine({
    price,
    color: '#ffe033cc',
    lineWidth: 1,
    lineStyle: 2,
    axisLabelVisible: true,
    title: '',
  });
  hLines.push({ priceLine: pl, price, type: 'H-Line' });
  updateSRLineCount();
}

function removeNearestHLine(clientY, rect) {
  if (!cSeries || hLines.length === 0) return false;
  const SNAP_PX = 6;
  let closest = null, minDiff = Infinity, idx = -1;
  hLines.forEach((h, i) => {
    const lineY = cSeries.priceToCoordinate(h.price);
    if (lineY == null) return;
    const diff = Math.abs((clientY - rect.top) - lineY);
    if (diff <= SNAP_PX && diff < minDiff) { minDiff = diff; closest = h; idx = i; }
  });
  if (closest) {
    cSeries.removePriceLine(closest.priceLine);
    hLines.splice(idx, 1);
    updateSRLineCount();
    return true;
  }
  return false;
}

function clearAllLines() {
  if (!cSeries) {
    updateSRLineCount();
    return;
  }
  hLines.forEach(h => cSeries.removePriceLine(h.priceLine));
  hLines = [];
  updateSRLineCount();
}

function addSupportLevel() {
  addSRLevel('Support', 'support-price', '#00e676');
}

function addResistanceLevel() {
  addSRLevel('Resistance', 'resistance-price', '#ff3d5a');
}

function loadPriceZones() {
  const minimumVttLots = Number(document.getElementById('sr-volume-threshold')?.value);
  const status = document.getElementById('sr-zone-status');
  if (!selSym) {
    if (status) status.textContent = 'Select an instrument and load a chart.';
    return;
  }
  if (!Number.isInteger(minimumVttLots) || minimumVttLots < 1) {
    showAlert('warn', '⚠ Enter a valid minimum VTT.');
    return;
  }
  const startDate = document.getElementById('sr-date-from')?.value;
  const endDate = document.getElementById('sr-date-to')?.value;
  if (!startDate || !endDate || startDate > endDate) {
    showAlert('warn', '⚠ Choose a valid support/resistance date range.');
    return;
  }
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    if (status) status.textContent = 'Connect to the server first.';
    return;
  }
  const threshold = minimumVttLots * LOT_SIZE;
  if (status) status.textContent = 'Loading price zones…';
  ws.send(JSON.stringify({
    type: 'get_price_zones', instrument: selSym, volume_threshold: threshold,
    start_date: startDate, end_date: endDate,
  }));
}

function renderPriceZones(message) {
  const list = document.getElementById('sr-zone-list');
  const status = document.getElementById('sr-zone-status');
  if (!list || !status) return;
  removePriceZoneLines();
  priceZonesVisible = false;
  const toggle = document.getElementById('sr-show-toggle');
  if (toggle) toggle.textContent = 'Show';
  list.textContent = '';
  const zones = Array.isArray(message.zones) ? message.zones : [];
  priceZones = zones.map(zone => ({...zone, selected: false})).sort((a, b) =>
    (Number(b.weightage) || 0) - (Number(a.weightage) || 0) ||
    (Number(b.total_vtt) || 0) - (Number(a.total_vtt) || 0)
  );
  const dateRange = message.start_date && message.end_date
    ? `${message.start_date} to ${message.end_date}`
    : 'last day';
  status.textContent = zones.length
    ? `${zones.length} zones • ${message.instrument} • ${dateRange}`
    : 'No high-volume price zones found.';
  priceZones.forEach((zone) => {
    const row = document.createElement('div');
    row.className = 'sr-zone-row';
    const price = document.createElement('strong');
    price.textContent = Number(zone.price).toFixed(2);
    const vtt = document.createElement('span');
    vtt.textContent = (Number(zone.total_vtt) / LOT_SIZE).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const weightage = document.createElement('span');
    weightage.textContent = Number(zone.weightage).toLocaleString('en-IN');
    const select = document.createElement('input');
    select.type = 'checkbox';
    select.className = 'sr-zone-check';
    select.title = 'Select price zone';
    select.setAttribute('aria-label', `Select price zone ${price.textContent}`);
    select.addEventListener('change', () => {
      zone.selected = select.checked;
      row.classList.toggle('selected', select.checked);
      updatePriceZoneSelectAll();
      if (priceZonesVisible) {
        removePriceZoneLines();
        showSelectedPriceZoneLines();
      }
    });
    row.append(price, vtt, weightage, select);
    list.appendChild(row);
  });
  const selectAll = document.getElementById('sr-zone-select-all');
  if (selectAll) {
    selectAll.checked = true;
    selectAll.onchange = () => setAllPriceZonesSelected(selectAll.checked);
  }
  setAllPriceZonesSelected(true);
}

function setAllPriceZonesSelected(selected) {
  priceZones.forEach(zone => { zone.selected = selected; });
  const selectAll = document.getElementById('sr-zone-select-all');
  if (selectAll) {
    selectAll.checked = selected;
    selectAll.indeterminate = false;
  }
  document.querySelectorAll('#sr-zone-list .sr-zone-check').forEach(input => {
    input.checked = selected;
    input.closest('.sr-zone-row')?.classList.toggle('selected', selected);
  });
  if (priceZonesVisible) {
    removePriceZoneLines();
    showSelectedPriceZoneLines();
  }
}

function updatePriceZoneSelectAll() {
  const selectAll = document.getElementById('sr-zone-select-all');
  if (!selectAll || !priceZones.length) return;
  const selectedCount = priceZones.filter(zone => zone.selected).length;
  selectAll.checked = selectedCount === priceZones.length;
  selectAll.indeterminate = selectedCount > 0 && selectedCount < priceZones.length;
}

function removePriceZoneLines() {
  priceZoneLines.forEach(line => cSeries?.removePriceLine(line.priceLine));
  hLines = hLines.filter(line => !priceZoneLines.includes(line));
  priceZoneLines = [];
}

function showSelectedPriceZoneLines() {
  if (!cSeries) return;
  const maxWeight = Math.max(1, ...priceZones.map(zone => Number(zone.weightage) || 0));
  priceZones.filter(zone => zone.selected).forEach(zone => {
    const weight = Math.max(0, Number(zone.weightage) || 0);
    const priceLine = cSeries.createPriceLine({
      price: Number(zone.price),
      color: '#ffe033cc',
      lineWidth: Math.max(1, Math.ceil((weight / maxWeight) * 4)),
      lineStyle: 0,
      axisLabelVisible: true,
      title: 'Zone',
    });
    const line = {priceLine, price: Number(zone.price), type: 'Zone'};
    priceZoneLines.push(line);
    hLines.push(line);
  });
}

function togglePriceZoneLines() {
  const toggle = document.getElementById('sr-show-toggle');
  if (priceZonesVisible) {
    removePriceZoneLines();
    priceZonesVisible = false;
    if (toggle) toggle.textContent = 'Show';
    return;
  }
  if (!cSeries) {
    showAlert('warn', '⚠ Load a chart before showing price zones.');
    return;
  }
  if (!priceZones.some(zone => zone.selected)) {
    showAlert('warn', '⚠ Select at least one price zone.');
    return;
  }
  showSelectedPriceZoneLines();
  priceZonesVisible = true;
  if (toggle) toggle.textContent = 'Hide';
}

function addSRLevel(type, inputId, color) {
  const input = document.getElementById(inputId);
  const price = Number(input?.value);
  if (!Number.isFinite(price) || price <= 0) {
    showAlert('warn', `⚠ Enter a valid ${type.toLowerCase()} price.`);
    input?.focus();
    return;
  }
  if (!cSeries) {
    showAlert('warn', '⚠ Load a chart before adding levels.');
    return;
  }
  const priceLine = cSeries.createPriceLine({
    price,
    color,
    lineWidth: 2,
    lineStyle: 0,
    axisLabelVisible: true,
    title: type === 'Support' ? 'S' : 'R',
  });
  hLines.push({ priceLine, price, type });
  input.value = '';
  updateSRLineCount();
}

function updateSRLineCount() {
  const count = document.getElementById('sr-line-count');
  if (count) count.textContent = hLines.length;
}

function toggleRightDrawer() {
  const drawer = document.getElementById('right-drawer');
  const toggle = document.getElementById('right-drawer-toggle');
  const open = drawer.classList.toggle('collapsed');
  toggle.classList.toggle('collapsed', open);
  toggle.textContent = open ? '‹' : '›';
  setTimeout(() => {
    if (lwChart) {
      const con = document.getElementById('chart-con');
      lwChart.resize(Math.max(con.clientWidth, 200), Math.max(con.clientHeight, 200));
      if (typeof AGBUB !== 'undefined') AGBUB.draw();
    }
  }, 280);
}

function applyResponsiveLayout() {
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  const drawer = document.getElementById('side-drawer');
  const drawerToggle = document.getElementById('drawer-toggle');
  const rightDrawer = document.getElementById('right-drawer');
  const rightDrawerToggle = document.getElementById('right-drawer-toggle');

  if (!drawer || !drawerToggle || !rightDrawer || !rightDrawerToggle) return;

  if (mobile) {
    drawer.classList.add('collapsed');
    drawerToggle.classList.add('collapsed');
    drawerToggle.textContent = '›';
    rightDrawer.classList.add('collapsed');
    rightDrawerToggle.classList.add('collapsed');
    rightDrawerToggle.textContent = '‹';
  } else {
    drawer.classList.remove('collapsed');
    drawerToggle.classList.remove('collapsed');
    drawerToggle.textContent = '‹';
    rightDrawer.classList.remove('collapsed');
    rightDrawerToggle.classList.remove('collapsed');
    rightDrawerToggle.textContent = '›';
  }

  setTimeout(() => {
    const con = document.getElementById('chart-con');
    if (lwChart && con) {
      lwChart.resize(Math.max(con.clientWidth, 200), Math.max(con.clientHeight, 100));
    }
    if (typeof AGBUB !== 'undefined') AGBUB.draw();
  }, 50);
}

function toggleRightPanel(panelId) {
  const panel = document.getElementById(panelId);
  const body = panel?.querySelector('.right-panel-body');
  const title = panel?.querySelector('.right-panel-title');
  if (!panel || !body || !title) return;
  const collapsed = panel.classList.toggle('panel-collapsed');
  title.setAttribute('aria-expanded', String(!collapsed));
  body.hidden = collapsed;
  const chevron = title.querySelector('.panel-chevron');
  if (chevron) chevron.textContent = collapsed ? '+' : '−';
  if (panelId === 'active-subscriptions-panel') {
    sessionStorage.setItem('active_subscriptions_collapsed', String(collapsed));
  }
}

// ──── Token Management ────
function toggleTokenVis() {
  const i=document.getElementById('token-input'), b=document.getElementById('showHideBtn');
  i.type = i.type==='password' ? 'text' : 'password';
  b.textContent = i.type==='password' ? 'Show' : 'Hide';
}

function saveToken() {
  const t=document.getElementById('token-input').value.trim();
  const password=document.getElementById('token-store-password').value;
  if(!t){setTok(false,'Token cannot be empty.');return;}
  if(!password){showAlert('err','⚠ Enter the server token password.');return;}
  if(!ws||ws.readyState!==WebSocket.OPEN){showAlert('err','⚠ Connect to server first.');return;}
  safeCall(() => {
    ws.send(JSON.stringify({type:'save_token',token:t,password}));
  });
}

function fetchSavedToken() {
  const password=document.getElementById('token-store-password').value;
  if(!password){showAlert('err','⚠ Enter the server token password.');return;}
  if(!ws||ws.readyState!==WebSocket.OPEN){showAlert('err','⚠ Connect to server first.');return;}
  safeCall(() => {
    ws.send(JSON.stringify({type:'get_saved_token',password}));
  });
}

function clearToken() {
  document.getElementById('token-input').value='';
  document.getElementById('token-input').className='';
  sessionStorage.removeItem('upstox_token');
  tokSaved=false; setTok(null,'Token cleared.');
  document.getElementById('loadBtn').disabled=true;
  document.getElementById('clearTokenBtn').disabled=true;
}

function setTok(ok, msg) {
  const dot=document.getElementById('tok-dot'), txt=document.getElementById('tok-msg'), inp=document.getElementById('token-input');
  txt.textContent=msg;
  if(ok===true) {
    dot.className='ok'; inp.className='tok-ok'; tokSaved=true;
    sessionStorage.setItem('upstox_token', inp.value.trim());
    document.getElementById('loadBtn').disabled=false;
    document.getElementById('clearTokenBtn').disabled=false;
  }
  else if(ok===false) {
    dot.className='fail'; inp.className='tok-fail'; tokSaved=false;
    sessionStorage.removeItem('upstox_token');
    document.getElementById('loadBtn').disabled=true;
  }
  else { dot.className=''; inp.className=''; }
}

// ──── Futures ────
const futKeys = { nf: null, bnf: null };

function loadFutures() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  setFutBtn('nf',  null, 'loading…');
  setFutBtn('bnf', null, 'loading…');
  document.getElementById('fbtn-nf').disabled  = true;
  document.getElementById('fbtn-bnf').disabled = true;
  ws.send(JSON.stringify({ type: 'get_futures' }));
}

function setFutBtn(pfx, key, expLabel) {
  const btn = document.getElementById('fbtn-' + pfx);
  const fe  = document.getElementById('fe-' + pfx);
  if (!btn || !fe) return;
  fe.textContent = expLabel || '—';
  if (key) {
    futKeys[pfx]    = key;
    btn.disabled    = false;
    btn.title       = key;
  } else {
    btn.disabled    = !key && expLabel !== 'loading…' ? false : true;
  }
}

function pickFut(pfx) {
  const key = futKeys[pfx];
  if (!key) return;
  stopReplayForSelectionChange();
  document.querySelectorAll('.fbtn,.sbtn').forEach(b => b.classList.remove('active'));
  document.getElementById('fbtn-' + pfx).classList.add('active');
  document.getElementById('custom-sym').value = '';
  selSym = key;
  applyLotSizeForSelection(pfx);
}

function renderFutures(data) {
  const map = { nifty: 'nf', banknifty: 'bnf' };
  let anyOk = false;
  for (const [key, info] of Object.entries(data)) {
    const pfx = map[key];
    if (!pfx) continue;
    const cur = info.contracts && info.contracts[0];
    if (cur) {
      setFutBtn(pfx, cur.instrument_key, cur.expiry_str);
      anyOk = true;
    } else {
      setFutBtn(pfx, null, '⚠ none');
      document.getElementById('fbtn-' + pfx).disabled = true;
    }
  }
  document.getElementById('fut-reload-btn').disabled = false;
}

function onFuturesError(msg) {
  setFutBtn('nf',  null, '⚠ error');
  setFutBtn('bnf', null, '⚠ error');
  document.getElementById('fbtn-nf').disabled  = true;
  document.getElementById('fbtn-bnf').disabled = true;
  document.getElementById('fut-reload-btn').disabled = false;
  showAlert('err', '⚠ Futures fetch failed: ' + (msg || 'unknown'), false);
}

// ──── Symbol / Interval ────
function applyLotSizeForSelection(value) {
  const v = String(value || '').toLowerCase();
  if (v.includes('bank') || v.includes('bnf')) {
    LOT_SIZE = 30;
  } else if (v.includes('nifty') || v.includes('nf')) {
    LOT_SIZE = 65;
  }

  const input = document.getElementById('lot-size-input');
  if (input) input.value = LOT_SIZE;

  agbubMinContracts = Math.max(1, +document.getElementById('bub-min-contracts').value || 1) * LOT_SIZE;
  if (typeof AGBUB?.draw === 'function') AGBUB.draw();
}

function pickSym(k,btn) {
  stopReplayForSelectionChange();
  selSym = k;
  document.getElementById('custom-sym').value = '';
  document.querySelectorAll('.sbtn,.fbtn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  applyLotSizeForSelection(k);
}

function pickIv(v) {
  stopReplayForSelectionChange();
  selIv = v;
  document.querySelectorAll('.ivbtn').forEach(b => b.classList.toggle('active', +b.dataset.iv === v));
}
function loadSym() {
  const c=document.getElementById('custom-sym').value.trim();
  if(c){selSym=c; document.querySelectorAll('.sbtn').forEach(b=>b.classList.remove('active'));}
  if(!selSym){showAlert('warn','⚠ Select or type a symbol first.');return;}
  if(!tokSaved){showAlert('err','⚠ Save your Access Token first.');return;}
  if(!ws||ws.readyState!==WebSocket.OPEN){showAlert('err','⚠ Not connected. Click Connect.');return;}
  const startDate = document.getElementById('chart-history-from').value;
  const endDate = document.getElementById('chart-history-to').value;
  if (!startDate || !endDate || startDate > endDate) {
    showAlert('warn','⚠ Choose a valid chart history date range.'); return;
  }
  if (replayState !== 'idle') {
    ws.send(JSON.stringify({type: 'replay_stop'}));
    setReplayState('idle', 'Loading live chart…');
  }
  clearAlerts();
  aggBucket = null;
  clearLastPriceLine();
  applyLotSizeForSelection(selSym);
  historyReadyForSubscribe = false;
  VP.setInstrument(selSym);
  VP.reset();
  RD.clear();
  if (lwChart) {
    cData=[]; vData=[]; cMap={};
    cSeries.setData([]); vSeries.setData([]);
  }
  showAlert('info', `Loading ${startDate} to ${endDate} ${ivLabel(selIv)} history…`, false);
  ws.send(JSON.stringify({
    type: 'load_symbol_history', instrument: selSym, interval: selIv,
    start_date: startDate, end_date: endDate,
  }));
}

let replayState = 'idle';
let replayTickCount = 0;

function setReplayState(state, message) {
  replayState = state;
  const start = document.getElementById('replay-start-btn');
  const pause = document.getElementById('replay-pause-btn');
  const stop = document.getElementById('replay-stop-btn');
  const status = document.getElementById('replay-status');
  const active = state === 'loading' || state === 'playing' ||
    state === 'paused' || state === 'stopping';
  if (start) start.disabled = active;
  const date = document.getElementById('replay-date');
  const speed = document.getElementById('replay-speed');
  if (date) date.disabled = active;
  if (speed) speed.disabled = state !== 'playing' && state !== 'paused';
  if (pause) {
    const canPause = state === 'playing' || state === 'paused';
    pause.hidden = !canPause;
    pause.disabled = !canPause;
    pause.textContent = state === 'paused' ? '▶ Resume' : 'Ⅱ Pause';
  }
  if (stop) stop.disabled = !active || state === 'stopping';
  if (status) {
    status.textContent = message || 'Select a futures contract and date.';
    status.classList.toggle('error', state === 'error');
    status.classList.toggle('active', state === 'loading' || state === 'playing' || state === 'paused');
  }
}

function startReplay() {
  if (!selSym) {
    showAlert('warn', '⚠ Select a futures contract before starting replay.');
    return;
  }
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showAlert('err', '⚠ Connect to the server before starting replay.');
    return;
  }
  const date = document.getElementById('replay-date').value;
  if (!date) {
    showAlert('warn', '⚠ Choose a trading date for replay.');
    return;
  }
  if (!lwChart && !initCharts()) return;
  clearAlerts();
  cancelBubbleRefresh();
  aggBucket = null;
  historyReadyForSubscribe = false;
  AGBUB.clear();
  VP.setInstrument(selSym);
  VP.reset();
  RD.clear();
  cData = [];
  vData = [];
  cMap = {};
  resetChartTimeMapping();
  cSeries.setData([]);
  vSeries.setData([]);
  setLiveMode(true);
  document.getElementById('s-sym').textContent = selSym;
  document.getElementById('s-iv').textContent = ivLabel(selIv);
  document.getElementById('sym-disp').textContent = selSym;
  setReplayState('loading', `Loading ${selSym} ticks for ${date}…`);
  ws.send(JSON.stringify({
    type: 'replay_start',
    instrument: selSym,
    date,
    interval: selIv,
    speed: Number(document.getElementById('replay-speed').value),
  }));
}

function stopReplayForSelectionChange() {
  if (replayState === 'idle' || replayState === 'error') return;
  if (ws && ws.readyState === WebSocket.OPEN)
    ws.send(JSON.stringify({type: 'replay_stop'}));
  setReplayState('idle', 'Replay stopped.');
}

function toggleReplayPause() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  if (replayState === 'playing') ws.send(JSON.stringify({type: 'replay_pause'}));
  else if (replayState === 'paused') ws.send(JSON.stringify({type: 'replay_resume'}));
}

function changeReplaySpeed() {
  if (replayState !== 'playing' && replayState !== 'paused') return;
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showAlert('err', '⚠ Not connected. Cannot change replay speed.');
    return;
  }
  ws.send(JSON.stringify({
    type: 'replay_speed',
    speed: Number(document.getElementById('replay-speed').value),
  }));
}

function stopReplay() {
  if (!ws || ws.readyState !== WebSocket.OPEN || replayState === 'idle') return;
  ws.send(JSON.stringify({type: 'replay_stop'}));
  setReplayState('stopping', 'Stopping replay…');
}

function handleReplayStarted(message) {
  if (message.instrument !== selSym || replayState !== 'loading') return;
  const speed = Number(message.speed) || 1;
  replayTickCount = Number(message.tick_count) || 0;
  document.getElementById('replay-speed').value = String(speed);
  setReplayState('playing',
    `▶ ${message.date} · ${replayTickCount.toLocaleString()} ticks · ${speed}×`);
  showAlert('ok', `⏪ Replaying ${message.instrument} for ${message.date} at ${speed}×.`);
}

function handleReplaySpeedChanged(message) {
  if (replayState !== 'playing' && replayState !== 'paused') return;
  const speed = Number(message.speed);
  if (!Number.isFinite(speed)) return;
  const date = document.getElementById('replay-date').value;
  const prefix = replayState === 'paused' ? 'Ⅱ Paused' : '▶';
  setReplayState(replayState,
    `${prefix} ${date} · ${replayTickCount.toLocaleString()} ticks · ${speed}×`);
}

function handleReplayComplete(message) {
  if (message.instrument !== selSym) return;
  replayTickCount = 0;
  setReplayState('idle',
    `Replay complete · ${Number(message.tick_count).toLocaleString()} ticks.`);
  showAlert('ok', `✅ Replay complete — ${Number(message.tick_count).toLocaleString()} ticks.`);
}

function handleReplayError(message) {
  setReplayState('error', message.message || 'Replay failed.');
  showAlert('err', `⚠ Replay failed: ${message.message || 'unknown error'}`, false);
}

let activeSubscriptions = [];

function renderActiveSubscriptions(instruments) {
  const list = document.getElementById('active-subscription-list');
  const count = document.getElementById('active-subscription-count');
  const button = document.getElementById('unsubscribe-all-btn');
  if (!list || !count) return;
  activeSubscriptions = Array.isArray(instruments) ? instruments.slice() : [];
  const active = activeSubscriptions;
  count.textContent = active.length;
  if (button) button.disabled = active.length === 0 || !ws || ws.readyState !== WebSocket.OPEN;
  list.textContent = '';
  if (!active.length) {
    const empty = document.createElement('div');
    empty.className = 'active-subscription-empty';
    empty.textContent = 'No active instruments';
    list.appendChild(empty);
    return;
  }
  active.forEach(instrument => {
    const item = document.createElement('div');
    item.className = 'active-subscription-item';
    const name = typeof instrument === 'string' ? instrument : instrument.name;
    const key = typeof instrument === 'string' ? instrument : instrument.key;
    item.title = key;
    const dot = document.createElement('span');
    dot.className = 'active-subscription-dot';
    const label = document.createElement('span');
    label.className = 'active-subscription-name';
    label.textContent = name;
    const unsubscribe = document.createElement('button');
    unsubscribe.type = 'button';
    unsubscribe.className = 'active-subscription-unsubscribe';
    unsubscribe.textContent = 'Unsubscribe';
    unsubscribe.setAttribute('aria-label', `Unsubscribe ${name}`);
    unsubscribe.disabled = !ws || ws.readyState !== WebSocket.OPEN;
    unsubscribe.addEventListener('click', () => unsubscribeInstrument(key));
    item.append(dot, label, unsubscribe);
    list.appendChild(item);
  });
}

function unsubscribeInstrument(instrumentKey) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showAlert('warn', '⚠ Connect to the server to unsubscribe this instrument.');
    return;
  }
  ws.send(JSON.stringify({type: 'unsubscribe', symbol: instrumentKey}));
}

function removeActiveSubscription(instrumentKey) {
  renderActiveSubscriptions(activeSubscriptions.filter(instrument =>
    (typeof instrument === 'string' ? instrument : instrument.key) !== instrumentKey
  ));
}

function restoreActiveSubscriptionsState() {
  const panel = document.getElementById('active-subscriptions-panel');
  const toggle = document.getElementById('active-subscriptions-toggle');
  const body = document.getElementById('active-subscriptions-panel-body');
  if (!panel || !toggle || !body) return;
  const collapsed = sessionStorage.getItem('active_subscriptions_collapsed') === 'true';
  panel.classList.toggle('panel-collapsed', collapsed);
  toggle.setAttribute('aria-expanded', String(!collapsed));
  body.hidden = collapsed;
  const chevron = toggle.querySelector('.panel-chevron');
  if (chevron) chevron.textContent = collapsed ? '+' : '−';
}

function unsubscribeAll() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({type: 'unsubscribe_all'}));
}

let lastPriceLine = null;

function clearLastPriceLine() {
  if (cSeries && lastPriceLine) {
    try { cSeries.removePriceLine(lastPriceLine); } catch (_) {}
    lastPriceLine = null;
  }
}

// ──── Status & Alerts ────
function setStatus(cls,txt){const e=document.getElementById('statusBadge');e.className='badge '+cls;e.textContent=txt;}
function showAlert(type,msg,hide=true){
  const b=document.getElementById('alerts'); b.style.display='block';
  const d=document.createElement('div'); d.className='alert '+type; d.textContent=msg; b.appendChild(d);
  if(hide) setTimeout(()=>{d.remove();if(!b.children.length)b.style.display='none';},6000);
}
function clearAlerts(){const b=document.getElementById('alerts');b.innerHTML='';b.style.display='none';}

// ──── Ticker Display ────
function updateLTP(ltp) {
  const el=document.getElementById('t-ltp'), prev=parseFloat(el.dataset.p||ltp);
  el.textContent=fN(ltp); el.className='tv '+(ltp>=prev?'up':'dn'); el.dataset.p=ltp;
}
function updateTicker(c, sym) {
  if(sym){document.getElementById('sym-disp').textContent=sym; document.getElementById('s-sym').textContent=sym;}
  document.getElementById('t-o').textContent=fN(c.open);
  document.getElementById('t-h').textContent=fN(c.high);
  document.getElementById('t-l').textContent=fN(c.low);
  document.getElementById('t-c').textContent=fN(c.close);
  document.getElementById('t-v').textContent=fV(c.volume);
  const chg=c.close-c.open, pct=((chg/c.open)*100).toFixed(2);
  const el=document.getElementById('t-chg');
  el.textContent=`${chg>=0?'+':''}${fN(chg)} (${pct}%)`; el.className='tv '+(chg>=0?'up':'dn');
  const ratioEl=document.getElementById('t-rat');
  if(ratioEl) ratioEl.textContent=c.volume>0?(Math.abs(chg)*1000/c.volume).toFixed(4)+'×10⁻³':'—';
}

// ──── PostgreSQL history loader for saved datasets ────

let _savedDatasets = [];

function dbListSaved() {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showAlert('err', '⚠ Connect to server first.'); return;
  }
  const dateVal = document.getElementById('db-date-filter').value.trim();
  document.getElementById('db-list-status').textContent = '⏳ loading…';
  document.getElementById('db-dataset-list').innerHTML  = '';
  ws.send(JSON.stringify({ type: 'list_history', date: dateVal }));
}

function renderSavedList(datasets) {
  _savedDatasets = datasets || [];
  const el  = document.getElementById('db-dataset-list');
  const st  = document.getElementById('db-list-status');
  el.innerHTML = '';
  if (!_savedDatasets.length) {
    st.textContent = 'No data found.'; return;
  }
  st.textContent = `${_savedDatasets.length} dataset(s) found`;
  _savedDatasets.forEach((d, i) => {
    const row = document.createElement('div');
    row.className = 'db-row';
    row.innerHTML =
      `<span class="db-row-info"><b>${d.instrument}</b><small>${d.candle_count} candles</small></span>` +
      `<span class="db-row-btns">` +
        `<button class="db-load-btn" onclick="dbLoad(${i})">Load</button>` +
      `</span>`;
    el.appendChild(row);
  });
}

function dbLoad(idx) {
  const d = _savedDatasets[idx];
  if (!d || !ws || ws.readyState !== WebSocket.OPEN) return;
  document.getElementById('db-list-status').textContent = '⏳ loading history…';
  ws.send(JSON.stringify({
    type:       'load_history',
    date:       d.date,
    instrument: d.instrument_key || d.instrument,
  }));
}

function applyHistoryData(msg) {
  const st = document.getElementById('db-list-status');
  const candles = msg.candles || [];
  const ticks   = msg.ticks || [];
  const label   = msg.label   || msg.instrument || '?';

  VP.setInstrument(msg.instrument);
  VP.reset();
  RD.clear();
  VP.setHistoricalTicks(msg.instrument, ticks);
  if (candles.length > 0) {
    clearAlerts();
    _applyCandles(candles, label);
    ticks.forEach(t => AGBUB.push(
      t.ltp, t.best_ask, t.best_bid, t.vtt, t.timestamp, false, t.contracts));
    AGBUB.draw();
    showAlert('ok', `✅ Loaded ${candles.length} candles + ${AGBUB.items.length} bubbles — ${label}`);
  }
  if (!candles.length) showAlert('warn', `⚠ No candles found for ${label}`);
  st.textContent = candles.length
    ? `✅ ${candles.length} candles + ${ticks.length} ticks loaded`
    : '⚠ empty';
}

function applySymbolHistory(msg) {
  const candles = msg.candles || [];
  const ticks = msg.ticks || [];
  const label = msg.instrument || selSym || '?';
  aggBucket = null;
  VP.setInstrument(msg.instrument);
  VP.reset();
  RD.clear();
  VP.setHistoricalTicks(msg.instrument, ticks);
  if (candles.length) {
    _applyCandles(candles, label, true);
    ticks.forEach(t => AGBUB.push(
      t.ltp, t.best_ask, t.best_bid, t.vtt, t.timestamp, false, t.contracts));
    AGBUB.draw();
    showAlert('ok', `✅ Loaded ${candles.length} candles for ${label}`);
  } else {
    showAlert('warn', `⚠ No historical ticks found for ${label}`);
  }
}

// ──── Drawer Toggle ────
function toggleDrawer(){
  const drawer = document.getElementById('side-drawer');
  const toggle = document.getElementById('drawer-toggle');
  const isOpen = !drawer.classList.contains('collapsed');
  drawer.classList.toggle('collapsed', isOpen);
  toggle.classList.toggle('collapsed', isOpen);
  toggle.textContent = isOpen ? '›' : '‹';
  setTimeout(() => {
    const con = document.getElementById('chart-con');
    if(lwChart) lwChart.resize(Math.max(con.clientWidth,200), Math.max(con.clientHeight,100));
    requestAnimationFrame(()=>AGBUB.draw());
  }, 280);
}

window.addEventListener('resize', applyResponsiveLayout);
document.addEventListener('DOMContentLoaded', applyResponsiveLayout);
