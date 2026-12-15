// Authoritative rules for the example: pure logic, no DOM, no network. The
// host feeds it intents and a roster; it publishes plain JSON state.
export function createGame({ players, publish, target = 10, botEvery = 400 }) {
  const state = { phase: 'lobby', scores: {}, winner: null };
  let botTimer = 0;
  const publishNow = () => publish(state);

  function score(id) {
    if (state.phase !== 'playing') return;
    state.scores[id] = (state.scores[id] || 0) + 1;
    if (state.scores[id] >= target) { state.phase = 'done'; state.winner = id; clearInterval(botTimer); }
    publishNow();
  }

  function intent(msg, from) {
    // Never trust the payload for identity: `from` comes from the connection.
    if (!msg || typeof msg !== 'object') return;
    const sender = players().find((p) => p.id === from);
    if (!sender) return;
    if (msg.type === 'start' && sender.host && state.phase !== 'playing') {
      state.phase = 'playing'; state.scores = {}; state.winner = null;
      clearInterval(botTimer);
      botTimer = setInterval(() => { for (const p of players()) if (p.bot) score(p.id); }, botEvery);
      publishNow();
    } else if (msg.type === 'tap') score(from);
  }

  function rosterChanged() {
    const present = new Set(players().map((p) => p.id));
    for (const id of Object.keys(state.scores)) if (!present.has(id)) delete state.scores[id];
  }

  return { intent, publishNow, rosterChanged, stop: () => clearInterval(botTimer), state };
}
