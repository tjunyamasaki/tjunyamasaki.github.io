// Vote counting and points. Pure.

export const POINTS = Object.freeze({ vote: 100, museVote: 200, rosette: 50 });

/**
 * @param {object} o
 * @param {{k: number, author: string, blank?: boolean}[]} o.pieces
 * @param {Record<string, number>} o.votes  voter id -> piece key
 * @param {string} o.museId  the Muse's vote counts double
 * @returns {{ pieces: {k, author, voters: string[], points: number, museLiked: boolean}[],
 *             winner: number|null, acclaimed: boolean, deltas: Record<string, number> }}
 * `acclaimed` is false when nobody voted: a winner is still named for the
 * gallery wall (first finished piece) but earns no rosette bonus.
 */
export function tally({ pieces, votes, museId }) {
  const rows = pieces.map((p) => ({ k: p.k, author: p.author, blank: Boolean(p.blank), voters: [], points: 0, museLiked: false }));
  const byKey = new Map(rows.map((r) => [r.k, r]));
  for (const [voter, k] of Object.entries(votes || {})) {
    const row = byKey.get(k);
    if (!row || row.author === voter) continue; // unknown piece or a vote for oneself
    row.voters.push(voter);
    if (voter === museId) { row.points += POINTS.museVote; row.museLiked = true; } else row.points += POINTS.vote;
  }
  const ranked = rows.slice().sort((a, b) => b.points - a.points
    || Number(b.museLiked) - Number(a.museLiked)
    || b.voters.length - a.voters.length
    || Number(a.blank) - Number(b.blank)
    || a.k - b.k);
  const top = ranked[0] || null;
  const acclaimed = Boolean(top && top.points > 0);
  const deltas = {};
  for (const row of rows) deltas[row.author] = (deltas[row.author] || 0) + row.points;
  if (acclaimed) { top.points += POINTS.rosette; deltas[top.author] += POINTS.rosette; }
  return {
    pieces: rows.map(({ blank, ...rest }) => rest),
    winner: top ? top.k : null,
    acclaimed,
    deltas,
  };
}

/** Final standings: [{ id, score, rosettes, rank }], ties share a rank. */
export function standings(scores, rosettes = {}) {
  const rows = Object.keys(scores).map((id) => ({ id, score: scores[id] || 0, rosettes: rosettes[id] || 0 }));
  rows.sort((a, b) => b.score - a.score || b.rosettes - a.rosettes || (a.id < b.id ? -1 : 1));
  let rank = 0;
  rows.forEach((row, i) => {
    if (i === 0 || row.score !== rows[i - 1].score || row.rosettes !== rows[i - 1].rosettes) rank = i + 1;
    row.rank = rank;
  });
  return rows;
}
