import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHex, colorDistance, clashWith, freeColor, PALETTE, MIN_DISTANCE } from '../src/colors.mjs';
import * as room from '../src/room.mjs';

const { HOST_ID } = room;

test('colours are read in any common hex form and junk is refused', () => {
  assert.equal(normalizeHex('#ABCDEF'), '#abcdef');
  assert.equal(normalizeHex('abc'), '#aabbcc');
  assert.equal(normalizeHex('#12345'), null);
  assert.equal(normalizeHex('red'), null);
  assert.equal(normalizeHex('url(javascript:1)'), null);
});

test('the starting palette is all clearly different colours', () => {
  for (let i = 0; i < PALETTE.length; i++) for (let j = i + 1; j < PALETTE.length; j++) {
    assert.ok(colorDistance(PALETTE[i], PALETTE[j]) >= MIN_DISTANCE, `${PALETTE[i]} vs ${PALETTE[j]}`);
  }
  assert.equal(colorDistance('#123456', '#123456'), 0);
});

test('near twins clash, and a fresh seat gets a colour nobody is close to', () => {
  const seats = [{ color: '#e0453a' }, { color: '#3d7fe6' }];
  assert.equal(clashWith(seats, '#e24a3c', -1), 0);
  assert.equal(clashWith(seats, '#e24a3c', 0), -1, 'a seat never clashes with itself');
  assert.equal(clashWith(seats, '#20c060', -1), -1);
  assert.equal(freeColor([{ color: '#e0453a' }, { color: '#f0c330' }]), '#3d7fe6');
});

function lobby() {
  const g = room.createGame('Ana');
  room.addPlayer(g, 'b', 'Bea');
  room.applyAction(g, HOST_ID, { action: 'addBot' });
  return g;
}

test('players pick any colour for themselves online', () => {
  const g = lobby();
  room.applyAction(g, 'b', { action: 'color', color: '#20C060' });
  assert.equal(g.seats[1].color, '#20c060');
  room.applyAction(g, HOST_ID, { action: 'color', color: '#ff00aa' });
  assert.equal(g.seats[0].color, '#ff00aa');
});

test('the host colours bots, but nobody colours another person', () => {
  const g = lobby();
  room.applyAction(g, HOST_ID, { action: 'color', seat: 2, color: '#00bcd4' });
  assert.equal(g.seats[2].color, '#00bcd4');
  room.applyAction(g, 'b', { action: 'color', seat: 2, color: '#795548' });
  assert.equal(g.seats[2].color, '#00bcd4', 'a guest cannot colour a bot');
  const before = g.seats[1].color;
  room.applyAction(g, HOST_ID, { action: 'color', seat: 1, color: '#795548' });
  assert.equal(g.seats[1].color, before, 'the host cannot colour a guest');
});

test('a colour too close to another seat, or not a colour, is turned down with a note', () => {
  const g = lobby();
  const near = '#e3483d'; // next to the host's red
  room.applyAction(g, 'b', { action: 'color', color: near });
  assert.notEqual(g.seats[1].color, near);
  assert.match(room.snapshotFor(g, 'b').notice.text, /Too close to Ana/);
  room.applyAction(g, 'b', { action: 'color', color: 'nope' });
  assert.equal(room.snapshotFor(g, 'b').notice.text, 'That is not a colour.');
});

test('colours are fixed once the game starts and carry into it', () => {
  const g = lobby();
  room.applyAction(g, 'b', { action: 'color', color: '#20c060' });
  room.applyAction(g, HOST_ID, { action: 'start', seed: 3 });
  room.applyAction(g, 'b', { action: 'color', color: '#ff00aa' });
  const bea = g.seats.find(s => s.pid === 'b');
  assert.equal(bea.color, '#20c060');
  assert.equal(g.game.players.find(p => p.name === 'Bea').color, '#20c060');
});

test('the old palette step still works for clients that send no colour', () => {
  const g = lobby();
  const before = g.seats[1].color;
  room.applyAction(g, 'b', { action: 'color' });
  assert.notEqual(g.seats[1].color, before);
  assert.equal(clashWith(g.seats, g.seats[1].color, 1), -1);
});
