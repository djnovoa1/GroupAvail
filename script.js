/* GroupAvail scheduling script
   - supports loading events from localStorage keyed by code
   - requires participant name before allowing edits
   - stores each participant's grid under event.participants[name]
   - aggregates participant grids to show overall availability
*/

const scheduleEl = document.querySelector('#schedule');
const eventTitleEl = document.getElementById('eventTitle');
const eventCodeEl = document.getElementById('eventCode');
const eventLocationEl = document.getElementById('eventLocation');
const eventTzEl = document.getElementById('eventTz');
const eventParticipantsEl = document.getElementById('eventParticipants');
const userBadgeEl = document.getElementById('userBadge');

let days = [ { short: 'Mon' }, { short: 'Tue' }, { short: 'Wed' }, { short: 'Thu' }, { short: 'Fri' }, { short: 'Sat' }, { short: 'Sun' } ];
let times = [ '9:00 AM','10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM','7:00 PM','8:00 PM' ];
const states = ['empty', 'maybe', 'available'];

function loadEvents() {
  try { return JSON.parse(localStorage.getItem('groupavail:events') || '{}'); } catch (e) { return {}; }
}
function saveEvents(map) { localStorage.setItem('groupavail:events', JSON.stringify(map)); }

function seedEmptyGrid() {
  const g = [];
  for (let r = 0; r < times.length; r++) {
    const row = [];
    for (let c = 0; c < days.length; c++) row.push('empty');
    g.push(row);
  }
  return g;
}

function createScheduleMarkup(grid) {
  const headerCells = ['<div class="time-header corner">Time</div>']
    .concat(days.map((day) => `<div class="day-header"><span>${day.short}</span></div>`))
    .join('');

  const rows = times.map((time, rowIndex) => {
    const cells = grid[rowIndex].map((cellState, colIndex) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `slot ${cellState}`;
      cell.dataset.row = String(rowIndex);
      cell.dataset.col = String(colIndex);
      cell.setAttribute('aria-label', `${days[colIndex].short} ${time} ${cellState}`);
      cell.title = `${days[colIndex].short} ${time}`;
      return cell.outerHTML;
    }).join('');

    return `
      <div class="time-row">
        <div class="time-label">${time}</div>
        ${cells}
      </div>
    `;
  }).join('');

  return `
    <div class="schedule-grid">
      ${headerCells}
      ${rows}
    </div>
  `;
}

// Aggregate participants => numeric score per cell -> representative state
function aggregatedGridFromEvent(event) {
  const rows = times.length;
  const cols = days.length;
  const scores = Array.from({ length: rows }, () => Array(cols).fill(0));
  const participantNames = Object.keys(event.participants || {});
  if (participantNames.length === 0) return seedEmptyGrid();

  participantNames.forEach((p) => {
    const g = event.participants[p] || seedEmptyGrid();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const s = g[r][c];
        scores[r][c] += s === 'available' ? 1 : s === 'maybe' ? 0.6 : 0;
      }
    }
  });

  // average
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      scores[r][c] = scores[r][c] / participantNames.length;
    }
  }

  const out = Array.from({ length: rows }, () => Array(cols).fill('empty'));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = scores[r][c];
      out[r][c] = v >= 0.75 ? 'available' : v >= 0.35 ? 'maybe' : 'empty';
    }
  }
  return out;
}

function updateSummaryFromGrid(grid) {
  const summaryTimestamp = document.querySelector('.summary-timestamp');
  const summaryScore = document.querySelector('.summary-score');
  const summaryBar = document.querySelector('.summary-bar span');

  // pick best by score heuristic
  let best = { r: 0, c: 0, s: -1 };
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const s = grid[r][c] === 'available' ? 1 : grid[r][c] === 'maybe' ? 0.6 : 0;
      if (s > best.s) best = { r, c, s };
    }
  }

  // compute available count on best row
  const availableCount = grid[best.r].filter((x) => x === 'available').length;
  const people = Number(eventParticipantsEl?.textContent?.match(/\d+/)?.[0]) || Math.max(1, Object.keys(currentEvent.participants || {}).length);
  const share = Math.min(100, Math.round(((availableCount) / Math.max(1, people)) * 100));

  if (summaryTimestamp) summaryTimestamp.textContent = `${days[best.c].short} • ${times[best.r]}`;
  if (summaryScore) summaryScore.textContent = `${availableCount}/${people} available`;
  if (summaryBar) summaryBar.style.width = `${share}%`;
}

// update DOM slots to reflect grid
function renderGrid(grid) {
  scheduleEl.innerHTML = createScheduleMarkup(grid);
}

// toggle personal grid and persist
function attachInteraction(currentName, eventCode) {
  scheduleEl.addEventListener('click', (ev) => {
    const button = ev.target.closest('.slot');
    if (!button) return;
    if (!currentName) { showNameModal(); return; }

    const r = Number(button.dataset.row);
    const c = Number(button.dataset.col);

    const events = loadEvents();
    const evObj = events[eventCode];
    if (!evObj) return;

    evObj.participants = evObj.participants || {};
    const pgrid = evObj.participants[currentName] || seedEmptyGrid();

    const cur = pgrid[r][c];
    const next = states[(states.indexOf(cur) + 1) % states.length];
    pgrid[r][c] = next;
    evObj.participants[currentName] = pgrid;
    events[eventCode] = evObj;
    saveEvents(events);

    // re-render aggregated
    const agg = aggregatedGridFromEvent(evObj);
    renderGrid(agg);
    updateSummaryFromGrid(agg);
    updateParticipantList(evObj);
  });
}

function updateParticipantList(eventObj) {
  const names = Object.keys(eventObj.participants || {});
  eventParticipantsEl.textContent = `🧭 ${Math.max(names.length, eventObj.participantsEstimate || 0)} people`;
  const list = document.querySelector('.participant-list');
  if (!list) return;
  list.innerHTML = names.map((n, i) => `
    <li>
      <div class="person">
        <span class="avatar avatar-${['blue','green','orange','purple','pink'][i%5]}">${n.charAt(0).toUpperCase()}</span>
        <span>${n}</span>
      </div>
      <span class="status-dot ${i%3===0?'available':i%3===1?'maybe':'unavailable'}"></span>
    </li>
  `).join('') || '<li style="color:var(--muted)">No participants yet</li>';
}

function showNameModal() {
  // simple prompt-style modal
  const overlay = document.createElement('div');
  overlay.style.position = 'fixed'; overlay.style.inset = 0; overlay.style.background = 'rgba(2,6,23,0.5)'; overlay.style.display = 'grid'; overlay.style.placeItems = 'center';
  const box = document.createElement('div'); box.style.background = 'white'; box.style.padding = '18px'; box.style.borderRadius = '12px'; box.style.minWidth = '320px';
  box.innerHTML = `<div style="font-weight:800;margin-bottom:8px">Enter your name</div>`;
  const input = document.createElement('input'); input.placeholder = 'Your name'; input.style.padding='10px'; input.style.width='100%'; input.style.marginBottom='8px';
  const btn = document.createElement('button'); btn.className='primary-button'; btn.textContent='Join';
  btn.addEventListener('click', () => {
    const name = input.value.trim();
    if (!name) return alert('Please enter a name');
    overlay.remove();
    // append to URL so refresh keeps name
    const u = new URL(location.href);
    u.searchParams.set('name', name);
    history.replaceState({}, '', u.toString());
    initialize();
  });
  box.appendChild(input); box.appendChild(btn); overlay.appendChild(box); document.body.appendChild(overlay);
}

let currentEvent = null;

function initialize() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const name = params.get('name');

  // show user badge if name present
  userBadgeEl.textContent = name ? `👤 ${name}` : '';

  if (!code) {
    // no event code — redirect to welcome
    // show a friendly message and link
    scheduleEl.innerHTML = '<div style="padding:24px;color:var(--muted)">No event selected. Visit <a href="welcome.html">Home</a> to join or create an event.</div>';
    return;
  }

  const events = loadEvents();
  const ev = events[code];
  if (!ev) {
    scheduleEl.innerHTML = `<div style="padding:24px;color:var(--muted)">Event with code <strong>${code}</strong> not found. <a href="welcome.html">Go back</a></div>`;
    return;
  }

  currentEvent = ev;
  // sync local times/days if present
  if (ev.times) times = ev.times.slice();
  if (ev.days) days = ev.days.slice();

  // populate header
  if (eventTitleEl) eventTitleEl.textContent = ev.title || 'Event';
  if (eventLocationEl) eventLocationEl.textContent = ev.location || '';
  if (eventTzEl) eventTzEl.textContent = ev.tz || '';
  if (eventParticipantsEl) eventParticipantsEl.textContent = `🧭 ${Math.max(Object.keys(ev.participants || {}).length, ev.participantsEstimate || 0)} people`;
  if (eventCodeEl) eventCodeEl.textContent = code;

  // render aggregated grid
  const agg = aggregatedGridFromEvent(ev);
  renderGrid(agg);
  updateSummaryFromGrid(agg);
  updateParticipantList(ev);

  // ensure name provided before allowing interaction
  if (!name) {
    showNameModal();
    attachInteraction(null, code);
  } else {
    attachInteraction(name, code);
  }

  // wire share button
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', () => {
    const url = `${location.origin}${location.pathname}?code=${code}`;
    navigator.clipboard?.writeText(url).then(() => alert('Link copied to clipboard'));
  });
}

initialize();
