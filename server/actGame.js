const { shuffle } = require('./common');
const { randomTwist } = require('./twist');
// Each scene has one detail that can be swapped: { zh: { text, details }, en: { ... } }
const SCENES = require('./act_scenes.json');

// A scene this room has not had yet, until all of them were used.
const pickScene = (usedScenes) => {
  let fresh = SCENES.filter(scene => !usedScenes.has(scene));
  if (fresh.length === 0) {
    usedScenes.clear();
    fresh = SCENES;
  }
  const scene = fresh[Math.floor(Math.random() * fresh.length)];
  usedScenes.add(scene);
  return scene;
};

// "Who is the Spy: Acting Edition": everyone acts out a scene, and the spies' scene
// differs in one detail. Returns { twist, hands }, one hand { role, cardType, word }
// for each of the roles.
const dealAct = ({ surpriseMode, wordbankLanguage }, usedScenes, roles, pickTwist = randomTwist) => {
  const twist = surpriseMode ? pickTwist() : null;
  const { text, details } = pickScene(usedScenes)[wordbankLanguage];
  const versions = shuffle(details).map(detail => text.replace('{}', detail));
  const blank = { role: 'WHITEBOARD', cardType: 'BLANK', word: '' };

  if (twist === 'ALL_BLANK') return { twist, hands: roles.map(() => blank) };
  if (twist === 'ALL_DIFFERENT') {
    return { twist, hands: roles.map((_, i) => ({ role: 'REGULAR', cardType: 'NORMAL', word: versions[i % versions.length] })) };
  }
  const [regular, spy] = versions;
  return {
    twist,
    hands: roles.map(role => (role === 'WHITEBOARD' ? blank : { role, cardType: 'NORMAL', word: role === 'SPY' ? spy : regular }))
  };
};

module.exports = { SCENES, dealAct };
