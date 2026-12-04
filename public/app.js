// Frontend for the Sports Betting Tracker: tabs, client-side validation, API calls and result tables.

// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const money = (n) => (n == null ? '—' : '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

function showBanner(message, ok) {
  const b = $('#banner');
  b.textContent = message;
  b.className = 'banner ' + (ok ? 'ok' : 'err');
  b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const clearBanner = () => $('#banner').classList.add('hidden');

// Calls the API and returns the JSON body; throws an Error with the server's message on failure.
async function api(url, options = {}) {
  const opts = { ...options, headers: { 'Content-Type': 'application/json' } };
  if (opts.body) opts.body = JSON.stringify(opts.body);
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status}).`);
  return data;
}

// Builds a table. columns: [{ key, label, num?, fmt?(value,row), cls?(value,row) }]
function renderTable(columns, rows, { rowClass } = {}) {
  if (!rows.length) return '<p class="muted">No rows found.</p>';
  const head = columns.map((c) => `<th class="${c.num ? 'num' : ''}">${escapeHtml(c.label)}</th>`).join('');
  const body = rows.map((r) => {
    const cells = columns.map((c) => {
      const v = r[c.key];
      const text = c.fmt ? c.fmt(v, r) : v ?? '—';
      const cls = [c.num ? 'num' : '', c.cls ? c.cls(v, r) : ''].join(' ').trim();
      return `<td class="${cls}">${escapeHtml(text)}</td>`;
    }).join('');
    return `<tr class="${rowClass ? rowClass(r) : ''}">${cells}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const signClass = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const isPositiveInt = (s) => /^\d+$/.test(String(s).trim()) && Number(s) > 0;

// Disables the submit button while a request runs.
async function withBusy(form, fn) {
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

// ---------- tabs ----------
const loadedTabs = new Set();
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
    $('#tab-' + tab.dataset.tab).classList.remove('hidden');
    clearBanner();
    // Load dropdowns / default results the first time a tab opens.
    const name = tab.dataset.tab;
    if (loadedTabs.has(name)) return;
    loadedTabs.add(name);
    if (name === 'bet') loadEventOptions('#bet-event', '');
    if (name === 'settle') loadEventOptions('#settle-event', '');
    if (name === 'leaderboard') $('#leaderboard-form').requestSubmit();
    if (name === 'market') $('#market-form').requestSubmit();
  });
});

// ---------- searchable Scheduled-event dropdown (Place Bet + Settle Event) ----------
async function loadEventOptions(selectSel, search) {
  const select = $(selectSel);
  select.innerHTML = '<option value="">Loading…</option>';
  try {
    const { events } = await api('/api/bets/events?search=' + encodeURIComponent(search));
    if (!events.length) {
      select.innerHTML = '<option value="">No Scheduled events match</option>';
      return;
    }
    select.innerHTML = '<option value="">— choose an event —</option>' + events.map((e) =>
      `<option value="${e.eventID}">#${e.eventID} · ${escapeHtml(e.eventName)} · ${e.scheduledAt} · A ${e.oddsA ?? '—'} / B ${e.oddsB ?? '—'}</option>`
    ).join('') + (events.length === 100 ? '<option disabled>Showing first 100: type to narrow the search</option>' : '');
  } catch (err) {
    select.innerHTML = '<option value="">Could not load events</option>';
    showBanner(err.message, false);
  }
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
$('#bet-event-search').addEventListener('input', debounce((e) => loadEventOptions('#bet-event', e.target.value.trim()), 300));
$('#settle-event-search').addEventListener('input', debounce((e) => loadEventOptions('#settle-event', e.target.value.trim()), 300));

// ---------- 1. Register User ----------
$('#register-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const body = { firstName: f.firstName.value.trim(), lastName: f.lastName.value.trim(), phone: f.phone.value.trim() };
  if (!body.firstName || !body.lastName || !body.phone) return showBanner('First name, last name and phone number are all required.', false);
  const digits = body.phone.replace(/\D/g, '').length;
  if (!/^\+?[0-9 ()-]{7,20}$/.test(body.phone) || digits < 7 || digits > 15) {
    return showBanner('Phone number must contain 7–15 digits (digits, spaces, +, -, parentheses only).', false);
  }
  withBusy(f, async () => {
    try {
      const data = await api('/api/users', { method: 'POST', body });
      showBanner(data.message, true);
      f.reset();
      $('#lookup-form').userID.value = data.userID;
      await lookupUser(data.userID);
    } catch (err) {
      showBanner(err.message, false);
    }
  });
});

async function lookupUser(userID) {
  const out = $('#lookup-result');
  out.innerHTML = '';
  const { user, phones } = await api('/api/users/' + encodeURIComponent(userID));
  out.innerHTML = renderTable(
    [{ key: 'userID', label: 'User ID', num: true }, { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' }, { key: 'phones', label: 'Phone numbers' }],
    [{ ...user, phones: phones.join(', ') || '(none)' }]
  );
}

$('#lookup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.userID.value.trim();
  if (!isPositiveInt(id)) return showBanner('User ID must be a positive whole number.', false);
  withBusy(e.target, async () => {
    try {
      await lookupUser(id);
      clearBanner();
    } catch (err) {
      $('#lookup-result').innerHTML = '';
      showBanner(err.message, false);
    }
  });
});

// ---------- 2. Place Bet ----------
$('#bet-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    userID: f.userID.value.trim(),
    eventID: f.eventID.value,
    pickedSide: f.pickedSide.value,
    stake: f.stake.value.trim()
  };
  if (!isPositiveInt(body.userID)) return showBanner('User ID must be a positive whole number.', false);
  if (!body.eventID) return showBanner('Please choose a Scheduled event.', false);
  if (body.pickedSide !== 'A' && body.pickedSide !== 'B') return showBanner('Please pick side A or B.', false);
  if (!/^\d+(\.\d{1,2})?$/.test(body.stake) || !(Number(body.stake) > 0)) {
    return showBanner('Stake must be a number greater than 0 with at most 2 decimal places.', false);
  }
  withBusy(f, async () => {
    try {
      const data = await api('/api/bets', { method: 'POST', body });
      showBanner(data.message, true);
      f.stake.value = '';
      await showBetHistory(body.userID, data.ticketReference);
    } catch (err) {
      showBanner(err.message, false);
    }
  });
});

async function showBetHistory(userID, highlightTicket) {
  const out = $('#bet-history');
  try {
    const { user, bets } = await api('/api/bets/user/' + encodeURIComponent(userID));
    out.innerHTML = `<h3>Bet history: ${escapeHtml(user.firstName)} ${escapeHtml(user.lastName)} (user ${user.userID})</h3>` +
      (bets.length === 100 ? '<p class="hint">Showing the 100 most recent bets.</p>' : '') +
      renderTable([
        { key: 'ticketReference', label: 'Ticket' },
        { key: 'placedAt', label: 'Placed' },
        { key: 'eventName', label: 'Event' },
        { key: 'scheduledAt', label: 'Event date' },
        { key: 'pickedSide', label: 'Side' },
        { key: 'stake', label: 'Stake', num: true, fmt: money },
        { key: 'oddsAtPlacement', label: 'Odds', num: true },
        { key: 'eventStatus', label: 'Status' },
        { key: 'result', label: 'Result', cls: (v) => (v === 'Won' ? 'pos' : v === 'Lost' ? 'neg' : '') },
        { key: 'payout', label: 'Payout', num: true, fmt: money }
      ], bets, { rowClass: (r) => (r.ticketReference === highlightTicket ? 'highlight' : '') });
  } catch (err) {
    out.innerHTML = '';
    showBanner(err.message, false);
  }
}

// ---------- 3. Settle Event ----------
$('#settle-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const body = { eventID: f.eventID.value, winningSide: f.winningSide.value };
  if (!body.eventID) return showBanner('Please choose a Scheduled event.', false);
  if (body.winningSide !== 'A' && body.winningSide !== 'B') return showBanner('Please choose winning side A or B.', false);
  const label = f.eventID.selectedOptions[0].textContent;
  if (!confirm(`Settle ${label}\nwith side ${body.winningSide} as the winner? This cannot be undone.`)) return;

  withBusy(f, async () => {
    try {
      const data = await api('/api/settle', { method: 'POST', body });
      showBanner(data.message, true);
      // Use the summary sent back with the settle response; if it's missing, fetch it from the summary route.
      renderSettlement(data.bets && data.totals ? data : await api(`/api/settle/${encodeURIComponent(body.eventID)}/summary`));
      $('#summary-form').eventID.value = body.eventID;
      f.reset();
      loadEventOptions('#settle-event', '');
      loadedTabs.delete('bet'); // the settled event must disappear from the bet dropdown too
    } catch (err) {
      showBanner(err.message, false);
    }
  });
});

// View the settlement summary of any Completed event (GET /api/settle/:eventID/summary).
$('#summary-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.eventID.value.trim();
  if (!isPositiveInt(id)) return showBanner('Event ID must be a positive whole number.', false);
  withBusy(e.target, async () => {
    try {
      renderSettlement(await api(`/api/settle/${encodeURIComponent(id)}/summary`));
      clearBanner();
    } catch (err) {
      $('#settle-result').innerHTML = '';
      showBanner(err.message, false);
    }
  });
});

function renderSettlement({ event, bets, totals }) {
  const t = totals;
  $('#settle-result').innerHTML =
    `<h3>Settlement summary: #${event.eventID} ${escapeHtml(event.eventName)} (${event.scheduledAt}) · winner: side ${event.winningSide}</h3>
     <div class="summary">
       <div class="stat"><b>${t.totalBets}</b><span>bets</span></div>
       <div class="stat"><b>${t.winners}</b><span>winning bets</span></div>
       <div class="stat"><b>${money(t.totalStaked)}</b><span>total staked</span></div>
       <div class="stat"><b>${money(t.totalPayout)}</b><span>total payout</span></div>
     </div>` +
    (t.totalBets > 100 ? '<p class="hint">Table shows the top 100 bets by payout; totals include every bet.</p>' : '') +
    renderTable([
      { key: 'ticketReference', label: 'Ticket' },
      { key: 'name', label: 'User', fmt: (v, r) => `${r.firstName} ${r.lastName} (#${r.userID})` },
      { key: 'pickedSide', label: 'Side' },
      { key: 'stake', label: 'Stake', num: true, fmt: money },
      { key: 'oddsAtPlacement', label: 'Odds', num: true },
      { key: 'result', label: 'Result', cls: (v) => (v === 'Won' ? 'pos' : 'neg') },
      { key: 'payout', label: 'Payout', num: true, fmt: money }
    ], bets);
}

// ---------- 4. Leaderboard ----------
$('#leaderboard-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const minBets = f.minBets.value.trim();
  const limit = f.limit.value.trim();
  if (!isPositiveInt(minBets)) return showBanner('Minimum bets must be a positive whole number.', false);
  if (!isPositiveInt(limit) || Number(limit) > 100) return showBanner('Top N must be a whole number from 1 to 100.', false);

  withBusy(f, async () => {
    try {
      const qs = new URLSearchParams({ minBets, limit, sort: f.sort.value });
      const { rows } = await api('/api/leaderboard?' + qs);
      clearBanner();
      $('#leaderboard-result').innerHTML = renderTable([
        { key: 'rank', label: '#', num: true, fmt: (v, r) => rows.indexOf(r) + 1 },
        { key: 'name', label: 'User', fmt: (v, r) => `${r.firstName} ${r.lastName} (#${r.userID})` },
        { key: 'betsPlaced', label: 'Bets', num: true },
        { key: 'totalStaked', label: 'Total staked', num: true, fmt: money },
        { key: 'won', label: 'Won', num: true },
        { key: 'lost', label: 'Lost', num: true },
        { key: 'pending', label: 'Pending', num: true },
        { key: 'netProfit', label: 'Net profit', num: true, fmt: money, cls: signClass },
        { key: 'winPct', label: 'Win %', num: true, fmt: (v) => (v == null ? '—' : v.toFixed(1) + '%') }
      ], rows);
    } catch (err) {
      $('#leaderboard-result').innerHTML = '';
      showBanner(err.message, false);
    }
  });
});

// ---------- 5. Betting Market ----------
$('#market-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const search = f.search.value.trim();
  if (search.length > 150) return showBanner('Search text is too long (max 150 characters).', false);

  withBusy(f, async () => {
    try {
      const qs = new URLSearchParams({ status: f.status.value, search });
      const { rows } = await api('/api/market?' + qs);
      clearBanner();
      $('#market-result').innerHTML =
        (rows.length === 100 ? '<p class="hint">Showing the 100 most recent matching events. Narrow the search to see others.</p>' : '') +
        renderTable([
          { key: 'eventID', label: 'ID', num: true },
          { key: 'eventName', label: 'Event' },
          { key: 'scheduledAt', label: 'Date' },
          { key: 'eventStatus', label: 'Status', fmt: (v, r) => (r.winningSide ? `${v} (${r.winningSide} won)` : v) },
          { key: 'odds', label: 'Odds A / B', fmt: (v, r) => `${r.oddsA ?? '—'} / ${r.oddsB ?? '—'}` },
          { key: 'totalBets', label: 'Bets', num: true },
          { key: 'betsOnA', label: 'On A', num: true },
          { key: 'betsOnB', label: 'On B', num: true },
          { key: 'totalStaked', label: 'Total staked', num: true, fmt: money },
          { key: 'payoutIfA', label: 'Payout if A wins', num: true, fmt: money },
          { key: 'payoutIfB', label: 'Payout if B wins', num: true, fmt: money }
        ], rows);
    } catch (err) {
      $('#market-result').innerHTML = '';
      showBanner(err.message, false);
    }
  });
});
