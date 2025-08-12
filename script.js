/* -------------------- Utilities -------------------- */
function q(sel, root=document) { return root.querySelector(sel); }
function qa(sel, root=document) { return Array.from(root.querySelectorAll(sel)); }

/* -------------------- Start Menu -------------------- */
function toggleStartMenu() {
  const menu = q('#start-menu');
  menu.style.display = menu.style.display === 'flex' ? 'none' : 'flex';
}
document.addEventListener('click', (e) => {
  const menu = q('#start-menu');
  if (!e.target.closest('#start-button') && !e.target.closest('#start-menu')) {
    if (menu) menu.style.display = 'none';
  }
});

/* -------------------- Taskbar & Window Management -------------------- */
let zCounter = 100; // increment for z-order

function ensureTaskbarButton(winId) {
  const container = q('#taskbar-buttons');
  if (!container) return;
  let btn = q(`.taskbar-buttons button[data-id="${winId}"]`);
  const win = q(`#${winId}`);
  const title = win?.dataset?.title ?? win?.querySelector('.title-text')?.textContent?.trim() ?? winId;

  if (!btn) {
    btn = document.createElement('button');
    btn.dataset.id = winId;
    btn.textContent = title;
    btn.addEventListener('click', () => toggleMinimizeFromTaskbar(winId));
    container.appendChild(btn);
  }
  updateTaskbarButtonState(winId);
}

function removeTaskbarButton(winId) {
  const btn = q(`.taskbar-buttons button[data-id="${winId}"]`);
  if (btn) btn.remove();
}

function updateTaskbarButtonState(winId) {
  const btn = q(`.taskbar-buttons button[data-id="${winId}"]`);
  const win = q(`#${winId}`);
  if (!btn) return;
  if (!win) { btn.remove(); return; }
  const visible = isWindowVisible(winId);
  if (visible) btn.classList.add('active'); else btn.classList.remove('active');
}

function isWindowVisible(winId) {
  const w = q(`#${winId}`);
  if (!w) return false;
  return (w.style.display !== 'none') && !w.classList.contains('minimized');
}

/* Open/Close/Minimize/Restore */
function openWindow(id) {
  const el = q(`#${id}`);
  if (!el) return;
  el.classList.remove('minimized');
  el.style.display = 'block';
  // small delay to allow transition
  setTimeout(()=> el.classList.add('show'), 10);
  bringToFront(el);
  ensureTaskbarButton(id);
  updateTaskbarButtonState(id);

  // special init for mines game if necessary
  if (id === 'mines' && typeof initMines === 'function') initMines();
}
function closeWindow(id, evt) {
  if (evt) evt.stopPropagation();
  const el = q(`#${id}`);
  if (!el) return;
  el.classList.remove('show');
  setTimeout(()=> {
    el.style.display = 'none';
    removeTaskbarButton(id);
  }, 220);
}
function minimizeWindow(id, evt) {
  if (evt) evt.stopPropagation();
  const el = q(`#${id}`);
  if (!el) return;
  el.classList.add('minimized');
  el.classList.remove('show');
  setTimeout(()=> { el.style.display = 'none'; }, 220);
  updateTaskbarButtonState(id);
}
function restoreWindow(id) {
  const el = q(`#${id}`);
  if (!el) return;
  el.classList.remove('minimized');
  el.style.display = 'block';
  setTimeout(()=> el.classList.add('show'), 10);
  bringToFront(el);
  updateTaskbarButtonState(id);
}
function toggleMinimizeFromTaskbar(id) {
  const el = q(`#${id}`);
  if (!el) return;
  if (!isWindowVisible(id)) restoreWindow(id); else minimizeWindow(id);
}

/* z-order and dragging */
function bringToFront(el) {
  zCounter += 1;
  el.style.zIndex = zCounter;
}
qa('.window').forEach(el => {
  const titleBar = el.querySelector('.title-bar');
  let isDragging = false, offsetX = 0, offsetY = 0;

  titleBar.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    offsetX = e.clientX - el.offsetLeft;
    offsetY = e.clientY - el.offsetTop;
    bringToFront(el);
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    let nx = e.clientX - offsetX;
    let ny = e.clientY - offsetY;
    const desktop = q('#desktop');
    const pad = 8;
    nx = Math.max(pad, Math.min(nx, desktop.clientWidth - el.clientWidth - pad));
    ny = Math.max(pad, Math.min(ny, desktop.clientHeight - el.clientHeight - pad));
    el.style.left = nx + 'px';
    el.style.top = ny + 'px';
  });

  document.addEventListener('mouseup', () => { isDragging = false; });
});

/* clicking a window brings to front and ensures taskbar button */
qa('.window').forEach(w => {
  w.addEventListener('mousedown', (e) => {
    bringToFront(w);
    if (w.classList.contains('minimized')) restoreWindow(w.id);
    ensureTaskbarButton(w.id);
    updateTaskbarButtonState(w.id);
  });
});

/* prevent select during drag */
document.addEventListener('selectstart', (e) => {
  if (e.target.closest('.title-bar')) e.preventDefault();
});

/* -------------------- Clock -------------------- */
function updateClock() {
  const now = new Date();
  const clock = q('#clock');
  if (!clock) return;
  clock.textContent = now.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
}
setInterval(updateClock, 1000);
updateClock();

/* -------------------- Vinyl Player -------------------- */
function togglePlay() {
  const audio = q('#audio');
  const record = q('#record');
  if (!audio || !record) return;
  if (audio.paused) {
    audio.play();
    record.style.animationPlayState = 'running';
  } else {
    audio.pause();
    record.style.animationPlayState = 'paused';
  }
}

/* -------------------- Minesweeper (12x12, 25 mines) -------------------- */
const MS_ROWS = 12;
const MS_COLS = 12;
const MS_MINES = 25;

let ms_grid = []; // each cell: { mine:boolean, revealed:boolean, flagged:boolean, adj:number }
let ms_initialized = false;
let ms_gameOver = false;

function createEmptyGrid() {
  const g = [];
  for (let r=0;r<MS_ROWS;r++) {
    const row = [];
    for (let c=0;c<MS_COLS;c++) row.push({mine:false,revealed:false,flagged:false,adj:0});
    g.push(row);
  }
  return g;
}

function plantMines(grid, firstR, firstC) {
  // avoid placing mine on first click cell or its neighbours
  const banned = new Set();
  for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
    const rr = firstR+dr, cc = firstC+dc;
    if (rr>=0 && rr<MS_ROWS && cc>=0 && cc<MS_COLS) banned.add(`${rr},${cc}`);
  }
  let placed=0;
  while (placed < MS_MINES) {
    const r = Math.floor(Math.random()*MS_ROWS);
    const c = Math.floor(Math.random()*MS_COLS);
    const key = `${r},${c}`;
    if (banned.has(key)) continue;
    if (!grid[r][c].mine) { grid[r][c].mine = true; placed++; }
  }
  // compute adjacency
  for (let r=0;r<MS_ROWS;r++) for (let c=0;c<MS_COLS;c++) {
    if (grid[r][c].mine) { grid[r][c].adj = -1; continue; }
    let count=0;
    for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
      if (dr===0 && dc===0) continue;
      const rr=r+dr, cc=c+dc;
      if (rr>=0 && rr<MS_ROWS && cc>=0 && cc<MS_COLS && grid[rr][cc].mine) count++;
    }
    grid[r][c].adj = count;
  }
}

function renderMines() {
  const board = q('#mines-board');
  board.innerHTML = '';
  board.style.gridTemplateColumns = `repeat(${MS_COLS}, 28px)`;
  ms_grid.forEach((row, r) => {
    row.forEach((cell, c) => {
      const div = document.createElement('div');
      div.className = 'mines-cell' + (cell.revealed ? ' revealed' : '') + (cell.flagged ? ' flag' : '') + (cell.mine && cell.revealed ? ' mine' : '');
      div.dataset.r = r; div.dataset.c = c;
      if (cell.revealed) {
        if (cell.mine) div.textContent = '💣';
        else div.textContent = cell.adj>0 ? cell.adj : '';
      } else {
        div.textContent = cell.flagged ? '🚩' : '';
      }
      // left click
      div.addEventListener('click', (e) => {
        if (ms_gameOver) return;
        const rr = +div.dataset.r, cc = +div.dataset.c;
        handleMsLeftClick(rr, cc);
      });
      // right click toggle flag
      div.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (ms_gameOver) return;
        const rr = +div.dataset.r, cc = +div.dataset.c;
        toggleFlag(rr, cc);
      });
      board.appendChild(div);
    });
  });
  updateMsStatus();
}

function floodReveal(r,c) {
  const stack = [[r,c]];
  while (stack.length) {
    const [rr,cc] = stack.pop();
    const cell = ms_grid[rr][cc];
    if (cell.revealed || cell.flagged) continue;
    cell.revealed = true;
    if (cell.adj === 0) {
      for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
        const nr=rr+dr, nc=cc+dc;
        if (nr>=0 && nr<MS_ROWS && nc>=0 && nc<MS_COLS && !ms_grid[nr][nc].revealed) {
          stack.push([nr,nc]);
        }
      }
    }
  }
}

function handleMsLeftClick(r,c) {
  if (!ms_initialized) {
    plantMines(ms_grid, r, c);
    ms_initialized = true;
  }
  const cell = ms_grid[r][c];
  if (cell.flagged || cell.revealed) return;
  if (cell.mine) {
    // lose
    cell.revealed = true;
    ms_gameOver = true;
    revealAllMines();
    renderMines();
    q('#ms-status').textContent = 'BOOM — you lost. Click Restart.';
    return;
  }
  if (cell.adj === 0) floodReveal(r,c);
  else cell.revealed = true;
  renderMines();
  checkMsWin();
}

function toggleFlag(r,c) {
  const cell = ms_grid[r][c];
  if (cell.revealed) return;
  cell.flagged = !cell.flagged;
  renderMines();
}

function revealAllMines() {
  for (let r=0;r<MS_ROWS;r++) for (let c=0;c<MS_COLS;c++) {
    if (ms_grid[r][c].mine) ms_grid[r][c].revealed = true;
  }
}

function checkMsWin() {
  let revealed = 0, correctFlags = 0, flags = 0;
  for (let r=0;r<MS_ROWS;r++) for (let c=0;c<MS_COLS;c++) {
    const cell = ms_grid[r][c];
    if (cell.revealed && !cell.mine) revealed++;
    if (cell.flagged) { flags++; if (cell.mine) correctFlags++; }
  }
  const totalSafe = MS_ROWS*MS_COLS - MS_MINES;
  if (revealed === totalSafe) {
    ms_gameOver = true;
    revealAllMines();
    renderMines();
    q('#ms-status').textContent = 'You win! 🎉 Click Restart to play again.';
  } else {
    updateMsStatus();
  }
}

function updateMsStatus() {
  const flags = ms_grid.flat().filter(c=>c.flagged).length;
  q('#ms-status').textContent = `${MS_ROWS}×${MS_COLS} • ${MS_MINES} mines • ${flags} flagged`;
}

/* initialize or restart mines */
function initMines() {
  ms_grid = createEmptyGrid();
  ms_initialized = false;
  ms_gameOver = false;
  renderMines();
}

/* wire restart button */
document.addEventListener('DOMContentLoaded', () => {
  q('#ms-restart').addEventListener('click', () => {
    initMines();
  });

  // initialize board left hidden until user opens
  initMines();

  // prevent system context menu on the board so right-click flags work cleanly
  q('#mines-board').addEventListener('contextmenu', (e)=> e.preventDefault());

  // expose open/minimize/close globally (used by HTML)
  window.openWindow = openWindow;
  window.closeWindow = closeWindow;
  window.minimizeWindow = minimizeWindow;

  // ensure clicking icons creates taskbar buttons correctly
  qa('.icon').forEach(ic => {
    ic.addEventListener('click', (e) => {
      const onclick = ic.getAttribute('onclick');
      // preserve existing behavior since icons call openWindow('<id>')
      // we rely on those inline onclicks so nothing needed here
    });
  });

  // ensure existing windows create taskbar buttons on first click
  qa('.window').forEach(w => {
    w.addEventListener('mousedown', () => ensureTaskbarButton(w.id));
  });
});