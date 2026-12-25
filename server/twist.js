// What surprise mode may turn a game into, in the editions in which it fools everyone.
// Nobody is told until the first vote, and often enough nothing happens, so a card
// alone never gives it away.
const TWISTS = [null, null, 'ALL_BLANK', 'ALL_DIFFERENT'];
const randomTwist = () => TWISTS[Math.floor(Math.random() * TWISTS.length)];

module.exports = { randomTwist };
