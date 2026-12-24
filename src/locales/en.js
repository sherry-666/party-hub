const en = {
  common: {
    confirm: 'OK',
    cancel: 'Cancel',
    back: 'Back',
    notice: 'Notice',
    error: 'Error',
    siteTitle: 'Party Hub',
  },

  toggle: {
    zh: '中',
    en: 'EN',
    ariaLabel: 'Switch language',
  },

  home: {
    title1: 'Party',
    title2: 'Hub',
    subtitle: 'Your ultimate destination for digital party games.',
    startNow: 'Start Now',
    comingSoon: 'Coming Soon',
    spyTitle: 'Who is the Spy',
    spyDesc: 'Uncover the spy hidden among you in this classic game of deduction and deception.',
    musicSpyTitle: "Who's the Spy: Music",
    musicSpyDesc: 'The spy hears a different song. Can you figure out who\'s listening to something else?',
    undercoverTitle: 'Undercover',
    undercoverDesc: 'A fast-paced word-association game perfect for larger groups.',
    paintTitle: 'AR Wall Painting (test)',
    paintDesc: 'Teams spray paint a real wall through their phone cameras. The team that covers more wins. Everyone needs a phone.',
    drawTitle: 'Draw & Guess',
    drawDesc: 'Show off your creativity and guess what others are drawing.',
  },

  spy: {
    nav: {
      exit: '← Exit Game',
    },

    connecting: 'Connection lost, reconnecting…',

    name: {
      heading: 'Enter your nickname',
      placeholder: 'e.g., Alex',
    },

    menu: {
      hostTitle: 'Host Game',
      hostDesc: 'Create a new room instantly',
      joinTitle: 'Join Game',
      joinDesc: 'Enter an existing game with a room code',
    },

    join: {
      heading: 'Enter Room Code',
      placeholder: '4-letter code',
      join: 'Join',
    },

    waiting: {
      roomCodeLabel: 'Room Code',
      playersJoined: '{count} player(s) joined',
      configHeading: 'Game Settings',
      spy: 'Spies: {count}',
      whiteboard: 'Blanks: {count}',
      autoRoles: 'Match player count',
      autoRolesHint: '1 spy per 4 players, plus 1 blank from 6 players up.',
      surpriseMode: 'Surprise Mode',
      surpriseHint: 'The spy gets no word, only the news that they are the spy.',
      wordbankButton: 'Word Bank ({selected}/{total} selected)',
      startGame: 'Start Game ({count}/3+)',
      leaveRoom: 'Leave Room',
      waitingHost: 'Waiting for host to start...',
      leaveConfirm: 'Are you sure you want to leave the room?',
      reconnectTimer: '{seconds}s',
    },

    wordbank: {
      title: 'Choose Word Banks ({selected}/{total})',
      instruction: 'Pick the word-bank categories to use this round (at least 1).',
      groupCount: '({count} sets)',
      done: 'Done',
      languageLabel: 'Word Bank Language',
      languageZh: '中文',
      languageEn: 'English',
    },

    game: {
      heading: 'In Game',
      alive: 'Alive: {alive}/{total}',
      blindSpy: 'You are the spy (no word)',
      whiteboardWord: 'None (Blank)',
      scratchHint: 'Hold and swipe up to reveal your word',
      voteHeading: 'Vote to eliminate a player',
      me: '(me)',
      eliminated: '[Eliminated]',
      voteEliminate: 'Vote Out',
      voted: 'Voted',
      waitingVote: 'Waiting',
      waitingOthers: 'Vote cast, waiting for others... ({voted}/{total})',
      roundOverTitle: 'Round Results',
      eliminatedSuffix: 'received the most votes and was eliminated!',
      revealRole: 'Their role was: {role}',
      nextRound: 'Start Next Round',
      waitingNextRound: 'Waiting for host to start the next round...',
      spectating: 'This game has already started. You are in for the next one.',
    },

    over: {
      spiesWin: 'The Spies Win!',
      civiliansWin: 'The Civilians Win!',
      finalReveal: 'Final Roles Revealed',
      wordLabel: 'Word: {word}',
      noWord: 'Word: none',
      left: '(left)',
      playAgain: 'Play Again',
      waitingHost: 'Game over. Waiting for host to start a new round...',
    },

    role: {
      spy: 'Spy',
      whiteboard: 'Blank',
      regular: 'Civilian',
    },
  },

  music: {
    badge: 'Music',
    surpriseHint: 'The spy gets no song, only the news that they are the spy.',
    pressToListen: '🎧 Press to listen to your song',
    playing: '♪ Playing...',
    paused: '⏸ Paused',
    play: 'Play',
    pause: 'Pause',
    privateNote: 'Only you can hear this — listen carefully!',
    replayNote: 'You can replay anytime',
    blank: 'You are the blank: no song this game.',
    blindSpy: 'You are the spy: no song this game.',
    blankNote: 'Listen to others talk about their song.',
    songLabel: '🎵 {word}',
    noSong: '🔇 No song',
  },

  paint: {
    badge: 'AR wall painting · test',
    teams: ['Orange', 'Blue'],
    lobby: {
      heading: 'Getting started',
      scan: 'Turn on the camera and walk a few slow steps.',
      touch: 'Take turns pressing your phone screen against the same spot on the wall, such as next to the light switch.',
      paint: 'Stand 1.5–2.5 m from the wall and hold the screen to spray. After 90 seconds, see which team covered more.',
      safety: 'Clear the floor in front of the wall, walk slowly and look up from your screen.',
      openCamera: 'Open the camera and start',
      solo: 'You can play alone, no need to wait. Others can join at any time with the room code.',
      starting: 'Starting…',
      privacy: 'The camera image stays on your phone and is never uploaded.',
      engineLicense: 'Provided as is, without warranties, under the',
    },
    scan: {
      heading: 'Let your phone get to know the room',
      instruction: 'Point it at some furniture and slowly step left and right.',
      searching: 'Getting to know the room, this can take a few seconds…',
      found: 'Got it, keep walking for a moment…',
    },
    align: {
      heading: 'Line up with the wall',
      instruction: 'Go to the spot you all agreed on, such as next to the light switch. Tap the button, then press the screen against the wall.',
      button: 'Ready',
      again: 'Line up again',
      lost: 'Your phone lost track of the room, so the paint is out of place. Please touch the wall once more.',
    },
    touch: {
      heading: 'Press the screen against the wall',
      instruction: 'Hold the phone upright, its edge at the agreed spot, camera facing the room. Keep it still until you hear a chime.',
    },
    frame: {
      first: 'Step 1: aim at one corner',
      second: 'Step 2: aim at the opposite corner',
      instruction: 'Step back and use the crosshair to mark the area to paint. Leave out doors and windows.',
      firstButton: 'Set this corner',
      secondButton: 'Set opposite corner',
      again: 'Change the area',
    },
    ready: {
      check: 'The white cross should be exactly where you pressed your phone. If it is not, line up again.',
      start: 'Start painting!',
      waitingWall: 'Waiting for the host to mark the area…',
    },
    play: {
      hold: 'Hold to spray',
    },
    hints: {
      lost: 'Lost track. Step back until you can see the floor or some furniture',
      away: 'Point at the wall',
      near: 'Too close, step back',
      far: 'Too far, come closer',
      bitNear: 'Steadier a little further back',
      bitFar: 'Steadier a little closer',
      outside: 'Outside the painting area',
    },
    review: {
      winner: '{team} wins!',
      tie: "It's a tie!",
      aimStep: 'Test 1: everyone aims at the same thing on the wall, such as the top left corner of the switch, then taps Record.',
      aimButton: 'Record',
      driftStep: 'Test 2: press your phone against the same spot as at the start.',
      driftButton: 'Ready',
      reference: 'reference',
      player: 'Player',
      aim: 'Aim gap',
      drift: 'Drift',
      scale: 'Scale',
    },
    arErrors: {
      INSECURE: 'The camera only works on an https:// address. If you opened this inside another app, use Safari or Chrome instead.',
      UNSUPPORTED: 'This device or browser is not supported. Open the page in Safari or Chrome on a phone.',
      CAMERA: 'Could not open the camera. Allow camera access, or open the page in Safari or Chrome.',
      MOTION: 'Motion and orientation access is needed. Reload the page and choose Allow.',
      ENGINE: 'AR could not start. Check your connection and try again.',
    },
    errors: {
      roomFull: 'This room is full',
      badWall: 'That area does not fit: 0.8–8 m wide and 0.8–4 m high. Please mark it again.',
    },
  },

  notFound: {
    heading: 'This page does not exist',
    home: 'Back to home',
  },

  errors: {
    roomNotFound: 'Room not found, or it has been closed',
    wrongGameMode: 'That room belongs to the other edition of Who is the Spy. Pick it on the home page and join from there.',
    sessionReplaced: 'You opened this room in another tab. Please continue there.',
    unknown: 'An unknown error occurred',
  },
};

export default en;
