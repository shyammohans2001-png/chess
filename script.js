const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');
const playerInfoEl = document.getElementById('playerInfo');
const trayTop = document.getElementById('tray-top');
const trayBottom = document.getElementById('tray-bottom');
const resetBtn = document.getElementById('resetBtn');
const hostBtn = document.getElementById('hostBtn');
const joinBtn = document.getElementById('joinBtn');
const roomCodeInput = document.getElementById('roomCodeInput');
const qrBox = document.getElementById('qr-box');
const qrUrlEl = document.getElementById('qr-url');
const copyBtn = document.getElementById('copyBtn');

let board, turn, selected, legalMoves, castling, enPassant, gameOver, capturedIds;
let myColor = null;
let peer = null;
let conn = null;
let inviteLink = '';

const PEER_PREFIX = 'shyam-chess-room-';
const PEER_CONFIG = {
  debug: 1,
  config: {
    iceServers: [
      { urls: 'stun:://google.com' },
      { urls: 'stun:://google.com' },
      { urls: 'stun:stun.relay.metered.ca:80' },
      {
        urls: 'turn:global.relay.metered.ca:80',
        username: 'e8dd65b92f62d3e365b807c9',
        credential: '3k8+2G/4P1i5W1jY'
      },
      {
        urls: 'turn:global.relay.metered.ca:443',
        username: 'e8dd65b92f62d3e365b807c9',
        credential: '3k8+2G/4P1i5W1jY'
      },
      {
        urls: 'turn:global.relay.metered.ca:443?transport=tcp',
        username: 'e8dd65b92f62d3e365b807c9',
        credential: '3k8+2G/4P1i5W1jY'
      }
    ]
  }
};

const sprite = new Image();
sprite.src = 'Minimalist Chess Piece Icon Sheet.webp';
sprite.onload = () => {
  const ratio = (sprite.naturalWidth / 6) / (sprite.naturalHeight / 2);
  let w = 74, h = 74;
  if (ratio < 1) w = Math.round(74 * ratio);
  else h = Math.round(74 / ratio);
  const style = document.createElement('style');
  style.textContent = ".piece { width: " + w + "px; height: " + h + "px; }";
  document.head.appendChild(style);
};

function renderQRCode(urlText) {
  inviteLink = urlText;
  qrUrlEl.textContent = urlText;
  qrBox.innerHTML = '';
  if (typeof QRCode !== 'undefined') {
    new QRCode(qrBox, { text: urlText, width: 180, height: 180 });
  }
}

function makePiece(color, type, num) {
  return { id: color + "_" + type + "_" + num, color: color, type: type };
}

function parsePieceId(id) {
  const parts = id.split('_');
  return { id: id, color: parts.at(0), type: parts.at(1), num: parts.at(2) };
}

function initGame() {
  board = [
    [makePiece('b','R',1), makePiece('b','N',1), makePiece('b','B',1), makePiece('b','Q',1), makePiece('b','K',1), makePiece('b','B',2), makePiece('b','N',2), makePiece('b','R',2)],
    [makePiece('b','P',1), makePiece('b','P',2), makePiece('b','P',3), makePiece('b','P',4), makePiece('b','P',5), makePiece('b','P',6), makePiece('b','P',7), makePiece('b','P',8)],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [makePiece('w','P',1), makePiece('w','P',2), makePiece('w','P',3), makePiece('w','P',4), makePiece('w','P',5), makePiece('w','P',6), makePiece('w','P',7), makePiece('w','P',8)],
    [makePiece('w','R',1), makePiece('w','N',1), makePiece('w','B',1), makePiece('w','Q',1), makePiece('w','K',1), makePiece('w','B',2), makePiece('w','N',2), makePiece('w','R',2)]
  ];
  turn = 'w';
  selected = null;
  legalMoves = [];
  castling = { wK: true, wQ: true, bK: true, bQ: true };
  enPassant = null;
  gameOver = false;
  capturedIds = [];
  renderAll();
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function cloneBoard(b) {
  return b.map(row => row.map(cell => cell ? { ...cell } : null));
}

function getPseudoMoves(b, r, c, castleRights, epTarget) {
  const p = b[r][c];
  if (!p) return [];
  const enemy = p.color === 'w' ? 'b' : 'w';
  const moves = [];

  const slide = (dirs) => {
    for (const d of dirs) {
      let nr = r + d.dr, nc = c + d.dc;
      while (inBounds(nr, nc)) {
        if (!b[nr][nc]) {
          moves.push({ r: nr, c: nc });
        } else {
          if (b[nr][nc].color === enemy) moves.push({ r: nr, c: nc, capture: true });
          break;
        }
        nr += d.dr;
        nc += d.dc;
      }
    }
  };

  if (p.type === 'P') {
    const dir = p.color === 'w' ? -1 : 1;
    const start = p.color === 'w' ? 6 : 1;
    if (inBounds(r + dir, c) && !b[r + dir][c]) {
      moves.push({ r: r + dir, c: c });
      if (r === start && !b[r + 2 * dir][c]) {
        moves.push({ r: r + 2 * dir, c: c, doublePush: true });
      }
    }
    for (const dc of [-1, 1]) {
      const nr = r + dir, nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      if (b[nr][nc] && b[nr][nc].color === enemy) {
        moves.push({ r: nr, c: nc, capture: true });
      } else if (epTarget && epTarget.r === nr && epTarget.c === nc) {
        moves.push({ r: nr, c: nc, capture: true, enPassant: true });
      }
    }
  } else if (p.type === 'N') {
    const jumps = [
      { dr: -2, dc: -1 }, { dr: -2, dc: 1 }, { dr: -1, dc: -2 }, { dr: -1, dc: 2 },
      { dr: 1, dc: -2 },  { dr: 1, dc: 2 },  { dr: 2, dc: -1 },  { dr: 2, dc: 1 }
    ];
    for (const j of jumps) {
      const nr = r + j.dr, nc = c + j.dc;
      if (inBounds(nr, nc) && (!b[nr][nc] || b[nr][nc].color === enemy)) {
        moves.push({ r: nr, c: nc, capture: !!b[nr][nc] });
      }
    }
  } else if (p.type === 'B') {
    slide([{ dr: -1, dc: -1 }, { dr: -1, dc: 1 }, { dr: 1, dc: -1 }, { dr: 1, dc: 1 }]);
  } else if (p.type === 'R') {
    slide([{ dr: -1, dc: 0 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: 0, dc: 1 }]);
  } else if (p.type === 'Q') {
    slide([
{ dr: -1, dc: -1 }, { dr: -1, dc: 1 }, { dr: 1, dc: -1 }, { dr: 1, dc: 1 },
{ dr: -1, dc: 0 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: 0, dc: 1 }
]);
} else if (p.type === 'K') {
for (let dr = -1; dr <= 1; dr++) {
for (let dc = -1; dc <= 1; dc++) {
if (dr === 0 && dc === 0) continue;
const nr = r + dr, nc = c + dc;
if (inBounds(nr, nc) && (!b[nr][nc] || b[nr][nc].color === enemy)) {
moves.push({ r: nr, c: nc, capture: !!b[nr][nc] });
}
}
}
if (castleRights) {
const hr = p.color === 'w' ? 7 : 0;
if (r === hr && c === 4 && !isKingInCheck(b, p.color)) {
if (castleRights[p.color + 'K'] && !b[hr].at(5) && !b[hr].at(6) && b[hr].at(7) && b[hr].at(7).type === 'R') {
if (!isSquareAttacked(b, hr, 5, enemy) && !isSquareAttacked(b, hr, 6, enemy)) {
moves.push({ r: hr, c: 6, castle: 'K' });
}
}
if (castleRights[p.color + 'Q'] && !b[hr].at(3) && !b[hr].at(2) && !b[hr].at(1) && b[hr].at(0) && b[hr].at(0).type === 'R') {
if (!isSquareAttacked(b, hr, 3, enemy) && !isSquareAttacked(b, hr, 2, enemy)) {
moves.push({ r: hr, c: 2, castle: 'Q' });
}
}
}
}
}
return moves;
}
function isSquareAttacked(b, tr, tc, byColor) {
for (let r = 0; r < 8; r++) {
for (let c = 0; c < 8; c++) {
if (b[r][c] && b[r][c].color === byColor) {
if (getPseudoMoves(b, r, c, null, null).some(m => m.r === tr && m.c === tc)) return true;
}
}
}
return false;
}
function isKingInCheck(b, color) {
const enemy = color === 'w' ? 'b' : 'w';
for (let r = 0; r < 8; r++) {
for (let c = 0; c < 8; c++) {
if (b[r][c] && b[r][c].color === color && b[r][c].type === 'K') {
return isSquareAttacked(b, r, c, enemy);
}
}
}
return false;
}
function simulateMove(b, fr, fc, move) {
const nb = cloneBoard(b);
const attacker = nb[fr][fc];
nb[move.r][move.c] = attacker;
nb[fr][fc] = null;
if (move.enPassant) nb[fr][move.c] = null;
if (move.castle === 'K') {
nb[fr].splice(5, 1, nb[fr].at(7));
nb[fr].splice(7, 1, null);
} else if (move.castle === 'Q') {
nb[fr].splice(3, 1, nb[fr].at(0));
nb[fr].splice(0, 1, null);
}
if (attacker.type === 'P' && (move.r === 0 || move.r === 7)) {
attacker.type = 'Q';
}
return nb;
}
function getLegalMoves(r, c) {
const p = board[r][c];
if (!p) return [];
return getPseudoMoves(board, r, c, castling, enPassant).filter(m => {
return !isKingInCheck(simulateMove(board, r, c, m), p.color);
});
}
function hasAnyMoves(color) {
for (let r = 0; r < 8; r++) {
for (let c = 0; c < 8; c++) {
if (board[r][c] && board[r][c].color === color && getLegalMoves(r, c).length > 0) return true;
}
}
return false;
}
function renderTrays() {
trayTop.innerHTML = '';
trayBottom.innerHTML = '';
const flipped = myColor === 'b';
for (const rawId of capturedIds) {
const info = parsePieceId(rawId);
const slot = document.createElement('div');
slot.style.width = '64px';
slot.style.height = '76px';
slot.style.display = 'flex';
slot.style.justifyContent = 'center';
slot.style.alignItems = 'center';
slot.title = info.id;
const el = document.createElement('div');
el.id = 'captured-' + info.id;
el.classList.add('piece', info.color + info.type);
slot.appendChild(el);
const topColor = flipped ? 'b' : 'w';
if (info.color === topColor) trayTop.appendChild(slot);
else trayBottom.appendChild(slot);
}
}
function renderAll() {
boardEl.innerHTML = '';
const inCheck = isKingInCheck(board, turn);
const flipped = myColor === 'b';
for (let i = 0; i < 8; i++) {
for (let j = 0; j < 8; j++) {
const r = flipped ? 7 - i : i;
const c = flipped ? 7 - j : j;
const sq = document.createElement('div');
sq.classList.add('square', (r + c) % 2 === 0 ? 'light' : 'dark');
if (selected && selected.r === r && selected.c === c) sq.classList.add('selected');
const match = legalMoves.find(m => m.r === r && m.c === c);
if (match) sq.classList.add(match.capture ? 'legal-capture' : 'legal-move');
const p = board[r][c];
if (p) {
if (p.type === 'K' && p.color === turn && inCheck) sq.classList.add('in-check');
const el = document.createElement('div');
el.id = p.id;
el.classList.add('piece', p.color + p.type);
sq.appendChild(el);
}
sq.addEventListener('click', () => handleSquareClick(r, c));
boardEl.appendChild(sq);
}
}
renderTrays();
const name = turn === 'w' ? 'White' : 'Black';
if (!hasAnyMoves(turn)) {
gameOver = true;
statusEl.textContent = inCheck ? ("Checkmate! " + (turn === 'w' ? 'Black' : 'White') + " wins.") : "Stalemate - Draw!";
} else {
statusEl.textContent = inCheck ? (name + "'s turn - Check!") : (name + "'s turn");
}
}
function handleSquareClick(r, c) {
if (gameOver) return;
if (myColor && turn !== myColor) return;
if (selected) {
const move = legalMoves.find(m => m.r === r && m.c === c);
if (move) {
const attacker = board[selected.r][selected.c];
const defender = move.enPassant ? board[selected.r][move.c] : board[r][c];
if (defender && defender.color !== attacker.color) {
capturedIds.push(defender.id);
}
board = simulateMove(board, selected.r, selected.c, move);
if (attacker.id === 'w_K_1') { castling.wK = false; castling.wQ = false; }
if (attacker.id === 'b_K_1') { castling.bK = false; castling.bQ = false; }
if (attacker.id === 'w_R_1') castling.wQ = false;
if (attacker.id === 'w_R_2') castling.wK = false;
if (attacker.id === 'b_R_1') castling.bQ = false;
if (attacker.id === 'b_R_2') castling.bK = false;
enPassant = (attacker.type === 'P' && move.doublePush) ? { r: (selected.r + r) / 2, c: c } : null;
turn = turn === 'w' ? 'b' : 'w';
selected = null;
legalMoves = [];
renderAll();
if (conn && conn.open) {
conn.send({
type: 'sync',
state: { board: board, turn: turn, castling: castling, enPassant: enPassant, capturedIds: capturedIds }
});
}
return;
}
}
if (board[r][c] && board[r][c].color === turn) {
selected = { r: r, c: c };
legalMoves = getLegalMoves(r, c);
} else {
selected = null;
legalMoves = [];
}
renderAll();
}
// --- Custom Match Number Host / Join with Strict 2-Player Limit ---
function cleanCode(raw) {
return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
}
function resetPeer() {
if (conn) { try { conn.close(); } catch (e) {} conn = null; }
if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
}
function bindConnectionEvents(connection, roleColor, roomNumber) {
connection.on('open', () => {
conn = connection;
myColor = roleColor;
playerInfoEl.style.color = '#8ce99a';
playerInfoEl.textContent = "Match #" + roomNumber + " | 2/2 Connected! You are " + (myColor === 'w' ? 'White' : 'Black');
renderAll();
if (myColor === 'w') {
conn.send({
type: 'sync',
state: { board: board, turn: turn, castling: castling, enPassant: enPassant, capturedIds: capturedIds }
});
}
});
connection.on('data', (data) => {
if (data.type === 'full') {
playerInfoEl.style.color = '#ff6b6b';
playerInfoEl.textContent = 'Match #' + roomNumber + ' is full! Only 2 players allowed.';
try { connection.close(); } catch (e) {}
return;
}
if (data.type === 'sync') {
board = data.state.board;
turn = data.state.turn;
castling = data.state.castling;
enPassant = data.state.enPassant;
capturedIds = data.state.capturedIds || [];
selected = null;
legalMoves = [];
renderAll();
} else if (data.type === 'reset') {
initGame();
}
});
connection.on('close', () => {
if (conn === connection) {
conn = null;
playerInfoEl.style.color = '#ffd43b';
playerInfoEl.textContent = 'Opponent disconnected from Match #' + roomNumber;
}
});
}
function hostMatch(rawCode) {
const code = cleanCode(rawCode) || String(Math.floor(1000 + Math.random() * 9000));
roomCodeInput.value = code;
resetPeer();
initGame();
myColor = 'w';
const hostPeerId = PEER_PREFIX + code;
playerInfoEl.style.color = '#cccccc';
playerInfoEl.textContent = 'Creating Match #' + code + '...';
peer = new Peer(hostPeerId, PEER_CONFIG);
peer.on('open', () => {
const joinUrl = baseUrl + '?join=' + encodeURIComponent(code);
renderQRCode(joinUrl);
playerInfoEl.style.color = '#8ce99a';
playerInfoEl.textContent = 'Hosting Match #' + code + ' as White Ã¢â‚¬â€ Waiting for 2nd player...';
});
peer.on('connection', (incomingConn) => {
// Enforce strict 2-player limit: reject any 3rd player
if (conn && conn.open) {
incomingConn.on('open', () => {
incomingConn.send({ type: 'full' });
setTimeout(() => { try { incomingConn.close(); } catch (e) {} }, 300);
});
return;
}
bindConnectionEvents(incomingConn, 'w', code);
});
peer.on('error', (err) => {
playerInfoEl.style.color = '#ff6b6b';
if (err.type === 'unavailable-id') {
playerInfoEl.textContent = 'Match #' + code + ' is already hosted! Click "Join Match" or pick another number.';
} else {
playerInfoEl.textContent = 'Host error: ' + err.type;
}
});
}
function joinMatch(rawCode) {
const code = cleanCode(rawCode);
if (!code) {
playerInfoEl.style.color = '#ff6b6b';
playerInfoEl.textContent = 'Please enter a match number first.';
return;
}
roomCodeInput.value = code;
resetPeer();
myColor = 'b';
const joinUrl = baseUrl + '?join=' + encodeURIComponent(code);
renderQRCode(joinUrl);
playerInfoEl.style.color = '#cccccc';
playerInfoEl.textContent = 'Joining Match #' + code + ' as Black...';
peer = new Peer(PEER_CONFIG);
peer.on('open', () => {
const outgoingConn = peer.connect(PEER_PREFIX + code, { reliable: true });
bindConnectionEvents(outgoingConn, 'b', code);
});
peer.on('error', (err) => {
playerInfoEl.style.color = '#ff6b6b';
if (err.type === 'peer-unavailable') {
playerInfoEl.textContent = 'Match #' + code + ' not found! Ask the host to click "Host Match" first.';
} else {
playerInfoEl.textContent = 'Join error: ' + err.type;
}
});
}
// Initialize board and default QR
initGame();
const baseUrl = window.location.origin + window.location.pathname;
const urlParams = new URLSearchParams(window.location.search);
const autoJoinCode = cleanCode(urlParams.get('join'));
if (autoJoinCode) {
roomCodeInput.value = autoJoinCode;
joinMatch(autoJoinCode);
} else {
const randomCode = String(Math.floor(1000 + Math.random() * 9000));
roomCodeInput.value = randomCode;
renderQRCode(baseUrl + '?join=' + randomCode);
}
hostBtn.addEventListener('click', () => hostMatch(roomCodeInput.value));
joinBtn.addEventListener('click', () => joinMatch(roomCodeInput.value));
copyBtn.addEventListener('click', () => {
if (inviteLink) {
navigator.clipboard.writeText(inviteLink);
copyBtn.textContent = 'Copied!';
setTimeout(() => { copyBtn.textContent = 'Copy Invite Link'; }, 2000);
}
});
resetBtn.addEventListener('click', () => {
initGame();
if (conn && conn.open) conn.send({ type: 'reset' });
});