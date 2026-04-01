// ============================================================
//  Jeopardy! Game Server
//  Express + WebSocket — runs on Raspberry Pi
// ============================================================
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Default game data (host can edit via /host) ──────────────
let gameData = {
  title: "Trivia Night",
  categories: [
    {
      name: "HISTORY",
      questions: [
        { value: 200,  q: "This empire was ruled by Julius Caesar.",               a: "Roman Empire",       used: false },
        { value: 400,  q: "The year the Berlin Wall fell.",                         a: "1989",               used: false },
        { value: 600,  q: "First country to grant women the right to vote.",        a: "New Zealand",        used: false },
        { value: 800,  q: "Napoleon was exiled to this island in 1815.",            a: "Saint Helena",       used: false },
        { value: 1000, q: "The ancient library destroyed in Alexandria was in this country.", a: "Egypt",   used: false },
      ]
    },
    {
      name: "SCIENCE",
      questions: [
        { value: 200,  q: "The closest planet to the Sun.",                         a: "Mercury",            used: false },
        { value: 400,  q: "Chemical symbol for gold.",                              a: "Au",                 used: false },
        { value: 600,  q: "The speed of light in m/s (approximately).",             a: "300,000,000 m/s",    used: false },
        { value: 800,  q: "Particle with no electric charge in an atomic nucleus.", a: "Neutron",            used: false },
        { value: 1000, q: "The process by which plants make food from sunlight.",   a: "Photosynthesis",     used: false },
      ]
    },
    {
      name: "POP CULTURE",
      questions: [
        { value: 200,  q: "This wizard lives at 4 Privet Drive.",                   a: "Harry Potter",       used: false },
        { value: 400,  q: "\"To infinity and beyond!\" is the catchphrase of this character.", a: "Buzz Lightyear", used: false },
        { value: 600,  q: "The real first name of rapper Cardi B.",                 a: "Belcalis",           used: false },
        { value: 800,  q: "This streaming show featured a squid game in 2021.",     a: "Squid Game",         used: false },
        { value: 1000, q: "The 'Barbenheimer' movies both released in this year.",  a: "2023",               used: false },
      ]
    },
    {
      name: "GEOGRAPHY",
      questions: [
        { value: 200,  q: "The capital city of Australia.",                         a: "Canberra",           used: false },
        { value: 400,  q: "This river is the longest in the world.",                a: "Nile",               used: false },
        { value: 600,  q: "The country with the most natural lakes.",               a: "Canada",             used: false },
        { value: 800,  q: "The Sahara Desert is on this continent.",                a: "Africa",             used: false },
        { value: 1000, q: "This tiny country is completely surrounded by Italy.",   a: "Vatican City",       used: false },
      ]
    },
    {
      name: "FOOD & DRINK",
      questions: [
        { value: 200,  q: "This Italian dish is made with rice, not pasta.",        a: "Risotto",            used: false },
        { value: 400,  q: "The primary ingredient in guacamole.",                   a: "Avocado",            used: false },
        { value: 600,  q: "Scoville units measure the heat of these.",              a: "Peppers / Chillies", used: false },
        { value: 800,  q: "This Japanese spirit is distilled from rice.",           a: "Sake",               used: false },
        { value: 1000, q: "The French mother sauce made from egg yolks and butter.", a: "Hollandaise",       used: false },
      ]
    },
    {
      name: "WILD CARD",
      questions: [
        { value: 200,  q: "How many sides does a hexagon have?",                    a: "6",                  used: false },
        { value: 400,  q: "This element is represented by the letter 'K'.",         a: "Potassium",          used: false },
        { value: 600,  q: "The author of 'Pride and Prejudice'.",                   a: "Jane Austen",        used: false },
        { value: 800,  q: "A group of crows is called this.",                       a: "A murder",           used: false },
        { value: 1000, q: "The only number that is both prime and even.",            a: "2",                  used: false },
      ]
    },
  ]
};

// ── Game State ───────────────────────────────────────────────
let gameState = {
  phase: 'lobby',       // lobby | board | question | judging | final
  players: {},          // id → { name, score, color, buzzing }
  activeQuestion: null, // { catIdx, qIdx, value, q, a }
  buzzOrder: [],        // [playerId, ...]
  currentJudging: null, // playerId being judged
  hostConnected: false,
  boardConnected: false,
};

const COLORS = ['#e74c3c','#3498db','#2ecc71','#f39c12','#9b59b6','#1abc9c','#e67e22','#e91e63'];
let colorIdx = 0;

// ── WebSocket broadcast helpers ──────────────────────────────
function broadcast(msg, filter) {
  const data = JSON.stringify(msg);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      if (!filter || filter(client)) client.send(data);
    }
  });
}
function broadcastState() {
  broadcast({ type: 'state', state: publicState() });
}
function publicState() {
  return {
    phase: gameState.phase,
    players: gameState.players,
    activeQuestion: gameState.activeQuestion
      ? { catIdx: gameState.activeQuestion.catIdx, qIdx: gameState.activeQuestion.qIdx,
          value: gameState.activeQuestion.value, q: gameState.activeQuestion.q,
          revealed: gameState.activeQuestion.revealed || false,
          answerRevealed: gameState.activeQuestion.answerRevealed || false,
          a: gameState.activeQuestion.answerRevealed ? gameState.activeQuestion.a : undefined }
      : null,
    buzzOrder: gameState.buzzOrder,
    currentJudging: gameState.currentJudging,
    categories: gameData.categories.map(c => ({
      name: c.name,
      questions: c.questions.map(q => ({ value: q.value, used: q.used }))
    })),
    title: gameData.title,
  };
}

// ── WebSocket connection handler ─────────────────────────────
wss.on('connection', (ws, req) => {
  ws.role = 'pending';
  ws.playerId = null;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      case 'join-host':
        ws.role = 'host';
        gameState.hostConnected = true;
        ws.send(JSON.stringify({ type: 'role', role: 'host' }));
        ws.send(JSON.stringify({ type: 'gamedata', gameData }));
        broadcastState();
        break;

      case 'join-board':
        ws.role = 'board';
        ws.send(JSON.stringify({ type: 'role', role: 'board' }));
        broadcastState();
        break;

      case 'join-player': {
        const name = (msg.name || 'Player').trim().slice(0, 20);
        const id = `p_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;
        ws.role = 'player';
        ws.playerId = id;
        gameState.players[id] = {
          name, score: 0,
          color: COLORS[colorIdx++ % COLORS.length],
          buzzing: false,
          connected: true,
        };
        ws.send(JSON.stringify({ type: 'role', role: 'player', playerId: id, color: gameState.players[id].color }));
        broadcastState();
        break;
      }

      case 'buzz': {
        if (ws.role !== 'player' || gameState.phase !== 'question') break;
        if (gameState.buzzOrder.includes(ws.playerId)) break;
        gameState.buzzOrder.push(ws.playerId);
        gameState.players[ws.playerId].buzzing = true;
        if (!gameState.currentJudging) {
          gameState.currentJudging = ws.playerId;
          gameState.phase = 'judging';
        }
        broadcastState();
        break;
      }

      // HOST COMMANDS
      case 'host-start':
        gameState.phase = 'board';
        broadcastState();
        break;

      case 'host-pick': {
        const { catIdx, qIdx } = msg;
        const q = gameData.categories[catIdx].questions[qIdx];
        if (q.used) break;
        gameState.activeQuestion = { catIdx, qIdx, value: q.value, q: q.q, a: q.a, revealed: false, answerRevealed: false };
        gameState.phase = 'question';
        gameState.buzzOrder = [];
        gameState.currentJudging = null;
        Object.values(gameState.players).forEach(p => p.buzzing = false);
        broadcastState();
        break;
      }

      case 'host-reveal-q':
        if (gameState.activeQuestion) gameState.activeQuestion.revealed = true;
        broadcastState();
        break;

      case 'host-reveal-a':
        if (gameState.activeQuestion) gameState.activeQuestion.answerRevealed = true;
        broadcastState();
        break;

      case 'host-correct': {
        if (!gameState.currentJudging) break;
        const pid = gameState.currentJudging;
        gameState.players[pid].score += gameState.activeQuestion.value;
        gameData.categories[gameState.activeQuestion.catIdx].questions[gameState.activeQuestion.qIdx].used = true;
        gameState.activeQuestion.answerRevealed = true;
        gameState.phase = 'board';
        gameState.activeQuestion = null;
        gameState.buzzOrder = [];
        gameState.currentJudging = null;
        broadcastState();
        break;
      }

      case 'host-wrong': {
        if (!gameState.currentJudging) break;
        const wrongPid = gameState.currentJudging;
        gameState.players[wrongPid].score -= gameState.activeQuestion.value;
        gameState.players[wrongPid].buzzing = false;
        // Remove from queue, pick next
        gameState.buzzOrder = gameState.buzzOrder.filter(id => id !== wrongPid);
        if (gameState.buzzOrder.length > 0) {
          gameState.currentJudging = gameState.buzzOrder[0];
        } else {
          gameState.currentJudging = null;
          gameState.phase = 'question'; // still open for buzzes
        }
        broadcastState();
        break;
      }

      case 'host-skip':
        if (gameState.activeQuestion) {
          gameData.categories[gameState.activeQuestion.catIdx].questions[gameState.activeQuestion.qIdx].used = true;
        }
        gameState.phase = 'board';
        gameState.activeQuestion = null;
        gameState.buzzOrder = [];
        gameState.currentJudging = null;
        broadcastState();
        break;

      case 'host-reset':
        gameState.phase = 'lobby';
        gameState.players = {};
        gameState.activeQuestion = null;
        gameState.buzzOrder = [];
        gameState.currentJudging = null;
        colorIdx = 0;
        gameData.categories.forEach(c => c.questions.forEach(q => q.used = false));
        broadcastState();
        break;

      case 'host-update-gamedata':
        gameData = msg.gameData;
        broadcastState();
        break;

      case 'host-adjust-score': {
        const { playerId, delta } = msg;
        if (gameState.players[playerId]) gameState.players[playerId].score += delta;
        broadcastState();
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws.playerId && gameState.players[ws.playerId]) {
      gameState.players[ws.playerId].connected = false;
    }
    broadcastState();
  });
});

// ── HTTP routes ──────────────────────────────────────────────
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'player.html')));
app.get('/board', (req, res) => res.sendFile(path.join(__dirname, 'public', 'board.html')));
app.get('/host', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Jeopardy! server running on port ${PORT}`);
});
