// ─────────────────────────────────────────────────────────────────────────────
// WEBSOCKET CONNECTION & MESSAGE HANDLING
// ─────────────────────────────────────────────────────────────────────────────

let wsRetryTmr = null;
let wsAutoReconnect = true;
let wsReconnectPending = false;
let bubbleRefreshAfterReconnect = false;

function connectWS() {
  clearAlerts();
  wsAutoReconnect = true;
  if (wsRetryTmr) {
    clearTimeout(wsRetryTmr);
    wsRetryTmr = null;
  }
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) {
    return;
  }
  if (ws) ws.close();
  setStatus('connecting','CONNECTING…');
  const socketUrl = CONFIG.WEBSOCKET_URL;
  connectionTracker.attempt(socketUrl);

  try {
    ws = new WebSocket(socketUrl);
  } catch(e) {
    showAlert('err','⚠ WebSocket creation failed: ' + e.message, false);
    setStatus('err','ERROR');
    return;
  }

  const socket = ws;

  socket.onopen = () => {
    connectionTracker.opened();
    safeCall(() => {
      setStatus('authed','● CONNECTED');
      document.getElementById('connectBtn').disabled    = true;
      document.getElementById('disconnectBtn').disabled = false;
      document.getElementById('saveTokenBtn').disabled  = false;
      document.getElementById('fetchTokenBtn').disabled = false;
      renderActiveSubscriptions([]);
      showAlert('info','✅ Connected! Enter your token and server password to save or fetch.');
      if (tpsTmr) clearInterval(tpsTmr);
      tpsTmr = setInterval(() => {
        const el = document.getElementById('s-tps');
        if (el) el.textContent = tickCnt;
        tickCnt=0;
      }, CONFIG.TPS_INTERVAL_MS);
      if (wsReconnectPending) {
        const savedToken = sessionStorage.getItem('upstox_token');
        if (savedToken) {
          socket.send(JSON.stringify({type:'auth', token:savedToken}));
          showAlert('info','🔄 Reconnected. Restoring your session…');
        } else {
          wsReconnectPending = false;
          loadFutures();
        }
      } else {
        loadFutures();
      }
    });
  };

  socket.onmessage = e => {
    try {
      let msg; try{msg=JSON.parse(e.data);}catch(_){return;}
      connectionTracker.message();
      tickCnt++;
      const t = msg.type;

    if (t === 'auth_ok') {
      setTok(true,'✅ Token accepted!'); setStatus('live','● READY');
      showAlert('ok','✅ Token accepted. Pick symbol and click ▶ Load');
      if (wsReconnectPending) {
        wsReconnectPending = false;
        if (selSym) {
          bubbleRefreshAfterReconnect = true;
          socket.send(JSON.stringify({
            type:'subscribe', symbol:selSym, interval:selIv, display_interval:selIv,
          }));
        }
      }
    }
    else if (t === 'token_saved') {
      document.getElementById('token-store-password').value = '';
      showAlert('ok','✅ Token saved on the server.');
    }
    else if (t === 'saved_token') {
      document.getElementById('token-input').value = msg.token;
      sessionStorage.removeItem('upstox_token');
      tokSaved = false;
      document.getElementById('loadBtn').disabled = true;
      setTok(null,'Token fetched. Click Save on Server to authenticate.');
    }
    else if (t === 'token_store_error') {
      showAlert('err','⚠ '+msg.message,false);
    }
    else if (t === 'auth_fail') {
      bubbleRefreshAfterReconnect = false;
      setTok(false,'❌ '+msg.message);
      showAlert('err','⚠ '+msg.message,false);
    }
    else if (t === 'init') {
      if (msg.candles && msg.candles.length > 0) {
        if (!lwChart && !initCharts()) return;
        aggBucket = null;
        AGBUB.clear();
        msg.candles.forEach(c => upsertCandle(aggCandle(c), true));
        setTimeout(() => {
          AGBUB.clear();
          setLiveMode(true);
          lwChart.timeScale().scrollToRealTime();
          requestAnimationFrame(() => AGBUB.draw());
        }, 120);
        updateTicker(msg.candles[msg.candles.length-1], msg.symbol||'');
        document.getElementById('s-iv').textContent = ivLabel(selIv);
      }
    }
    else if (t === 'switching') {
      clearAlerts();
      if (!lwChart && !initCharts()) return;
      VP.setInstrument(msg.symbol);
      if (historyReadyForSubscribe) {
        historyReadyForSubscribe = false;
      } else {
        AGBUB.clear();
        aggBucket = null;
      }
      showAlert('info',`🔄 Switching to ${msg.symbol} @ ${ivLabel(selIv)}…`);
      document.getElementById('s-sym').textContent  = msg.symbol;
      document.getElementById('s-iv').textContent   = ivLabel(selIv);
      document.getElementById('sym-disp').textContent = msg.symbol;
      if (bubbleRefreshAfterReconnect && msg.symbol === selSym) {
        bubbleRefreshAfterReconnect = false;
        refreshBubbles();
      }
    }
    else if (t === 'symbol_history') {
      if (replayState !== 'idle') setReplayState('idle', 'Live chart loaded.');
      if (!lwChart && !initCharts()) return;
      applySymbolHistory(msg);
      historyReadyForSubscribe = true;
      const backendIv = selIv;
      ws.send(JSON.stringify({
        type: 'subscribe', symbol: selSym, interval: backendIv, display_interval: selIv,
      }));
      setLiveMode(true);
      document.getElementById('s-iv').textContent = ivLabel(selIv);
      setTimeout(() => goToLatestCandle(), 250);
    }
    else if (t === 'status') {
      connectionTracker.serverStatus(msg.status, msg.diagnostic);
      if (msg.status==='connected') {
        clearAlerts();
        showAlert('ok',`✅ Live: ${msg.symbol} @ ${ivLabel(selIv)}`);
        document.getElementById('s-sym').textContent = msg.symbol;
        document.getElementById('s-iv').textContent  = ivLabel(selIv);
        setStatus('live','● LIVE');
      } else if (msg.status==='error') { showAlert('err','⚠ Feed error: '+msg.message,false); }
      else if (msg.status==='auth_error') {
        setStatus('err','⚠ FEED REJECTED');
        setTok(false,'❌ Upstox rejected feed (403); check token and active connections.');
        showAlert('err','🔑 Upstox rejected the market-data connection (403). Check token validity and active market-data connections.',false);
      }
      else if (msg.status==='reconnecting') {
        setStatus('connecting','RECONNECTING…');
        showAlert('warn','🔄 '+msg.message,false);
      }
    }
    else if (t === 'candle') {
      if (msg.replay &&
          (!['loading', 'playing', 'paused'].includes(replayState) || msg.instrument !== selSym)) return;
      if (!lwChart && !initCharts()) return;
      const chartCandle = msg.candle;
      upsertCandle(chartCandle, false);
      VP.draw();
      RD.draw();
      updateTicker(chartCandle, msg.instrument);
      if (_atRealTime) lwChart.timeScale().scrollToRealTime();
      requestAnimationFrame(() => AGBUB.draw());
    }
    else if (t === 'tick') {
      if (msg.replay &&
          (!['loading', 'playing', 'paused'].includes(replayState) || msg.instrument !== selSym)) return;
      if (!lwChart && !initCharts()) return;
      VP.addLiveTick(msg.instrument, msg);
      updateLTP(msg.ltp);
      document.getElementById('s-last').textContent = fT(msg.ltt);
      if (msg.ltp != null && msg.vtt != null && msg.ltt != null) {
        const bestAsk = (msg.best_ask != null) ? msg.best_ask : null;
        const bestBid = (msg.best_bid != null) ? msg.best_bid : null;
        AGBUB.push(+msg.ltp, bestAsk, bestBid, +msg.vtt, +msg.ltt);
      }
      if (msg.current_candle) {
        const chartCandle = msg.current_candle;
        upsertCandle(chartCandle, false);
        updateTicker(chartCandle, msg.instrument);
      }
      VP.draw();
      RD.draw();
      requestAnimationFrame(() => AGBUB.draw());
    }
    else if (t === 'history_list') {
      renderSavedList(msg.datasets);
    }
    else if (t === 'history_data') { applyHistoryData(msg); }
    else if (t === 'replay_started') { handleReplayStarted(msg); }
    else if (t === 'replay_paused') { setReplayState('paused', 'Replay paused.'); }
    else if (t === 'replay_resumed') {
      const speed = Number(document.getElementById('replay-speed').value) || 1;
      setReplayState('playing', `▶ ${msg.instrument || selSym} · ${speed}×`);
    }
    else if (t === 'replay_speed_changed') { handleReplaySpeedChanged(msg); }
    else if (t === 'replay_stopped') { setReplayState('idle', 'Replay stopped.'); }
    else if (t === 'replay_complete') { handleReplayComplete(msg); }
    else if (t === 'replay_error') { handleReplayError(msg); }
    else if (t === 'bubble_history') { applyBubbleHistory(msg); }
    else if (t === 'bubble_history_error') { applyBubbleHistoryError(msg); }
    else if (t === 'volume_profile_data') { VP.handleProfileData(msg); }
    else if (t === 'volume_profile_error') { VP.handleProfileError(msg); }
    else if (t === 'futures_loading') {
      // spinner already shown by loadFutures(), nothing to do
    }
    else if (t === 'futures_data') { renderFutures(msg.data); }
    else if (t === 'futures_error') { onFuturesError(msg.message); }
    else if (t === 'price_zones') { renderPriceZones(msg); }
    else if (t === 'price_zones_error') { showAlert('err','⚠ '+msg.message,false); }
    else if (t === 'subscriptions') { renderActiveSubscriptions(msg.instruments); }
    else if (t === 'unsubscribed') {
      removeActiveSubscription(msg.symbol);
      if (!msg.removed) showAlert('warn', `⚠ ${msg.symbol} was not active on the server.`);
    }
    else if (t === 'error') { showAlert('err','⚠ '+msg.message,false); }
    } catch(e) {
      console.error('Message handler error:', e);
    }
  };

  socket.onerror = (event) => {
    connectionTracker.error(event && event.message);
    setStatus('err','ERROR');
    showAlert('err',`⚠ Cannot connect to ${socketUrl}\n→ Check the server, cloud URL, and network access, then retry.`,false);
  };
  
  socket.onclose = (event) => {
    if (ws !== socket) return;
    connectionTracker.closed(event);
    try {
      cancelBubbleRefresh();
      setStatus('idle','DISCONNECTED');
      document.getElementById('connectBtn').disabled    = false;
      document.getElementById('disconnectBtn').disabled = true;
      document.getElementById('saveTokenBtn').disabled  = true;
      document.getElementById('fetchTokenBtn').disabled = true;
      document.getElementById('loadBtn').disabled       = true;
      if(tpsTmr){clearInterval(tpsTmr);tpsTmr=null;}
      if (replayState !== 'idle') setReplayState('idle', 'Disconnected.');
      const tpsEl = document.getElementById('s-tps'); if (tpsEl) tpsEl.textContent = '—';
      renderActiveSubscriptions([]);
      tokSaved=false; setTok(null,'Disconnected.');
      ws = null;
      if (wsAutoReconnect && !wsRetryTmr) {
        wsReconnectPending = true;
        wsRetryTmr = setTimeout(() => {
          wsRetryTmr = null;
          connectWS();
        }, CONFIG.WS_RETRY_MS);
      }
    } catch(e) {
      console.error('Disconnect handler error:', e);
    }
  };
}

function disconnectWS(){
  wsAutoReconnect = false;
  wsReconnectPending = false;
  bubbleRefreshAfterReconnect = false;
  if (wsRetryTmr) {
    clearTimeout(wsRetryTmr);
    wsRetryTmr = null;
  }
  if (ws) ws.close(1000, 'Client disconnected');
}
