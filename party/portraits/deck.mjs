// The prompt deck. Each card finishes the sentence "Paint <Muse> ...".
// `cat` keys the bot painters' accessory; `plaque` is the pompous rendering of
// the same idea used by the museum title generator.

export const DECK = [
  { text: 'as a pirate', cat: 'pirate', plaque: 'Scourge of the Seven Seas' },
  { text: 'five minutes after winning the lottery', cat: 'money', plaque: 'Fortune’s Favourite' },
  { text: 'in the year 3000', cat: 'space', plaque: 'A Vision of Tomorrow' },
  { text: 'as a medieval saint', cat: 'holy', plaque: 'Beatified' },
  { text: 'as a reigning monarch', cat: 'royal', plaque: 'By the Grace of Heaven' },
  { text: 'as an astronaut on a spacewalk', cat: 'space', plaque: 'Among the Stars' },
  { text: 'on an Arctic expedition', cat: 'cold', plaque: 'Braving the Ice' },
  { text: 'as a celebrity chef', cat: 'chef', plaque: 'Master of the Kitchen' },
  { text: 'at 6 a.m. on a Monday', cat: 'sleepy', plaque: 'Before the Coffee' },
  { text: 'as a house cat', cat: 'cat', plaque: 'The Noble Feline' },
  { text: 'winning Olympic gold', cat: 'sport', plaque: 'Victorious' },
  { text: 'as a friendly vampire', cat: 'vampire', plaque: 'Lord of the Night' },
  { text: 'as a rock star', cat: 'music', plaque: 'Live in Concert' },
  { text: 'as a Victorian aristocrat', cat: 'fancy', plaque: 'Of Considerable Means' },
  { text: 'as a superhero', cat: 'hero', plaque: 'Defender of the Realm' },
  { text: 'as a wizard', cat: 'wizard', plaque: 'Keeper of the Arcane' },
  { text: 'as a great detective', cat: 'detective', plaque: 'On the Case' },
  { text: 'as a houseplant', cat: 'plant', plaque: 'In Full Leaf' },
  { text: 'at the age of 103', cat: 'old', plaque: 'In the Fullness of Years' },
  { text: 'as a baby', cat: 'baby', plaque: 'The Infant Prodigy' },
  { text: 'caught in a thunderstorm', cat: 'storm', plaque: 'Against the Elements' },
  { text: 'having just stubbed a toe', cat: 'rage', plaque: 'In Agony' },
  { text: 'hopelessly in love', cat: 'love', plaque: 'Enraptured' },
  { text: 'as a robot', cat: 'robot', plaque: 'The Mechanical Marvel' },
  { text: 'as a circus clown', cat: 'clown', plaque: 'Star of the Big Top' },
  { text: 'as a cowboy', cat: 'cowboy', plaque: 'The Lone Rider' },
  { text: 'spotting a spider in the bath', cat: 'shock', plaque: 'Transfixed by Terror' },
  { text: 'after a long day at the beach', cat: 'beach', plaque: 'Kissed by the Sun' },
  { text: 'at their own birthday party', cat: 'party', plaque: 'The Guest of Honour' },
  { text: 'as a knight in armour', cat: 'knight', plaque: 'In Shining Armour' },
  { text: 'as a ghost', cat: 'ghost', plaque: 'Returned from Beyond' },
  { text: 'as an opera singer mid-aria', cat: 'music', plaque: 'The High Note' },
  { text: 'as a mad scientist', cat: 'science', plaque: 'On the Brink of Discovery' },
  { text: 'as a mermaid', cat: 'sea', plaque: 'Sovereign of the Deep' },
  { text: 'eating a very sour lemon', cat: 'sour', plaque: 'The Bitter Truth' },
  { text: 'as a garden gnome', cat: 'gnome', plaque: 'Guardian of the Lawn' },
  { text: 'as a Roman emperor', cat: 'laurel', plaque: 'Hail, Conqueror' },
  { text: 'after a terrible haircut', cat: 'haircut', plaque: 'Shorn' },
  { text: 'as a pharaoh', cat: 'pharaoh', plaque: 'Ruler of the Two Lands' },
  { text: 'stuck in traffic', cat: 'rage', plaque: 'Stationary' },
  { text: 'as a dinosaur', cat: 'dino', plaque: 'The Terrible Lizard' },
  { text: 'on a rollercoaster', cat: 'shock', plaque: 'At Great Velocity' },
  { text: 'as a woodland fairy', cat: 'fairy', plaque: 'Of the Enchanted Wood' },
  { text: 'as a ninja', cat: 'ninja', plaque: 'Unseen' },
  { text: 'as a snowman', cat: 'snowman', plaque: 'Until the Thaw' },
  { text: 'as a deep-sea diver', cat: 'sea', plaque: 'Into the Abyss' },
  { text: 'as a lumberjack', cat: 'lumber', plaque: 'Of the Great North Woods' },
  { text: 'after seeing the restaurant bill', cat: 'shock', plaque: 'The Reckoning' },
  { text: 'as a famous painter', cat: 'artist', plaque: 'Self-Regard' },
  { text: 'as a bumblebee', cat: 'bee', plaque: 'Industrious' },
  { text: 'meeting their hero', cat: 'love', plaque: 'Starstruck' },
  { text: 'doing a very hard sum', cat: 'think', plaque: 'Deep in Thought' },
  { text: 'in zero gravity', cat: 'space', plaque: 'Untethered' },
  { text: 'as a scarecrow', cat: 'scarecrow', plaque: 'Sentinel of the Fields' },
  { text: 'as a sea captain', cat: 'captain', plaque: 'Steady at the Helm' },
  { text: 'on four hours of sleep', cat: 'sleepy', plaque: 'The Long Night' },
];

/** Fisher-Yates with an injected random(). Returns a new array. */
export function shuffled(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `n` different cards for one match. */
export function dealPrompts(n, random) {
  const pile = shuffled(DECK, random);
  const out = [];
  for (let i = 0; i < n; i++) out.push({ ...pile[i % pile.length] });
  return out;
}
