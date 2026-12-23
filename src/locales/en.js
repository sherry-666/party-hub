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
