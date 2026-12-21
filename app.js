'use strict';

/* Pure calculator logic — ported from SHAFY 360°'s verified net-calc.ts.
   All money math is ex-VAT. The displayed result is one number:
   1 - (total net / total public value of ALL received units). */
const MAX_CALC_ITEMS = 15;
const CALC_OFFERS = [
  { key: 'none', label: 'No offer' },
  { key: 'bogo', label: '1+1 Free' },
  { key: 'half2', label: '50% off 2nd' },
  { key: 'q25', label: '25% off 2nd' }
];

function emptyCalcItem() {
  return {
    product: '', price: '', qty: '', discount: '', bonus: '',
    extraNet: '', extraPaid: '', extraAll: '', points: '', offer: 'none'
  };
}
function calcNum(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}
function offerValue(price, qty, offer) {
  if (qty <= 0 || price <= 0) return 0;
  const pairs = Math.floor(qty / 2);
  const rest = qty - pairs * 2;
  switch (offer) {
    case 'bogo': return price * Math.ceil(qty / 2);
    case 'half2': return price * (pairs * 1.5 + rest);
    case 'q25': return price * (pairs * 1.75 + rest);
    default: return price * qty;
  }
}
function calcItem(item) {
  const price = calcNum(item.price);
  const qty = calcNum(item.qty);
  const receivedQty = qty * (1 + calcNum(item.bonus) / 100);
  const grossPaid = price * qty;
  const grossAll = price * receivedQty;
  const offerVal = offerValue(price, qty, item.offer);
  const afterDiscount = offerVal * (1 - calcNum(item.discount) / 100);
  const afterExtraNet = afterDiscount * (1 - calcNum(item.extraNet) / 100);
  const extraPaidAmt = (calcNum(item.extraPaid) / 100) * grossPaid;
  const extraAllAmt = (calcNum(item.extraAll) / 100) * grossAll;
  const pointsAmt = (calcNum(item.points) / 100) * grossAll;
  const net = afterExtraNet - extraPaidAmt - extraAllAmt - pointsAmt;
  const eff = (base) => base > 0 ? (1 - net / base) * 100 : null;
  return { receivedQty, grossPaid, grossAll, offerVal, afterDiscount, afterExtraNet,
    extraPaidAmt, extraAllAmt, pointsAmt, net, effNoBonus: eff(grossPaid), effWithBonus: eff(grossAll) };
}
function calcTotals(items) {
  let net = 0, receivedQty = 0, grossPaid = 0, grossAll = 0;
  for (const item of items) {
    const r = calcItem(item);
    net += r.net; receivedQty += r.receivedQty; grossPaid += r.grossPaid; grossAll += r.grossAll;
  }
  const eff = (base) => base > 0 ? (1 - net / base) * 100 : null;
  const effWithBonus = eff(grossAll);
  return { net, receivedQty, effNoBonus: eff(grossPaid), effWithBonus, netDiscount: effWithBonus };
}
function formatPlain(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function formatSAR(n) { return `SAR ${formatPlain(n)}`; }
function formatPercent(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${formatPlain(Math.round(n * 100) / 100)}%`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { MAX_CALC_ITEMS, CALC_OFFERS, emptyCalcItem, offerValue, calcItem, calcTotals, formatPlain, formatPercent };
}

if (typeof document !== 'undefined') {
  const CFG = typeof window !== 'undefined' ? window.MC_CONFIG : null;
  const SESSION_KEY = 'manager-companion-supabase-session-v1';
  const STAGES = [
    ['accountant', 'Accountant'], ['collection', 'Collection'], ['approval', 'Approval'],
    ['printing', 'Printing'], ['printed', 'Printed']
  ];
  const state = {
    session: null,
    tab: 'today',
    loading: false,
    loadError: '',
    visitDate: riyadhToday(),
    salesMonth: '',
    calendarCursor: startOfMonth(riyadhToday()),
    performanceMonth: '',
    calcItems: [emptyCalcItem()],
    calcRendered: false,
    data: { reps: [], visits: [], orders: [], collections: [], tasks: [], performance: [], salesMonths: [], salesReps: [], events: [], products: [], repItems: [] }
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value) => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  const numberOrNull = (value) => {
    if (value === '' || value === null || value === undefined) return null;
    const n = Number(value); return Number.isFinite(n) ? n : null;
  };
  function riyadhToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function startOfMonth(dateString) { return `${dateString.slice(0, 8)}01`; }
  function monthOf(dateString) { return dateString.slice(0, 7); }
  function addMonths(dateString, delta) {
    const d = new Date(`${dateString}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + delta); return d.toISOString().slice(0, 10);
  }
  function prettyDate(dateString) {
    if (!dateString) return '';
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${dateString}T12:00:00Z`));
  }
  function monthLabel(month) {
    if (!month) return '';
    return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`));
  }
  function toast(message) {
    const el = $('#toast'); el.textContent = message; el.classList.remove('hidden');
    clearTimeout(toast._timer); toast._timer = setTimeout(() => el.classList.add('hidden'), 2400);
  }
  function setSync(text) { $('#syncState').textContent = text; }
  function showGlobalError(message) {
    const el = $('#globalError');
    if (!message) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = message; el.classList.remove('hidden');
  }

  function saveSession(session) {
    state.session = session;
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  }
  function readSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
  }
  async function authFetch(path, body) {
    if (!CFG?.supabaseUrl || !CFG?.supabaseAnonKey) throw new Error('Supabase configuration is missing in config.js.');
    const response = await fetch(`${CFG.supabaseUrl}${path}`, {
      method: 'POST',
      headers: { apikey: CFG.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error_description || payload.msg || payload.message || 'Sign-in failed.');
    return payload;
  }
  function sessionFromToken(payload) {
    return {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expires_at: Date.now() + (payload.expires_in || 3600) * 1000,
      user: payload.user || state.session?.user || null
    };
  }
  async function refreshSession() {
    if (!state.session?.refresh_token) return false;
    const payload = await authFetch('/auth/v1/token?grant_type=refresh_token', { refresh_token: state.session.refresh_token });
    saveSession(sessionFromToken(payload)); return true;
  }
  async function ensureSession() {
    if (!state.session?.access_token) return false;
    if (state.session.expires_at && state.session.expires_at < Date.now() + 60_000) await refreshSession();
    return true;
  }
  async function signIn(email, password) {
    const payload = await authFetch('/auth/v1/token?grant_type=password', { email, password });
    if ((payload.user?.email || email).toLowerCase() !== 'sabry.fayez@shafy.org') {
      throw new Error('This private app accepts only the SHAFY owner account.');
    }
    saveSession(sessionFromToken(payload));
  }
  async function signOut() {
    try {
      if (state.session?.access_token) {
        await fetch(`${CFG.supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: CFG.supabaseAnonKey, Authorization: `Bearer ${state.session.access_token}` } });
      }
    } catch { /* Local sign-out still proceeds. */ }
    saveSession(null); showLogin();
  }

  async function rest(table, { method = 'GET', query = 'select=*', body = null, prefer = '' } = {}) {
    if (!await ensureSession()) throw new Error('Your session has expired. Sign in again.');
    const headers = {
      apikey: CFG.supabaseAnonKey,
      Authorization: `Bearer ${state.session.access_token}`,
      'Content-Type': 'application/json'
    };
    if (prefer) headers.Prefer = prefer;
    let response;
    try {
      response = await fetch(`${CFG.supabaseUrl}/rest/v1/${table}?${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw new Error('Cannot reach Supabase. Check the internet connection; no offline or sample data is shown.');
    }
    const text = await response.text();
    const payload = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const detail = payload?.message || payload?.hint || payload?.code || response.statusText;
      if (response.status === 404 || payload?.code === 'PGRST205' || payload?.code === '42P01') {
        throw new Error(`Database setup is incomplete: run schema.sql, then seed.sql, in the Supabase SQL Editor. (${detail})`);
      }
      if (response.status === 401 || response.status === 403) throw new Error(`Supabase denied access (${detail}). Check that the account is authenticated and the mc_* RLS policies were installed.`);
      throw new Error(`Supabase request failed: ${detail}`);
    }
    return payload;
  }
  const selectAll = (table, query) => rest(table, { query });
  const insertRow = (table, row) => rest(table, { method: 'POST', body: row, prefer: 'return=representation' });
  const updateRow = (table, id, patch) => rest(table, { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}`, body: patch, prefer: 'return=representation' });
  const deleteRow = (table, id) => rest(table, { method: 'DELETE', query: `id=eq.${encodeURIComponent(id)}` });

  async function loadAll() {
    state.loading = true; setSync('Loading live data…'); showGlobalError('');
    try {
      const [reps, visits, orders, collections, tasks, performance, salesMonths, salesReps, events, products] = await Promise.all([
        selectAll('mc_reps', 'select=*&order=name.asc'),
        selectAll('mc_visits', 'select=*&order=visit_date.desc,visit_time.asc&limit=1000'),
        selectAll('mc_orders', 'select=*&order=created_at.desc&limit=500'),
        selectAll('mc_collections', 'select=*&order=due_date.asc&limit=500'),
        selectAll('mc_tasks', 'select=*&order=task_date.desc,created_at.asc&limit=500'),
        selectAll('mc_performance', 'select=*&order=month.desc,net_sales.desc&limit=500'),
        selectAll('mc_sales_months', 'select=*&order=month.desc&limit=36'),
        selectAll('mc_sales_reps', 'select=*&order=month.desc,net_sales.desc&limit=1000'),
        selectAll('mc_plan_events', 'select=*&order=event_date.asc&limit=1000'),
        selectAll('mc_products', 'select=*&active=eq.true&order=product_number.asc&limit=100')
      ]);
      state.data = { reps, visits, orders, collections, tasks, performance, salesMonths, salesReps, events, products, repItems: [] };
      try { state.data.repItems = await selectAll('mc_rep_items', 'select=*&order=value.desc&limit=1000'); } catch { state.data.repItems = []; }
      const currentMonth = monthOf(riyadhToday());
      if (!state.salesMonth || !salesMonths.some((m) => m.month === state.salesMonth)) {
        state.salesMonth = salesMonths.some((m) => m.month === currentMonth) ? currentMonth : (salesMonths[0]?.month || currentMonth);
      }
      if (!state.performanceMonth) state.performanceMonth = performance[0]?.month || currentMonth;
      state.loadError = ''; setSync('Live · Supabase'); renderAll();
    } catch (error) {
      state.loadError = error.message; setSync(navigator.onLine ? 'Connection problem' : 'Offline');
      showGlobalError(error.message); renderAll();
    } finally { state.loading = false; }
  }

  function showLogin(message = '') {
    $('#mainView').classList.add('hidden'); $('#resetView').classList.add('hidden'); $('#loginView').classList.remove('hidden');
    $('#loginError').textContent = message;
  }
  function showMain() {
    $('#loginView').classList.add('hidden'); $('#resetView').classList.add('hidden'); $('#mainView').classList.remove('hidden');
  }
  function showReset() {
    $('#loginView').classList.add('hidden'); $('#mainView').classList.add('hidden'); $('#resetView').classList.remove('hidden');
  }
  function handleRecoveryLink() {
    if (!location.hash || !location.hash.includes('type=recovery')) return false;
    const params = new URLSearchParams(location.hash.slice(1));
    const accessToken = params.get('access_token');
    if (!accessToken) return false;
    saveSession({
      access_token: accessToken,
      refresh_token: params.get('refresh_token') || '',
      expires_at: Date.now() + (Number(params.get('expires_in')) || 3600) * 1000,
      user: null
    });
    history.replaceState(null, '', location.pathname + location.search);
    return true;
  }
  async function setNewPassword(password) {
    if (!state.session?.access_token) throw new Error('The recovery link has expired. Request a new one.');
    const response = await fetch(`${CFG.supabaseUrl}/auth/v1/user`, {
      method: 'PUT',
      headers: { apikey: CFG.supabaseAnonKey, Authorization: `Bearer ${state.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.msg || payload.message || 'Could not save the new password.');
  }
  function switchTab(tab) {
    state.tab = tab;
    $$('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    $$('.panel').forEach((panel) => panel.classList.toggle('hidden', panel.dataset.panel !== tab));
    if (tab === 'calc') renderCalc(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function repOptions(selected = '', includeBlank = false) {
    return `${includeBlank ? '<option value="">—</option>' : ''}` + state.data.reps.map((rep) => `<option ${rep.name === selected ? 'selected' : ''} value="${esc(rep.name)}">${esc(rep.name)} · ${esc(rep.region)}</option>`).join('');
  }
  function empty(text) { return `<div class="empty">${esc(text)}</div>`; }
  function orderFlags(order) {
    const flags = [];
    if (Number(order.balance_over90 || 0) > 0) flags.push('<span class="pill red">Over 90</span>');
    if (order.stagnant_stock || order.red_line_items) flags.push('<span class="pill amber">Stagnant risk</span>');
    return flags.join(' ');
  }
  function renderAll() {
    renderToday(); renderVisits(); renderOrders(); renderMoney(); renderTeam(); renderSales(); renderCalendar(); renderCalc(true);
  }

  function repMonthSales(repName, month) {
    const row = state.data.salesReps.find((r) => r.month === month && r.rep_name === repName);
    return row ? Number(row.net_sales) : null;
  }

  function compactSAR(n) { return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : `${Math.round(n)}`; }

  function renderToday() {
    const panel = $('[data-panel="today"]');
    const today = riyadhToday(); const month = monthOf(today);
    const visits = state.data.visits.filter((v) => v.visit_date === today);
    const openOrders = state.data.orders.filter((o) => !['printed', 'cancelled'].includes(o.stage));
    const sales = state.data.salesMonths.find((m) => m.month === month);
    const tasks = state.data.tasks.filter((t) => t.task_date === today);
    const firstVisit = [...visits].sort((a, b) => String(a.visit_time || '').localeCompare(String(b.visit_time || '')))[0];
    const onHold = openOrders.filter((o) => o.stage === 'on_hold').length;
    const monthTotal = sales ? Number(sales.west_net) + Number(sales.east_net) : null;
    const repRows = state.data.reps.map((rep) => ({ rep, mtd: repMonthSales(rep.name, month) })).sort((a, b) => (b.mtd ?? -1) - (a.mtd ?? -1));
    const allocated = repRows.reduce((sum, x) => sum + (x.mtd || 0), 0);
    const unallocated = monthTotal !== null && repRows.some((x) => x.mtd !== null) ? monthTotal - allocated : null;
    const attention = [...openOrders].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))).slice(0, 3);
    panel.innerHTML = `
      <div class="hero"><p class="eyebrow">${esc(prettyDate(today))}</p><h2>Month sales · ${esc(monthLabel(month))}</h2>
        ${monthTotal !== null ? `<p class="hero-total">${esc(formatSAR(monthTotal))}</p><p class="meta">Net ex-VAT</p><div class="gold-bar"></div>
        <div class="split"><div class="cell"><span>Western</span><b>${esc(formatSAR(Number(sales.west_net)))}</b></div><div class="cell"><span>Eastern</span><b>${esc(formatSAR(Number(sales.east_net)))}</b></div></div>` : `<p class="meta">Month sales not available yet.</p>`}
      </div>
      <div class="kpi-grid" style="grid-template-columns:1fr 1fr">
        <div class="kpi"><span>Visits today</span><b>${visits.length}</b><p class="meta">${firstVisit ? `First ${esc(String(firstVisit.visit_time || '').slice(0, 5))} · ${esc(firstVisit.rep_name)}` : 'No visits yet'}</p></div>
        <div class="kpi"><span>Open orders</span><b>${openOrders.length}</b><p class="meta">${onHold} on hold</p></div>
      </div>
      <div class="card"><div class="card-head"><h3>The team</h3><span class="pill">Tap a rep</span></div>
        <div class="mc-circles">${repRows.map(({ rep, mtd }) => `<button type="button" class="mc-circle" data-rep-open="${esc(rep.name)}"><span class="mc-dot" style="background:${esc(rep.color || '#0b6b4f')}">${esc(rep.name.charAt(0))}</span><b>${esc(rep.name)}</b><span class="mc-mtd">${mtd !== null ? `MTD ${esc(formatPlain(mtd))}` : 'MTD —'}</span></button>`).join('')}</div>
        ${unallocated !== null ? `<p class="meta" style="margin-top:12px">${esc(monthLabel(month))} MTD by 2027 product-line allocation · unallocated ${esc(formatSAR(unallocated))}.</p>` : ''}
      </div>
      <div class="card"><div class="card-head"><h3>Orders needing attention</h3><span class="pill">${openOrders.length} open</span></div>
        ${attention.length ? `<div class="list">${attention.map((o) => `<div class="row-item"><header><b>${esc(o.client)}</b>${orderFlags(o)}</header><p class="meta">Next: ${esc(o.next_owner || '—')}${o.rep_name ? ` · ${esc(o.rep_name)}` : ''}</p></div>`).join('')}</div>` : empty('No open orders.')}
        <div class="actions" style="margin-top:12px"><button class="btn ghost small" data-goto="orders" type="button">Open pipeline</button></div>
      </div>
      <div class="card"><div class="card-head"><h3>My tasks today</h3><span class="pill">${tasks.filter((t) => t.done).length}/${tasks.length} done</span></div>
        <form id="todayTaskForm" class="actions"><input name="title" placeholder="Add a task" required style="flex:1;min-width:180px"><button class="btn primary small" type="submit">Add</button></form>
        <div class="list" style="margin-top:12px">${tasks.length ? tasks.map((t) => `<label class="row-item" style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-task-toggle="${esc(t.id)}" ${t.done ? 'checked' : ''} style="width:auto"><span style="${t.done ? 'text-decoration:line-through' : ''}">${esc(t.title)}</span></label>`).join('') : empty('No tasks for today.')}</div>
      </div>`;
    $('#todayTaskForm')?.addEventListener('submit', async (event) => {
      event.preventDefault(); const title = new FormData(event.currentTarget).get('title').trim(); if (!title) return;
      await mutate(() => insertRow('mc_tasks', { task_date: today, title }), 'Task added');
    });
    $$('[data-task-toggle]', panel).forEach((box) => box.addEventListener('change', () => mutate(() => updateRow('mc_tasks', box.dataset.taskToggle, { done: box.checked }), 'Task updated')));
    $$('[data-goto]', panel).forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.goto)));
  }

  function openRep(repName) {
    const rep = state.data.reps.find((r) => r.name === repName); if (!rep) return;
    const today = riyadhToday(); const month = monthOf(today); const year = month.slice(0, 4);
    const mtd = repMonthSales(repName, month);
    const visitsToday = state.data.visits.filter((v) => v.visit_date === today && v.rep_name === repName).length;
    const items = (state.data.repItems || []).filter((i) => i.rep_name === repName && i.month === month).sort((a, b) => Number(b.value) - Number(a.value));
    const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const ytd = monthShort.map((label, idx) => { const row = state.data.salesReps.find((r) => r.month === `${year}-${String(idx + 1).padStart(2, '0')}` && r.rep_name === repName); return { label, value: row ? Number(row.net_sales) : null }; });
    const max = Math.max(...ytd.map((x) => x.value || 0), 1);
    const ytdTotal = ytd.reduce((sum, x) => sum + (x.value || 0), 0);
    const totUnits = items.reduce((s, i) => s + Number(i.paid_qty || 0), 0);
    const totBonus = items.reduce((s, i) => s + Number(i.bonus_qty || 0), 0);
    const totValue = items.reduce((s, i) => s + Number(i.value || 0), 0);
    $('#repContent').innerHTML = `
      <button type="button" class="btn ghost small" id="repBack">‹ Back</button>
      <div class="rep-head"><span class="mc-dot big" style="background:${esc(rep.color || '#0b6b4f')}">${esc(rep.name.charAt(0))}</span><div><h2>${esc(rep.name)}</h2><p class="meta">${esc(rep.region)} · ${esc(rep.line)}</p></div></div>
      <div class="hero"><p class="eyebrow">Month to date · ${esc(monthLabel(month))}</p><p class="hero-total">${mtd !== null ? esc(formatSAR(mtd)) : '—'}</p><p class="meta">Net ex-VAT · visits today ${visitsToday}</p></div>
      <div class="card"><div class="card-head"><h3>Items sold · ${esc(monthLabel(month))}</h3><span class="pill">${items.length} products</span></div>
        ${items.length ? `<table class="mc-table"><thead><tr><th>Product</th><th>Units</th><th>Bonus</th><th>Value</th></tr></thead><tbody>${items.map((i) => `<tr><td>${esc(i.product)}</td><td>${esc(formatPlain(Number(i.paid_qty)))}</td><td>${esc(formatPlain(Number(i.bonus_qty)))}</td><td>${esc(formatPlain(Number(i.value)))}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td>${esc(formatPlain(totUnits))}</td><td>${esc(formatPlain(totBonus))}</td><td>${esc(formatPlain(totValue))}</td></tr></tfoot></table><p class="meta" style="margin-top:8px">Values in SAR, net ex-VAT. Bonus is taken exactly as printed on the invoices.</p>` : empty('No item detail for this month yet.')}
      </div>
      <div class="card"><div class="card-head"><h3>Year to date · ${esc(year)}</h3><span class="pill">${ytd.some((x) => x.value !== null) ? esc(formatSAR(ytdTotal)) : 'Jan – Dec'}</span></div>
        <div class="mc-chart">${ytd.map((x) => x.value !== null ? `<div class="mc-bar"><b>${esc(compactSAR(x.value))}</b><i style="height:${Math.max(8, Math.round(x.value / max * 92))}px"></i><span>${x.label}</span></div>` : `<div class="mc-bar"><i class="mc-void"></i><span>${x.label}</span></div>`).join('')}</div>
        ${ytd.some((x) => x.value === null) ? '<p class="meta" style="margin-top:8px">Months without a bar have no per-rep sales loaded yet.</p>' : ''}
      </div>`;
    $('#repView').hidden = false;
    $('#repView').scrollTop = 0;
    $('#repBack').addEventListener('click', closeRep);
  }

  function closeRep() { $('#repView').hidden = true; }
  function renderVisits() {
    const panel = $('[data-panel="visits"]');
    const rows = state.data.visits.filter((v) => v.visit_date === state.visitDate);
    panel.innerHTML = `
      <div class="card"><div class="card-head"><div><h2>Visits log</h2><p class="muted">Doctor and customer names are shown exactly as stored.</p></div><label>Date<input id="visitDateInput" type="date" value="${esc(state.visitDate)}"></label></div>
      <form id="visitForm" class="form-grid">
        <label>Representative<select name="rep_name" required>${repOptions()}</select></label>
        <label>Time<input name="visit_time" type="time"></label>
        <label>Planned<select name="planned"><option value="false">Unplanned</option><option value="true">Planned</option></select></label>
        <label>Doctor<input name="doctor" required></label>
        <label>Customer / account<input name="customer" required></label>
        <label>Area<input name="area"></label>
        <div class="full"><button class="btn primary" type="submit">Add visit</button></div>
      </form></div>
      <div class="card"><div class="card-head"><h3>${esc(prettyDate(state.visitDate))}</h3><span class="pill teal">${rows.length} visits</span></div>
      ${rows.length ? `<div class="list">${rows.map((v) => `<div class="row-item"><header><b>${esc(v.doctor || '—')}</b><span class="pill">${esc(v.visit_time?.slice(0, 5) || 'No time')}</span></header><p>${esc(v.customer || '')}</p><p class="meta">${esc(v.rep_name)} · ${esc(v.area || '')} · ${v.planned ? 'Planned' : 'Unplanned'} · ${esc(v.source || 'manual')}</p><div class="actions"><button class="btn danger small" data-delete-visit="${esc(v.id)}" type="button">Delete</button></div></div>`).join('')}</div>` : empty('No visits stored for this date.')}</div>`;
    $('#visitDateInput').addEventListener('change', (e) => { state.visitDate = e.target.value; renderVisits(); });
    $('#visitForm').addEventListener('submit', async (event) => {
      event.preventDefault(); const fd = new FormData(event.currentTarget); const rep = state.data.reps.find((r) => r.name === fd.get('rep_name'));
      await mutate(() => insertRow('mc_visits', { visit_date: state.visitDate, rep_id: rep?.id || null, rep_name: fd.get('rep_name'), visit_time: fd.get('visit_time') || null, doctor: fd.get('doctor'), customer: fd.get('customer'), area: fd.get('area') || null, planned: fd.get('planned') === 'true', source: 'manual' }), 'Visit added');
    });
    $$('[data-delete-visit]', panel).forEach((b) => b.addEventListener('click', () => { if (confirm('Delete this visit?')) mutate(() => deleteRow('mc_visits', b.dataset.deleteVisit), 'Visit deleted'); }));
  }

  function stageLabel(stage) { return ({ sent: 'Sent', accountant: 'Accountant', collection: 'Collection', approval: 'Approval', printing: 'Printing', printed: 'Printed', on_hold: 'On hold', cancelled: 'Cancelled' })[stage] || stage; }
  function nextStage(stage) { return ({ sent: 'accountant', accountant: 'collection', collection: 'approval', approval: 'printing', printing: 'printed' })[stage] || null; }
  function orderCard(order) {
    const next = nextStage(order.stage);
    return `<article class="order-card"><header style="display:flex;justify-content:space-between;gap:8px"><b>${esc(order.client)}</b>${orderFlags(order)}</header>
      <p class="meta">${esc(order.kind || 'order')} ${order.rep_name ? `· ${esc(order.rep_name)}` : ''} ${order.region ? `· ${esc(order.region)}` : ''}</p>
      ${order.amount_net !== null && order.amount_net !== undefined ? `<p><b>${esc(formatSAR(order.amount_net))}</b> <span class="meta">net ex-VAT</span></p>` : ''}
      ${Number(order.balance_total || 0) > 0 ? `<p class="meta">Balance ${esc(formatSAR(order.balance_total))} · Over 90: ${esc(formatSAR(order.balance_over90 || 0))}</p>` : ''}
      ${order.red_line_items ? `<p class="meta"><b>Red-line:</b> ${esc(order.red_line_items)}</p>` : ''}
      ${order.note ? `<p>${esc(order.note)}</p>` : ''}
      <p class="meta">Next owner: <b>${esc(order.next_owner || '—')}</b></p>
      <div class="actions">${next ? `<button class="btn primary small" data-advance-order="${esc(order.id)}" data-next="${esc(next)}" type="button">Move to ${esc(stageLabel(next))}</button>` : ''}<button class="btn danger small" data-delete-order="${esc(order.id)}" type="button">Delete</button></div></article>`;
  }
  function renderOrders() {
    const panel = $('[data-panel="orders"]');
    const open = state.data.orders.filter((o) => o.stage !== 'cancelled');
    panel.innerHTML = `
      <div class="card"><div class="card-head"><div><h2>Orders pipeline</h2><p class="muted">Accountant → Collection → Approval → Printing → Printed. Balances and red-line items are risk flags from the order form.</p></div></div>
      <form id="orderForm" class="form-grid">
        <label>Client<input name="client" required></label><label>Representative<select name="rep_name">${repOptions('', true)}</select></label>
        <label>Region<select name="region"><option value="">—</option><option>Western</option><option>Eastern</option></select></label>
        <label>Stage<select name="stage">${[...STAGES, ['on_hold', 'On hold']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label>Kind<select name="kind"><option>order</option><option>return</option><option>compensation</option><option>addition</option></select></label>
        <label>Net amount (ex-VAT)<input name="amount_net" type="number" step="0.01" min="0"></label>
        <label>Balance total<input name="balance_total" type="number" step="0.01" min="0"></label>
        <label>Balance over 90<input name="balance_over90" type="number" step="0.01" min="0"></label>
        <label>Next owner<input name="next_owner"></label>
        <label class="wide">Red-line items<input name="red_line_items" placeholder="Items at the client over 90 days"></label>
        <label class="check"><input name="stagnant_stock" type="checkbox"> Stagnant-stock risk</label>
        <label class="full">Note<textarea name="note"></textarea></label>
        <div class="full"><button class="btn primary" type="submit">Add order</button></div>
      </form></div>
      <div class="pipeline">${STAGES.map(([stage, label]) => { const rows = open.filter((o) => o.stage === stage); return `<div class="stage-col"><h3>${label}<span class="pill">${rows.length}</span></h3>${rows.length ? rows.map(orderCard).join('') : empty('None')}</div>`; }).join('')}</div>
      ${open.some((o) => o.stage === 'on_hold') ? `<div class="card"><h3>On hold</h3>${open.filter((o) => o.stage === 'on_hold').map(orderCard).join('')}</div>` : ''}`;
    $('#orderForm').addEventListener('submit', async (event) => {
      event.preventDefault(); const fd = new FormData(event.currentTarget);
      await mutate(() => insertRow('mc_orders', { client: fd.get('client'), rep_name: fd.get('rep_name') || '', region: fd.get('region') || null, stage: fd.get('stage'), kind: fd.get('kind'), amount_net: numberOrNull(fd.get('amount_net')), balance_total: numberOrNull(fd.get('balance_total')), balance_over90: numberOrNull(fd.get('balance_over90')), red_line_items: fd.get('red_line_items') || null, stagnant_stock: fd.get('stagnant_stock') === 'on', note: fd.get('note') || null, next_owner: fd.get('next_owner') || null, source: 'manual' }), 'Order added');
    });
    $$('[data-advance-order]', panel).forEach((b) => b.addEventListener('click', () => mutate(() => updateRow('mc_orders', b.dataset.advanceOrder, { stage: b.dataset.next, updated_at: new Date().toISOString() }), 'Order stage updated')));
    $$('[data-delete-order]', panel).forEach((b) => b.addEventListener('click', () => { if (confirm('Delete this order?')) mutate(() => deleteRow('mc_orders', b.dataset.deleteOrder), 'Order deleted'); }));
  }

  function renderMoney() {
    const panel = $('[data-panel="money"]'); const today = riyadhToday();
    panel.innerHTML = `<div class="card"><div class="card-head"><div><h2>Money · Collections</h2><p class="muted">Client balances you track yourself. Payments are capped at the total due by the database.</p></div></div>
      <form id="collectionForm" class="form-grid"><label>Client<input name="client" required></label><label>Total due<input name="total_due" type="number" step="0.01" min="0" required></label><label>Already collected<input name="collected" type="number" step="0.01" min="0" value="0"></label><label>Due date<input name="due_date" type="date"></label><label class="wide">Note<input name="note"></label><div class="full"><button class="btn primary" type="submit">Add collection</button></div></form></div>
      <div class="card"><h3>Client balances</h3>${state.data.collections.length ? `<div class="list">${state.data.collections.map((c) => { const total = Number(c.total_due), paid = Number(c.collected), pct = total > 0 ? Math.min(100, paid / total * 100) : 0; const overdue = c.due_date && c.due_date < today && paid < total; return `<div class="row-item"><header><b>${esc(c.client)}</b>${overdue ? '<span class="pill red">Overdue</span>' : ''}</header><div class="progress"><i style="width:${pct}%"></i></div><p class="meta">Collected ${esc(formatSAR(paid))} of ${esc(formatSAR(total))} · Remaining <b>${esc(formatSAR(total - paid))}</b>${c.due_date ? ` · Due ${esc(prettyDate(c.due_date))}` : ''}</p>${c.note ? `<p>${esc(c.note)}</p>` : ''}<form class="actions" data-payment-form="${esc(c.id)}"><input name="amount" type="number" step="0.01" min="0.01" placeholder="Payment amount" required style="max-width:170px"><button class="btn primary small" type="submit">Record payment</button><button class="btn danger small" data-delete-collection="${esc(c.id)}" type="button">Delete</button></form></div>`; }).join('')}</div>` : empty('No collection records yet.')}</div>`;
    $('#collectionForm').addEventListener('submit', async (event) => { event.preventDefault(); const fd = new FormData(event.currentTarget); await mutate(() => insertRow('mc_collections', { client: fd.get('client'), total_due: Number(fd.get('total_due')), collected: Number(fd.get('collected') || 0), due_date: fd.get('due_date') || null, note: fd.get('note') || null }), 'Collection added'); });
    $$('[data-payment-form]', panel).forEach((form) => form.addEventListener('submit', async (event) => { event.preventDefault(); const c = state.data.collections.find((x) => x.id === form.dataset.paymentForm); const amount = Number(new FormData(form).get('amount')); await mutate(() => updateRow('mc_collections', c.id, { collected: Math.min(Number(c.total_due), Number(c.collected) + amount), updated_at: new Date().toISOString() }), 'Payment recorded'); }));
    $$('[data-delete-collection]', panel).forEach((b) => b.addEventListener('click', () => { if (confirm('Delete this collection record?')) mutate(() => deleteRow('mc_collections', b.dataset.deleteCollection), 'Collection deleted'); }));
  }

  function renderTeam() {
    const panel = $('[data-panel="team"]');
    const rows = state.data.performance.filter((p) => p.month === state.performanceMonth).map((p) => ({ ...p, pct: p.target && Number(p.target) > 0 ? Number(p.net_sales) / Number(p.target) * 100 : null })).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || Number(b.net_sales) - Number(a.net_sales));
    panel.innerHTML = `<div class="card"><div class="card-head"><div><h2>Team ranking</h2><p class="muted">Monthly achievement by representative. Targets stay blank when not officially set.</p></div><label>Month<input id="performanceMonthInput" type="month" value="${esc(state.performanceMonth)}"></label></div>
      ${rows[0] ? `<div class="hero"><p class="eyebrow">Top performer · ${esc(monthLabel(state.performanceMonth))}</p><h2>${esc(rows[0].rep_name)}</h2><p>${esc(formatSAR(rows[0].net_sales))}${rows[0].pct !== null ? ` · ${esc(formatPercent(rows[0].pct))} of target` : ''}</p></div>` : ''}
      <form id="performanceForm" class="form-grid"><label>Representative<select name="rep_name">${repOptions()}</select></label><label>Month<input name="month" type="month" value="${esc(state.performanceMonth)}" required></label><label>Net sales<input name="net_sales" type="number" step="0.01" required></label><label>Target<input name="target" type="number" step="0.01"></label><div class="full"><button class="btn primary" type="submit">Save performance</button></div></form></div>
      <div class="card"><h3>Ranking</h3>${rows.length ? `<div class="list">${rows.map((p, i) => { const rep = state.data.reps.find((r) => r.name === p.rep_name); return `<div class="row-item" data-rep-open="${esc(p.rep_name)}" style="cursor:pointer"><header><b>#${i + 1} · ${esc(p.rep_name)}</b><span class="pill" style="border-left:6px solid ${esc(rep?.color || '#071d3a')}">${esc(rep?.region || '')}</span></header><div class="progress"><i style="width:${Math.min(100, p.pct || 0)}%"></i></div><p class="meta">${esc(formatSAR(p.net_sales))} net ex-VAT ${p.target ? `of ${esc(formatSAR(p.target))} · ${esc(formatPercent(p.pct))}` : '· Target not available'}</p></div>`; }).join('')}</div>` : empty('No performance figures stored for this month.')}</div>`;
    $('#performanceMonthInput').addEventListener('change', (e) => { state.performanceMonth = e.target.value; renderTeam(); });
    $('#performanceForm').addEventListener('submit', async (event) => { event.preventDefault(); const fd = new FormData(event.currentTarget); const existing = state.data.performance.find((p) => p.rep_name === fd.get('rep_name') && p.month === fd.get('month')); const payload = { rep_name: fd.get('rep_name'), month: fd.get('month'), net_sales: Number(fd.get('net_sales')), target: numberOrNull(fd.get('target')), updated_at: new Date().toISOString() }; await mutate(() => existing ? updateRow('mc_performance', existing.id, payload) : insertRow('mc_performance', payload), 'Performance saved'); });
  }

  function renderSales() {
    const panel = $('[data-panel="sales"]');
    const months = state.data.salesMonths; const summary = months.find((m) => m.month === state.salesMonth);
    const reps = state.data.salesReps.filter((r) => r.month === state.salesMonth).sort((a, b) => Number(b.net_sales) - Number(a.net_sales));
    const max = Math.max(1, ...reps.map((r) => Number(r.net_sales)));
    panel.innerHTML = `<div class="card"><div class="card-head"><div><h2>Sales</h2><p class="muted">Net ex-VAT by region and representative.</p></div><label>Month<select id="salesMonthSelect">${months.map((m) => `<option value="${esc(m.month)}" ${m.month === state.salesMonth ? 'selected' : ''}>${esc(monthLabel(m.month))}</option>`).join('')}</select></label></div>
      ${summary ? `<div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)"><div class="kpi"><span>Total</span><b>${esc(formatSAR(Number(summary.west_net) + Number(summary.east_net)))}</b></div><div class="kpi"><span>Western</span><b>${esc(formatSAR(summary.west_net))}</b></div><div class="kpi"><span>Eastern</span><b>${esc(formatSAR(summary.east_net))}</b></div></div>` : empty('No regional sales stored for this month.')}
      <form id="salesMonthForm" class="form-grid"><label>Month<input name="month" type="month" value="${esc(state.salesMonth)}" required></label><label>Western net<input name="west_net" type="number" step="0.01" value="${summary ? esc(summary.west_net) : ''}" required></label><label>Eastern net<input name="east_net" type="number" step="0.01" value="${summary ? esc(summary.east_net) : ''}" required></label><div class="full"><button class="btn primary" type="submit">Save region sales</button></div></form></div>
      <div class="card"><div class="card-head"><h3>By representative</h3></div>${reps.length ? `<div class="list">${reps.map((r) => `<div class="row-item"><header><b>${esc(r.rep_name)}</b><span class="pill">${esc(r.region)}</span></header><div class="progress"><i style="width:${Number(r.net_sales) / max * 100}%"></i></div><p class="meta">${esc(formatSAR(r.net_sales))} net ex-VAT</p></div>`).join('')}</div>` : empty('No per-representative sales stored for this month yet.')}
      <form id="salesRepForm" class="form-grid" style="margin-top:16px"><label>Representative<select name="rep_name">${repOptions()}</select></label><label>Net sales<input name="net_sales" type="number" step="0.01" required></label><label>Month<input name="month" type="month" value="${esc(state.salesMonth)}" required></label><div class="full"><button class="btn primary" type="submit">Save representative sales</button></div></form></div>`;
    $('#salesMonthSelect')?.addEventListener('change', (e) => { state.salesMonth = e.target.value; renderSales(); });
    $('#salesMonthForm').addEventListener('submit', async (event) => { event.preventDefault(); const fd = new FormData(event.currentTarget); const month = fd.get('month'); const payload = { month, west_net: Number(fd.get('west_net')), east_net: Number(fd.get('east_net')), updated_at: new Date().toISOString() }; const existing = state.data.salesMonths.find((m) => m.month === month); await mutate(async () => { if (existing) { const res = await rest('mc_sales_months', { method: 'PATCH', query: `month=eq.${encodeURIComponent(month)}`, body: payload, prefer: 'return=representation' }); return res; } return insertRow('mc_sales_months', payload); }, 'Regional sales saved'); });
    $('#salesRepForm').addEventListener('submit', async (event) => { event.preventDefault(); const fd = new FormData(event.currentTarget); const rep = state.data.reps.find((r) => r.name === fd.get('rep_name')); const existing = state.data.salesReps.find((r) => r.month === fd.get('month') && r.rep_name === fd.get('rep_name')); const payload = { month: fd.get('month'), rep_name: fd.get('rep_name'), region: rep?.region || 'Western', net_sales: Number(fd.get('net_sales')), updated_at: new Date().toISOString() }; await mutate(() => existing ? updateRow('mc_sales_reps', existing.id, payload) : insertRow('mc_sales_reps', payload), 'Representative sales saved'); });
  }

  function renderCalendar() {
    const panel = $('[data-panel="calendar"]');
    const cursor = new Date(`${state.calendarCursor}T12:00:00Z`);
    const year = cursor.getUTCFullYear(), monthIndex = cursor.getUTCMonth();
    const first = new Date(Date.UTC(year, monthIndex, 1)); const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const saturdayFirstOffset = (first.getUTCDay() + 1) % 7;
    const cells = [];
    for (let i = 0; i < saturdayFirstOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7) cells.push(null);
    const dateFor = (d) => `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    panel.innerHTML = `<div class="card"><div class="calendar-head"><button class="btn ghost" id="calPrev" type="button">← Previous</button><div style="text-align:center"><h2 style="margin-bottom:2px">${esc(new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(cursor))}</h2><p class="muted" style="margin:0">Saturday-first · same events as the system calendar</p></div><button class="btn ghost" id="calNext" type="button">Next →</button></div>
      <div class="calendar-grid"><div class="dow">Sat</div><div class="dow">Sun</div><div class="dow">Mon</div><div class="dow">Tue</div><div class="dow">Wed</div><div class="dow">Thu</div><div class="dow">Fri</div>
      ${cells.map((d) => { if (!d) return '<div class="day out"></div>'; const date = dateFor(d); const dayEvents = state.data.events.filter((e) => e.event_date === date); return `<div class="day ${date === riyadhToday() ? 'today' : ''}"><b>${d}</b>${dayEvents.map((e) => `<div class="event ${e.done ? 'done' : ''}">${esc(e.title)}</div>`).join('')}</div>`; }).join('')}</div></div>
      <div class="card"><div class="card-head"><h3>Events</h3></div><form id="eventForm" class="form-grid"><label>Date<input name="event_date" type="date" required></label><label>Title<input name="title" required></label><label>Kind<select name="kind"><option>event</option><option>workday</option><option>meeting</option><option>holiday</option><option>leave</option><option>followup</option></select></label><label>Location<input name="location"></label><label>Representative<select name="rep_name">${repOptions('', true)}</select></label><label>Note<input name="note"></label><div class="full"><button class="btn primary" type="submit">Add event</button></div></form>
      <div class="list" style="margin-top:14px">${state.data.events.filter((e) => monthOf(e.event_date) === monthOf(state.calendarCursor)).map((e) => `<div class="row-item"><header><b>${esc(e.title)}</b><span class="pill">${esc(prettyDate(e.event_date))}</span></header><p class="meta">${esc(e.kind)} ${e.location ? `· ${esc(e.location)}` : ''} ${e.rep_name ? `· ${esc(e.rep_name)}` : ''}</p>${e.note ? `<p>${esc(e.note)}</p>` : ''}<div class="actions"><button class="btn ghost small" data-toggle-event="${esc(e.id)}" data-done="${e.done ? 'false' : 'true'}" type="button">${e.done ? 'Mark not done' : 'Mark done'}</button><button class="btn danger small" data-delete-event="${esc(e.id)}" type="button">Delete</button></div></div>`).join('') || empty('No events in this month.')}</div></div>`;
    $('#calPrev').addEventListener('click', () => { state.calendarCursor = addMonths(state.calendarCursor, -1); renderCalendar(); });
    $('#calNext').addEventListener('click', () => { state.calendarCursor = addMonths(state.calendarCursor, 1); renderCalendar(); });
    $('#eventForm').addEventListener('submit', async (event) => { event.preventDefault(); const fd = new FormData(event.currentTarget); const date = fd.get('event_date'); const key = `manual-${date}-${Date.now()}`; await mutate(() => insertRow('mc_plan_events', { event_key: key, event_date: date, title: fd.get('title'), location: fd.get('location') || null, rep_name: fd.get('rep_name') || null, kind: fd.get('kind'), note: fd.get('note') || null, done: false }), 'Event added'); });
    $$('[data-toggle-event]', panel).forEach((b) => b.addEventListener('click', () => mutate(() => updateRow('mc_plan_events', b.dataset.toggleEvent, { done: b.dataset.done === 'true' }), 'Event updated')));
    $$('[data-delete-event]', panel).forEach((b) => b.addEventListener('click', () => { if (confirm('Delete this event?')) mutate(() => deleteRow('mc_plan_events', b.dataset.deleteEvent), 'Event deleted'); }));
  }

  function calcItemHtml(item, index) {
    const productOptions = ['<option value="">Custom price</option>', ...state.data.products.map((p) => `<option value="${esc(p.name)}" ${item.product === p.name ? 'selected' : ''}>${esc(p.name)} — ${esc(formatPlain(p.price_ex_vat))}</option>`)].join('');
    return `<div class="calc-item" data-calc-item="${index}"><div class="card-head"><h3>Item ${index + 1}</h3>${state.calcItems.length > 1 ? `<button class="btn danger small" data-remove-calc="${index}" type="button">Remove</button>` : ''}</div>
      <label class="calc-box cb-product">Product<select data-calc-field="product">${productOptions}</select></label>
      <div class="calc-tiles">
        <label class="calc-box cb-qty">Quantity<input data-calc-field="qty" type="number" step="0.01" min="0" value="${esc(item.qty)}"></label>
        <label class="calc-box cb-price">Public price (ex-VAT)<input data-calc-field="price" type="number" step="0.01" min="0" value="${esc(item.price)}"></label>
        <label class="calc-box cb-discount">Client discount %<input data-calc-field="discount" type="number" step="0.01" value="${esc(item.discount)}"></label>
        <label class="calc-box cb-bonus">Bonus %<input data-calc-field="bonus" type="number" step="0.01" value="${esc(item.bonus)}"></label>
      </div>
      <label class="calc-box cb-extra-paid">Extra % · public price, paid qty (no bonus)<input data-calc-field="extraPaid" type="number" step="0.01" value="${esc(item.extraPaid)}"></label>
      <label class="calc-box cb-extra-all">Extra % · public price, all units (with bonus)<input data-calc-field="extraAll" type="number" step="0.01" value="${esc(item.extraAll)}"></label>
      <div class="calc-tiles">
        <label class="calc-box cb-extra-net">Extra % · on net<input data-calc-field="extraNet" type="number" step="0.01" value="${esc(item.extraNet)}"></label>
        <label class="calc-box cb-points">Points %<input data-calc-field="points" type="number" step="0.01" value="${esc(item.points)}"></label>
      </div>
      <p class="calc-section">Offer</p><div class="offer-group">${CALC_OFFERS.map((offer) => `<button type="button" data-offer="${offer.key}" class="${item.offer === offer.key ? 'active' : ''}">${offer.label}</button>`).join('')}</div></div>`;
  }
  function updateCalcResult() {
    const totals = calcTotals(state.calcItems); const el = $('#calcResultValue'); if (el) el.textContent = formatPercent(totals.netDiscount);
  }
  function renderCalc(force = false) {
    const panel = $('[data-panel="calc"]'); if (!panel) return;
    if (state.calcRendered && !force) { updateCalcResult(); return; }
    panel.innerHTML = `<div class="card"><div class="card-head"><div><h2>Discount & Bonus Calculator</h2><p class="muted">All math is ex-VAT. The only result is the final Net discount % over all received units.</p></div><button id="addCalcItem" class="btn gold" type="button" ${state.calcItems.length >= MAX_CALC_ITEMS ? 'disabled' : ''}>Add item</button></div>
      <div id="calcItems">${state.calcItems.map(calcItemHtml).join('')}</div>
      <div class="calc-result"><span>Net discount</span><b id="calcResultValue">—</b></div>
      <p class="fineprint">Offers: 1+1 pays for ceil(quantity ÷ 2); 50% off the second charges 1.5× per pair; 25% off the second charges 1.75× per pair; an odd remaining unit is full price.</p></div>`;
    state.calcRendered = true; updateCalcResult();
    $('#addCalcItem').addEventListener('click', () => { if (state.calcItems.length < MAX_CALC_ITEMS) { state.calcItems.push(emptyCalcItem()); state.calcRendered = false; renderCalc(true); } });
    panel.oninput = panel.onchange = (event) => {
      const wrap = event.target.closest('[data-calc-item]'); if (!wrap) return;
      const index = Number(wrap.dataset.calcItem); const field = event.target.dataset.calcField; if (!field) return;
      state.calcItems[index][field] = event.target.value;
      if (field === 'product') { const product = state.data.products.find((p) => p.name === event.target.value); if (product) { state.calcItems[index].price = String(product.price_ex_vat); const priceInput = wrap.querySelector('[data-calc-field="price"]'); if (priceInput) priceInput.value = product.price_ex_vat; } }
      updateCalcResult();
    };
    panel.onclick = (event) => {
      const offerButton = event.target.closest('[data-offer]'); const removeButton = event.target.closest('[data-remove-calc]');
      if (offerButton) { const wrap = offerButton.closest('[data-calc-item]'); const index = Number(wrap.dataset.calcItem); state.calcItems[index].offer = offerButton.dataset.offer; $$('[data-offer]', wrap).forEach((b) => b.classList.toggle('active', b === offerButton)); updateCalcResult(); }
      if (removeButton) { state.calcItems.splice(Number(removeButton.dataset.removeCalc), 1); state.calcRendered = false; renderCalc(true); }
    };
  }

  async function mutate(operation, successMessage) {
    try { await operation(); toast(successMessage); await loadAll(); }
    catch (error) { showGlobalError(error.message); toast('Could not save'); }
  }

  function bindChrome() {
    $$('.tab').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
    document.addEventListener('click', (event) => { const trigger = event.target.closest('[data-rep-open]'); if (trigger) openRep(trigger.dataset.repOpen); });
    $('#refreshBtn').addEventListener('click', loadAll);
    $('#signOutBtn').addEventListener('click', signOut);
    $('#loginForm').addEventListener('submit', async (event) => {
      event.preventDefault(); const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true; $('#loginError').textContent = '';
      try { await signIn($('#loginEmail').value.trim(), $('#loginPassword').value); showMain(); await loadAll(); }
      catch (error) { $('#loginError').textContent = error.message; }
      finally { button.disabled = false; }
    });
    $('#resetForm').addEventListener('submit', async (event) => {
      event.preventDefault(); const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true; $('#resetError').textContent = '';
      try { await setNewPassword($('#newPassword').value); saveSession(null); showLogin('Password saved. Sign in with your new password.'); }
      catch (error) { $('#resetError').textContent = error.message; }
      finally { button.disabled = false; }
    });
    const updateOnline = () => { $('#offlineBanner').classList.toggle('hidden', navigator.onLine); if (!navigator.onLine) setSync('Offline'); };
    window.addEventListener('online', updateOnline); window.addEventListener('offline', updateOnline); updateOnline();
  }

  async function boot() {
    bindChrome();
    if (!CFG?.supabaseUrl || !CFG?.supabaseAnonKey) { showLogin('Supabase configuration is missing. The app cannot load live data.'); return; }
    if (handleRecoveryLink()) { showReset(); return; }
    state.session = readSession();
    if (!state.session) { showLogin(); return; }
    if (state.session.user?.email && state.session.user.email.toLowerCase() !== 'sabry.fayez@shafy.org') {
      saveSession(null); showLogin('This private app accepts only the SHAFY owner account.'); return;
    }
    showMain(); setSync('Restoring session…');
    try { await ensureSession(); await loadAll(); }
    catch (error) { saveSession(null); showLogin(error.message); }
  }
  document.addEventListener('DOMContentLoaded', boot);
}
