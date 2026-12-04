// Salad Bowl (سالاد کلمات): everyone secretly writes a few words into a shared
// bowl, then two to four teams play through the SAME bowl several times, each
// round with a tougher rule:
//
//   1. Describe  — say anything except the word itself
//   2. One word  — exactly one word as the clue
//   3. Act it out — no sound at all
//   (optional) Sounds only — noises, no words
//   (optional) Statue — one frozen pose, no moving
//
// By the last round everyone has heard every word twice, so the inside jokes
// from round 1 become the clues of round 3 — that's the whole fun of it.
//
// A turn: the clue-giver's phone shows one word at a time with ✅ Got it /
// ⏭ Pass; their own team shouts guesses, the other teams see the word on their
// phones (to police the rules — they can flag a foul). When the bowl runs dry
// mid-turn the round ends and the giver KEEPS the seconds they had left for the
// next round (the classic rule). Every word guessed = 1 point for the team.
//
//   lobby → ready → playing → turnEnd → ready → ... → roundEnd → ready → ... → final

const { shuffle, clampInt, cleanText, answerKey, makeTimers, rankGroups, pick } = require('./common');
const { createTeams, teamOfPlayer, shuffleTeams, syncTeams, movePlayer, setTeamCount } = require('./teams');
const BANK = require('./data/pantomime-words');

const ROUNDS = ['describe', 'oneword', 'act', 'sound', 'statue'];
const DEFAULT_ROUNDS = ['describe', 'oneword', 'act'];
const BANK_CATS = ['movie', 'famous', 'animal', 'object', 'food', 'job', 'sport'];
const TAP_GUARD_MS = 600;     // a double tap on ✅ shouldn't burn the next word
const MIN_CARRY_S = 5;        // less than this left over isn't worth a turn of its own
const FLAG_GAP_MS = 4000;     // per player
const WORD_MAX = 40;

module.exports = function salad(ctx) {
  const timers = makeTimers();
  let g;

  function reset() {
    timers.clearAll();
    const teams = createTeams(g ? g.settings.teamCount : 2);
    shuffleTeams(teams, ctx.connectedIds());
    g = {
      status: 'lobby',          // lobby | ready | playing | turnEnd | roundEnd | final
      settings: g ? g.settings : {
        wordsEach: 4, seconds: 60, passes: 2, teamCount: 2, rounds: DEFAULT_ROUNDS.slice(), bankWords: 0, carryOver: true,
        // Off by default: only the clue-giver has the word. On, the other teams
        // see it too (to catch fouls) — but then anyone could just read it out.
        rivalsSeeWord: false,
      },
      // pid -> [text]: what each player put in the bowl (kept for "play again").
      written: g ? g.written : {},
      teams,
      bowl: [],                 // [{id, text, by}] — every word of this game
      remaining: [],            // word ids still in the bowl this round (front = next)
      roundIdx: 0,
      scores: Object.fromEntries(teams.ids.map(t => [t, 0])),
      roundScores: [],          // per round: {team: points}
      turnNo: 0,                // counts team turns, drives whose turn it is
      turnSeq: 0,               // only goes up — pages tell turns apart by it
      giverIdx: Object.fromEntries(teams.ids.map(t => [t, -1])),
      team: null,
      giver: null,
      word: null,               // id of the word on the giver's phone
      wordAt: 0,                // when it was drawn (for the "lightning" award)
      lastTapAt: 0,
      turnSeconds: 0,           // this turn's length (a carried-over turn is shorter)
      carried: false,
      carry: null,              // {team, giver, seconds} left over when the bowl ran dry
      carryShown: null,         // the same, kept for the round-end screen
      endsAt: null,
      turnLog: [],              // [{id, result: 'correct'|'pass'|'foul', ms}]
      passesUsed: 0,
      lastFlag: {},
      flags: [],                // recent foul flags this turn [{name, at}]
      stats: { giver: {}, fastest: null, wordTime: {} }, // giver: pid -> words; wordTime: id -> ms spent
    };
  }
  reset();

  const members = (t) => g.teams.members[t].filter(ctx.isConnected);
  const round = () => g.settings.rounds[g.roundIdx] || null;
  const wordById = (id) => g.bowl.find(w => w.id === id) || null;
  const teamOf = (pid) => teamOfPlayer(g.teams, pid);

  function nextGiver(t) {
    const list = members(t);
    if (!list.length) return null;
    g.giverIdx[t] = (g.giverIdx[t] + 1) % list.length;
    return list[g.giverIdx[t]];
  }

  // ---------- the bowl ----------
  function bowlTotal() {
    return Object.entries(g.written).filter(([id]) => ctx.exists(id)).reduce((a, [, l]) => a + l.length, 0) + g.settings.bankWords;
  }

  function fillBowl() {
    const seen = new Set();
    const bowl = [];
    let n = 0;
    for (const [pid, list] of Object.entries(g.written)) {
      if (!ctx.exists(pid)) continue;
      for (const text of list) {
        const k = answerKey(text);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        bowl.push({ id: 'w' + (++n), text, by: pid });
      }
    }
    // Topped up from the app's own word list (good for a lazy or small crowd).
    if (g.settings.bankWords > 0) {
      const bank = BANK[ctx.lang()] || BANK.en;
      let added = 0;
      for (const text of shuffle(BANK_CATS.flatMap(c => bank[c] || []))) {
        if (added >= g.settings.bankWords) break;
        const k = answerKey(text);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        bowl.push({ id: 'b' + (++added), text, by: null });
      }
    }
    g.bowl = bowl;
  }

  function drawWord() {
    g.word = g.remaining.length ? g.remaining[0] : null;
    g.wordAt = ctx.now();
    g.lastTapAt = ctx.now();
  }

  // A word that wasn't got goes back into the bowl somewhere random (never
  // straight back on top, if there's anything else in there).
  function putBack(id) {
    g.remaining = g.remaining.filter(x => x !== id);
    const at = g.remaining.length ? 1 + Math.floor(Math.random() * g.remaining.length) : 0;
    g.remaining.splice(at, 0, id);
  }

  function spend(id) {
    if (!id) return;
    g.stats.wordTime[id] = (g.stats.wordTime[id] || 0) + (ctx.now() - g.wordAt);
  }

  // ---------- turns ----------
  function prepareTurn() {
    timers.clear('turn');
    g.word = null;
    g.turnLog = [];
    g.passesUsed = 0;
    g.flags = [];
    g.endsAt = null;
    g.turnSeq += 1;
    // Seconds left over from the bowl running dry: the same giver goes on.
    if (g.carry && ctx.isConnected(g.carry.giver) && members(g.carry.team).includes(g.carry.giver)) {
      g.team = g.carry.team;
      g.giver = g.carry.giver;
      g.turnSeconds = g.carry.seconds;
      g.carried = true;
      g.carry = null;
      g.status = 'ready';
      ctx.broadcast();
      return;
    }
    if (g.carry) g.turnNo += 1; // that giver left: their team's turn is over
    g.carry = null;
    g.carried = false;
    g.turnSeconds = g.settings.seconds;
    for (let tries = 0; tries < g.teams.ids.length; tries++) {
      const t = g.teams.ids[g.turnNo % g.teams.ids.length];
      if (members(t).length) {
        g.team = t;
        g.giver = nextGiver(t);
        g.status = 'ready';
        ctx.broadcast();
        return;
      }
      g.turnNo += 1;
    }
    g.status = 'lobby'; // nobody left on any team
    ctx.broadcast();
  }

  function go() {
    if (g.status !== 'ready') return;
    g.status = 'playing';
    const ms = g.turnSeconds * 1000;
    g.endsAt = ctx.now() + ms;
    drawWord();
    timers.set('turn', ms, timeUp);
    ctx.broadcast();
  }

  function timeUp() {
    if (g.status !== 'playing') return;
    timers.clear('turn');
    spend(g.word);
    g.word = null;
    g.endsAt = null;
    g.status = 'turnEnd';
    g.turnNo += 1;
    ctx.emitAll('salad:timeUp', {});
    ctx.broadcast();
  }

  function correct() {
    if (g.status !== 'playing' || !g.word) return;
    if (ctx.now() - g.lastTapAt < TAP_GUARD_MS) return;
    const id = g.word;
    const ms = ctx.now() - g.wordAt;
    spend(id);
    g.turnLog.push({ id, result: 'correct', ms });
    g.remaining = g.remaining.filter(x => x !== id);
    g.scores[g.team] += 1;
    const rs = g.roundScores[g.roundIdx] || (g.roundScores[g.roundIdx] = {});
    rs[g.team] = (rs[g.team] || 0) + 1;
    g.stats.giver[g.giver] = (g.stats.giver[g.giver] || 0) + 1;
    if (!g.stats.fastest || ms < g.stats.fastest.ms) g.stats.fastest = { ms, giver: g.giver, text: wordById(id).text };
    ctx.emitAll('salad:correct', { team: g.team, left: g.remaining.length });
    if (!g.remaining.length) { bowlEmpty(); return; }
    drawWord();
    ctx.broadcast();
  }

  function pass() {
    if (g.status !== 'playing' || !g.word) return;
    if (ctx.now() - g.lastTapAt < TAP_GUARD_MS) return;
    if (g.passesUsed >= g.settings.passes || g.remaining.length < 2) return;
    g.passesUsed += 1;
    spend(g.word);
    g.turnLog.push({ id: g.word, result: 'pass' });
    putBack(g.word);
    drawWord();
    ctx.broadcast();
  }

  // The giver broke the rule: that word goes back in, unscored, and a new one comes up.
  function foul() {
    if (g.status !== 'playing' || !g.word) return;
    spend(g.word);
    g.turnLog.push({ id: g.word, result: 'foul' });
    putBack(g.word);
    drawWord();
    g.flags = [];
    ctx.emitAll('salad:foul', {});
    ctx.broadcast();
  }

  // Oops, that ✅ was a mistake: the last word got this turn goes back in the bowl.
  function undo() {
    if (g.status !== 'playing') return;
    for (let i = g.turnLog.length - 1; i >= 0; i--) {
      const e = g.turnLog[i];
      if (e.result !== 'correct') continue;
      g.turnLog.splice(i, 1);
      g.scores[g.team] -= 1;
      g.roundScores[g.roundIdx][g.team] -= 1;
      g.stats.giver[g.giver] = Math.max(0, (g.stats.giver[g.giver] || 0) - 1);
      putBack(e.id);
      ctx.broadcast();
      return;
    }
  }

  function bowlEmpty() {
    timers.clear('turn');
    const left = Math.max(0, Math.round((g.endsAt - ctx.now()) / 1000));
    g.word = null;
    g.endsAt = null;
    g.status = 'roundEnd';
    const last = g.roundIdx >= g.settings.rounds.length - 1;
    if (!last && g.settings.carryOver && left >= MIN_CARRY_S) g.carry = { team: g.team, giver: g.giver, seconds: left };
    else g.turnNo += 1; // the next team starts the next round
    g.carryShown = g.carry ? { ...g.carry } : null;
    ctx.emitAll('salad:bowlEmpty', { round: g.roundIdx });
    ctx.broadcast();
  }

  function nextRound() {
    if (g.status !== 'roundEnd') return;
    if (g.roundIdx >= g.settings.rounds.length - 1) { finish(); return; }
    g.roundIdx += 1;
    g.remaining = shuffle(g.bowl.map(w => w.id));
    prepareTurn();
  }

  function finish() {
    timers.clearAll();
    g.status = 'final';
    g.word = null;
    g.endsAt = null;
    g.carry = null;
    const best = Math.max(...g.teams.ids.map(t => g.scores[t]));
    if (best > 0) ctx.finish('salad', rankGroups(g.teams.ids, t => g.scores[t], t => t).map(ts => ts.flatMap(t => g.teams.members[t])));
    ctx.broadcast();
  }

  function awards() {
    const giverRows = Object.entries(g.stats.giver).filter(([id, n]) => n > 0 && ctx.exists(id));
    let mvp = null;
    if (giverRows.length) {
      const top = Math.max(...giverRows.map(r => r[1]));
      mvp = { names: giverRows.filter(r => r[1] === top).map(r => ctx.name(r[0])), n: top };
    }
    const f = g.stats.fastest;
    const fastest = f && ctx.exists(f.giver) ? { name: ctx.name(f.giver), text: f.text, s: Math.max(0.1, Math.round(f.ms / 100) / 10) } : null;
    const tough = Object.entries(g.stats.wordTime).sort((a, b) => b[1] - a[1])[0];
    const tw = tough && wordById(tough[0]);
    const toughest = tw && tough[1] > 0 ? { text: tw.text, s: Math.round(tough[1] / 1000), by: tw.by && ctx.exists(tw.by) ? ctx.name(tw.by) : null } : null;
    return { mvp, fastest, toughest };
  }

  // ---------- payload ----------
  function payload(role, pid) {
    syncTeams(g.teams, ctx.connectedIds(), ctx.allIds());
    const myTeam = pid ? teamOf(pid) : null;
    const isGiver = role === 'player' && pid && pid === g.giver;
    // Only the giver (and the host) see the word — unless the host lets the
    // OTHER teams see it too. The guessing team never does.
    const seesWord = role === 'host' || isGiver || (g.settings.rivalsSeeWord && role === 'player' && myTeam && myTeam !== g.team);
    const cur = g.word ? wordById(g.word) : null;
    const showWords = g.status !== 'playing' || role === 'host';
    const written = Object.entries(g.written).filter(([id, l]) => ctx.exists(id) && l.length);
    return {
      status: g.status,
      settings: g.settings,
      roundsAll: ROUNDS,
      teams: g.teams.ids.map(t => ({ id: t, members: members(t).map(id => ({ id, name: ctx.name(id) })) })),
      scores: g.scores,
      roundScores: g.roundScores,
      roundIdx: g.roundIdx,
      round: round(),
      team: g.team,
      giver: g.giver ? { id: g.giver, name: ctx.name(g.giver) } : null,
      turnSeq: g.turnSeq,
      turnSeconds: g.turnSeconds,
      carried: g.carried,
      carry: g.status === 'roundEnd' && g.carryShown ? { team: g.carryShown.team, name: ctx.name(g.carryShown.giver), seconds: g.carryShown.seconds } : null,
      endsAt: g.endsAt,
      word: seesWord && cur ? cur.text : null,
      wordMine: !!(cur && pid && cur.by === pid), // "you wrote this one!" (giver only sees it anyway)
      bowlSize: g.bowl.length,
      left: g.status === 'lobby' ? 0 : g.remaining.length,
      passesLeft: g.settings.passes - g.passesUsed,
      gotThisTurn: g.turnLog.filter(e => e.result === 'correct').length,
      // While a turn runs, the guessing side mustn't learn the words already got.
      turnLog: g.turnLog.map(e => ({ result: e.result, text: showWords || seesWord ? (wordById(e.id) || {}).text : null })),
      flags: g.flags.map(f => f.name),
      // Lobby: who has written how many (never what).
      writers: ctx.players().filter(p => p.connected).map(p => ({ id: p.id, name: p.name, n: (g.written[p.id] || []).length })),
      bowlTotal: bowlTotal(),
      writtenCount: written.reduce((a, [, l]) => a + l.length, 0),
      myWords: role === 'player' && pid ? (g.written[pid] || []) : undefined,
      myTeam,
      awards: g.status === 'final' ? awards() : null,
    };
  }

  // ---------- events ----------
  const isGiver = (pid) => pid && pid === g.giver;
  const canStart = () => g.teams.ids.filter(t => members(t).length).length >= 2 && bowlTotal() >= 3;

  const handlers = {
    'host:salad:settings': ({}, patch) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      const s = g.settings;
      if (patch.wordsEach !== undefined) {
        s.wordsEach = clampInt(patch.wordsEach, 2, 8, s.wordsEach);
        for (const l of Object.values(g.written)) l.length = Math.min(l.length, s.wordsEach);
      }
      if (patch.seconds !== undefined) s.seconds = clampInt(patch.seconds, 20, 180, s.seconds);
      if (patch.passes !== undefined) s.passes = clampInt(patch.passes, 0, 5, s.passes);
      if (patch.bankWords !== undefined) s.bankWords = clampInt(patch.bankWords, 0, 40, s.bankWords);
      if (typeof patch.carryOver === 'boolean') s.carryOver = patch.carryOver;
      if (typeof patch.rivalsSeeWord === 'boolean') s.rivalsSeeWord = patch.rivalsSeeWord;
      if (Array.isArray(patch.rounds)) {
        const r = ROUNDS.filter(x => patch.rounds.includes(x));
        if (r.length) s.rounds = r;
      }
      if (patch.teamCount !== undefined) {
        s.teamCount = clampInt(patch.teamCount, 2, 4, s.teamCount);
        setTeamCount(g.teams, s.teamCount, ctx.connectedIds());
        g.scores = Object.fromEntries(g.teams.ids.map(t => [t, 0]));
        g.giverIdx = Object.fromEntries(g.teams.ids.map(t => [t, -1]));
      }
      ctx.broadcast();
    },
    'host:salad:shuffle': () => { if (g.status !== 'lobby') return; shuffleTeams(g.teams, ctx.connectedIds()); ctx.broadcast(); },
    'host:salad:move': ({}, { id, team }) => {
      if (g.status === 'playing' || !ctx.exists(id)) return;
      if (movePlayer(g.teams, id, team)) ctx.broadcast();
    },
    'host:salad:clearWords': () => { if (g.status !== 'lobby' && g.status !== 'final') return; g.written = {}; ctx.broadcast(); },
    'host:salad:start': ({ socket }) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      if (g.status === 'final') { const teams = g.teams; reset(); g.teams = teams; }
      if (!canStart()) {
        if (socket) socket.emit('hubError', { message: 'Needs two teams with players and at least 3 words in the bowl.' });
        ctx.broadcast();
        return;
      }
      fillBowl();
      g.roundIdx = 0;
      g.roundScores = [];
      g.remaining = shuffle(g.bowl.map(w => w.id));
      g.turnNo = Math.floor(Math.random() * g.teams.ids.length);
      prepareTurn();
    },
    'host:salad:go': () => go(),
    'host:salad:correct': () => correct(),
    'host:salad:pass': () => pass(),
    'host:salad:undo': () => undo(),
    'host:salad:foul': () => foul(),
    'host:salad:endTurn': () => timeUp(),
    'host:salad:next': () => { if (g.status === 'turnEnd') prepareTurn(); else if (g.status === 'roundEnd') nextRound(); },
    'host:salad:skipGiver': () => {
      if (g.status !== 'ready') return;
      g.carried = false;
      g.turnSeconds = g.settings.seconds;
      g.giver = nextGiver(g.team);
      ctx.broadcast();
    },
    'host:salad:end': () => { if (g.status !== 'lobby' && g.status !== 'final') finish(); },
    'host:salad:newGame': () => { const teams = g.teams; reset(); g.teams = teams; ctx.broadcast(); },

    // Writing words — in the lobby (or on the final screen, for the next game).
    'player:salad:addWord': ({ playerId }, { text }) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      const t = cleanText(text, WORD_MAX);
      if (!t) return;
      const list = g.written[playerId] || (g.written[playerId] = []);
      if (list.length >= g.settings.wordsEach) return;
      const k = answerKey(t);
      if (!k) return;
      for (const [pid, l] of Object.entries(g.written)) {
        if (l.some(w => answerKey(w) === k)) { ctx.emitTo(playerId, 'salad:dupe', { text: t, mine: pid === playerId }); return; }
      }
      list.push(t);
      ctx.broadcast();
    },
    'player:salad:removeWord': ({ playerId }, { index }) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      const list = g.written[playerId];
      if (!list || !list.length) return;
      list.splice(clampInt(index, 0, list.length - 1, 0), 1);
      ctx.broadcast();
    },
    // 💡 Stuck for ideas: one random word from the app's list, just for this phone.
    'player:salad:idea': ({ playerId }) => {
      const bank = BANK[ctx.lang()] || BANK.en;
      ctx.emitTo(playerId, 'salad:idea', { text: pick(bank[pick(BANK_CATS)]) });
    },
    'player:salad:go': ({ playerId }) => { if (isGiver(playerId)) go(); },
    'player:salad:correct': ({ playerId }) => { if (isGiver(playerId)) correct(); },
    'player:salad:pass': ({ playerId }) => { if (isGiver(playerId)) pass(); },
    'player:salad:undo': ({ playerId }) => { if (isGiver(playerId)) undo(); },
    'player:salad:next': ({ playerId }) => {
      // The giver who just played moves things along (so the host can play too).
      if (!isGiver(playerId)) return;
      if (g.status === 'turnEnd') prepareTurn(); else if (g.status === 'roundEnd') nextRound();
    },
    // A rival thinks the giver broke the rule. Shows on the TV; the host decides.
    'player:salad:flag': ({ playerId }) => {
      if (g.status !== 'playing') return;
      const mine = teamOf(playerId);
      if (!mine || mine === g.team) return;
      const t = ctx.now();
      if (g.lastFlag[playerId] && t - g.lastFlag[playerId] < FLAG_GAP_MS) return;
      g.lastFlag[playerId] = t;
      g.flags.push({ name: ctx.name(playerId), at: t });
      if (g.flags.length > 4) g.flags.shift();
      ctx.emitAll('salad:flag', { name: ctx.name(playerId) });
      ctx.broadcast();
    },
  };

  return {
    id: 'salad',
    reset,
    leave: () => timers.clearAll(),
    payload,
    handlers,
    onPlayerRemoved: (pid) => {
      delete g.written[pid];
      for (const t of g.teams.ids) g.teams.members[t] = g.teams.members[t].filter(id => id !== pid);
      if (g.carry && g.carry.giver === pid) g.carry = null;
      if (pid === g.giver) {
        if (g.status === 'playing') timeUp();
        else if (g.status === 'ready') { g.giver = nextGiver(g.team); if (!g.giver) { g.turnNo += 1; prepareTurn(); } }
      }
    },
    _debug: () => g,
  };
};

module.exports.ROUNDS = ROUNDS;
