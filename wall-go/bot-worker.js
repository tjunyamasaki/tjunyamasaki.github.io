import { chooseTurn } from "./bot.mjs";

self.onmessage = ({ data }) => {
  let turn = null;
  try {
    turn = chooseTurn(data.state, data.level);
  } catch (err) {
    console.error("bot", err);
  }
  self.postMessage({ id: data.id, turn });
};
