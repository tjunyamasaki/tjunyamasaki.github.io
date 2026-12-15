# Party transport (`party/shared/`)

One small layer that every game under `/party/` shares. It reuses the site's
existing signaling (`js/signaling.js`: Firebase rooms, SDP offer/answer, ICE)
and keeps game traffic on WebRTC data channels in a host-authoritative star,
the same model as the rest of the site. Firebase never sees game state.

| File | What it is |
| --- | --- |
| `net.mjs` | `createRoom()`: rooms, roster, intents/state, rejoin, bots, solo, shared clock |
| `kit.mjs` | `keepAwake()`, `shareInvite()`, `buzz()`, `savedName` |
| `local-signaling.mjs` | Dev stand-in for Firebase, chosen with `?signal=local` |
| `example/` | Smallest complete game wired to the transport (unstyled reference) |
| `tests/` | `node --test party/shared/tests/*.test.mjs` |

## The model

The host's browser owns the rules. Players send **intents**; the host answers
with **state**. The host receives its own intents and its own broadcasts through
the same events as everyone else, so a game is written once:

```js
import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
const room = createRoom({ game: 'my-game', maxPlayers: 8 });

room.solo(profile);                    // offline, no network at all
await room.host(profile);              // -> 'ABCDE' (throws Error with a message for the player)
await room.join(code, profile);        // resolves once seated (throws with a readable reason)

room.send({ type: 'tap' });            // any player -> host
room.on('intent', (msg, fromId) => {}) // host/solo only. fromId comes from the connection, never the payload
room.broadcast(state);                 // host -> everyone, host included
room.sendTo(id, secret);               // host -> one player (hands, private prompts)
room.on('state', (msg) => {});         // every player renders from this
```

`profile` is `{ name, avatar }`. `name` is cleaned to 16 characters; `avatar` is
any small JSON value (4 KB at most) such as `{ hue: 210, face: 3 }`.

## Reference

| Call | Who | Notes |
| --- | --- | --- |
| `room.players` | all | `[{ id, name, avatar, host, bot, connected }]`, host first, then join order |
| `room.selfId`, `room.isHost`, `room.mode`, `room.code` | all | `mode`: `idle`, `solo`, `host`, `guest` |
| `room.send(msg, { fast })` | all | Returns `false` when it could not be sent |
| `room.broadcast(msg, { fast, except })` | host | `except` skips one player id |
| `room.sendTo(id, msg, { fast })` | host | |
| `room.addBot(profile)` / `room.remove(id)` | host | Bots are roster entries with `bot: true`; the host game plays for them. `remove` also kicks a human |
| `room.lock(true)` | host | New players are refused while locked; known players can still rejoin |
| `room.setProfile(profile)` | all | Roster updates for everyone |
| `room.now()` | all | Host wall clock in ms (estimated on guests). Schedule shared moments as timestamps on this clock. It is epoch-sized: animate from the time since an event, never feed it straight into angles or offsets |
| `room.ping` | guest | Last round trip in ms |
| `room.inviteUrl()` | all | Current page with `?room=CODE`; `roomCodeFromUrl()` reads it back |
| `room.leave()` | all | Host leaving ends the room for everyone |

Events (`room.on(name, fn)` returns an unsubscribe function):

| Event | Arguments | When |
| --- | --- | --- |
| `intent` | `(msg, fromId)` | Host/solo: a player (or the host) called `send` |
| `state` | `(msg)` | A `broadcast`/`sendTo` reached this player |
| `roster` | `(players)` | Anyone joined, dropped, returned, left or changed profile |
| `join` | `(player)` | Host: new human seated. Send them the full state |
| `drop` | `(player)` | Host: connection lost; seat kept with `connected: false` |
| `rejoin` | `(player)` | Host: a dropped player is back in the same seat. Send them the full state |
| `leave` | `(player)` | Host: player left on purpose or was removed |
| `status` | `(state, text)` | `solo`, `hosting`, `connecting`, `connected`, `reconnecting`, `closed` |
| `close` | `(reason)` | Guest: the room is gone (host left, removed, or reconnecting gave up) |

## Behaviour worth knowing

- **Two channels.** Default sends are reliable and ordered. `{ fast: true }`
  uses an unordered, no-retransmit channel for high-rate snapshots: keep those
  under about 1 KB and make each one self-contained, because any of them can be
  lost or arrive late.
- **Messages are JSON**, 64 KB at most by default (`maxMessageBytes`). Guests are
  rate limited to 240 messages a second.
- **Dropped players keep their seat.** Phones lock and networks blink. A guest
  that loses the link retries for two minutes and comes back with the same id
  (a per-tab token in `sessionStorage`). Games should let a seat sit idle or
  play it as a bot rather than delete it on `drop`.
- **The host must stay in the foreground.** A hidden host tab stops answering;
  guests show `reconnecting` and resume when it returns. There is no host
  migration.
- **STUN only.** Same limitation as the rest of the site: some strict networks
  cannot connect. `join` fails after 25 seconds with a readable message.
- **Solo is fully offline.** Nothing is imported from Firebase until `host` or
  `join` is called, so solo works where the network or WebRTC is unavailable.

## Testing without Firebase

`js/config.js` is not in the repository, so `host()` fails locally with a clear
message. Add `?signal=local` to use `local-signaling.mjs`: signaling goes over a
`BroadcastChannel` between tabs of one browser, while the peer connections and
data channels are real. Two tabs, or two Playwright pages in one browser
context, give a true end-to-end multiplayer run:

```
http://127.0.0.1:8100/party/shared/example/?signal=local
```

`inviteUrl()` keeps the `signal=local` flag so copied invites keep working.
