import React, { useState, useSyncExternalStore } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { useSecondsLeft } from '../hooks/useSecondsLeft';
import { COLORS, ERASER, SIZES } from './drawing';
import { Avatar, fitWord, LivePaper, Timer, TopBar, TurnSeconds } from './parts';
import { usePen } from './usePen';

const MAX_GUESS_LENGTH = 40;
const SHORT_WORD = 4; // Leaves room for the hints next to it

const useDrawingNumber = (turn) => {
  const { t } = useTranslation();
  return t('draw.number', { number: turn.number, total: turn.total });
};

const useNameOf = (me) => {
  const { t } = useTranslation();
  return ({ userId, name }) => (userId === me.userId ? t('draw.you') : name);
};

const DrawerAway = ({ turn, skipText }) => {
  const { t } = useTranslation();
  const seconds = useSecondsLeft(turn.drawerBackBy);
  return (
    <div role="status" className="draw-away">
      <strong>{t('draw.away.heading', { name: turn.drawerName })}</strong>
      <span>{t('draw.away.paused', { seconds })}</span>
      <small>{skipText}</small>
    </div>
  );
};

// --- Picking a word ---

export const PickScreen = ({ turn, send, onLeave }) => {
  const { t } = useTranslation();
  return (
    <div className="draw-screen draw-pick">
      <TopBar onLeave={onLeave}><span>{useDrawingNumber(turn)}</span><Timer turn={turn} /></TopBar>
      <div className="draw-pick-heading">
        <h1 className="draw-title">{t('draw.pick.heading')}</h1>
        <p>{t('draw.pick.text')}</p>
      </div>
      {turn.choices.map(({ word, multiplier }, level) => (
        <button key={word} type="button" className="draw-word-card" onClick={() => send('pick-word', { level })}>
          <span className="draw-title" style={fitWord(word, 230, 42, 24)}>{word}</span>
          <span>{t('draw.levels')[level]}<strong>{multiplier === 1 ? t('draw.pick.plain') : t('draw.pick.times', { multiplier })}</strong></span>
        </button>
      ))}
      <small>{t('draw.pick.automatic')}</small>
    </div>
  );
};

export const WaitScreen = ({ room, turn, me, onLeave }) => {
  const { t } = useTranslation();
  const nameOf = useNameOf(me);
  const drawer = room.players.find(p => p.userId === turn.drawerId);
  const board = [...room.players].sort((a, b) => b.score - a.score);
  return (
    <div className="draw-screen">
      <TopBar onLeave={onLeave}><span>{useDrawingNumber(turn)}</span><Timer turn={turn} /></TopBar>
      <div className="draw-message">
        {drawer && <Avatar player={drawer} size={96} />}
        {turn.drawerBackBy === null ? (
          <>
            <h1 className="draw-title">{t('draw.wait.heading', { name: turn.drawerName })}</h1>
            <span>{t('draw.wait.text')}</span>
          </>
        ) : <DrawerAway turn={turn} skipText={t('draw.away.skipPick')} />}
      </div>
      <div className="draw-card draw-list">
        <h2>{t('draw.wait.scores')}</h2>
        {board.map((p, i) => (
          <div key={p.userId}><b>{i + 1}</b><Avatar player={p} /><span>{nameOf(p)}</span><strong>{p.score}</strong></div>
        ))}
      </div>
    </div>
  );
};

// --- Drawing ---

const feedText = (t, { kind, text }, isMine) => {
  if (kind === 'right') return t('draw.feed.right');
  if (kind === 'close') return t('draw.feed.close', { text });
  if (kind === 'inside' && isMine) return t('draw.feed.inside', { text });
  if (kind === 'joined') return isMine ? t('draw.feed.iJoined', { number: text }) : t('draw.feed.joined');
  return text;
};

const Feed = ({ feed, me, asBubbles = false }) => {
  const { t } = useTranslation();
  const nameOf = useNameOf(me);
  return (
    <div aria-live="polite" className={`draw-feed ${asBubbles ? 'bubbles' : ''}`}>
      {feed.map(entry => {
        const isMine = entry.userId === me.userId;
        return (
          <div key={entry.id} className={`${entry.kind} ${isMine ? 'mine' : ''}`}>
            {!(isMine && entry.kind === 'joined') && <span>{nameOf(entry)}</span>} <strong>{feedText(t, entry, isMine)}</strong>
          </div>
        );
      })}
    </div>
  );
};

export const DrawScreen = ({ room, turn, me, drawing, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const [color, setColor] = useState(0);
  const [size, setSize] = useState(1);
  const [isErasing, setIsErasing] = useState(false);
  const { isEmpty, canUndo } = useSyncExternalStore(drawing.subscribe, drawing.getView);
  const pen = usePen({ drawing, send, color: isErasing ? ERASER : color, size, disabled: !connected });
  const guessers = room.players.filter(p => p.userId !== me.userId);

  const undo = () => {
    // The server knows what was cleared and sends it back
    if (!isEmpty) drawing.apply({ type: 'undo' });
    send('ink', { type: 'undo' });
  };
  const clear = () => {
    drawing.apply({ type: 'clear' });
    send('ink', { type: 'clear' });
  };

  return (
    <div className="draw-screen draw-studio">
      <TopBar onLeave={onLeave}>
        <div>
          <small>{t('draw.studio.yourTurn', { number: useDrawingNumber(turn) })}</small>
          <h1 className="draw-title" style={fitWord(turn.word, 220, 32, 20)}>{turn.word}</h1>
        </div>
        <Timer turn={turn} big />
      </TopBar>
      <LivePaper drawing={drawing} label={t('draw.studio.label')} emptyText={t('draw.studio.empty')} className="active" {...pen} />
      <div className="draw-tools">
        {SIZES.map((_, i) => (
          <button key={i} type="button" className="draw-size" aria-label={t('draw.studio.sizes')[i]} aria-pressed={size === i} onClick={() => setSize(i)}>
            <i style={{ '--dot': ['6px', '12px', '22px'][i] }} />
          </button>
        ))}
        <button type="button" aria-pressed={isErasing} onClick={() => setIsErasing(!isErasing)}>{t('draw.studio.eraser')}</button>
        <button type="button" disabled={!canUndo || !connected} onClick={undo}>{t('draw.studio.undo')}</button>
        <button type="button" disabled={isEmpty || !connected} onClick={clear}>{t('draw.studio.clear')}</button>
      </div>
      <div className="draw-colors">
        {COLORS.map((hex, i) => (
          <button
            key={hex} type="button" aria-label={t('draw.studio.colors')[i]} aria-pressed={!isErasing && color === i}
            onClick={() => { setColor(i); setIsErasing(false); }}
          >
            <i style={{ background: hex }} />
          </button>
        ))}
      </div>
      <div className="draw-card draw-guessers">
        <div>
          <div className="draw-guesser-faces">
            {guessers.map(p => {
              const hasSolved = turn.solved.includes(p.userId);
              return (
                <span key={p.userId} role="img" aria-label={`${p.name}: ${t(hasSolved ? 'draw.feed.right' : 'draw.studio.guessing')}`}>
                  <Avatar player={p} size={guessers.length > 6 ? 28 : 34} className={hasSolved ? 'solved' : 'waiting'} />
                </span>
              );
            })}
          </div>
          <button type="button" className="draw-small-button" onClick={() => send('end-turn')}>{t('draw.studio.end')}</button>
        </div>
        <Feed feed={turn.feed} me={me} />
      </div>
    </div>
  );
};

// --- Guessing ---

const Clue = ({ turn, hasSolved }) => {
  const { t } = useTranslation();
  const letters = hasSolved ? [...turn.word] : turn.mask;
  const count = letters.filter(letter => letter !== ' ').length;
  const words = letters.reduce((all, letter) => {
    if (letter === ' ') all.push([]);
    else all[all.length - 1].push(letter);
    return all;
  }, [[]]);
  return (
    <div className={`draw-clue ${count <= SHORT_WORD ? '' : count <= 7 ? 'medium' : 'small'}`}>
      <div className="draw-mask">
        {words.map((word, i) => <span key={i}>{word.map((letter, j) => <i key={j}>{letter}</i>)}</span>)}
      </div>
      <p>
        <span>
          {turn.category
            ? t('draw.guess.lettersOf', { count, category: t(`draw.categories.${turn.category}`) })
            : t('draw.guess.letters', { count })}
        </span>
        <span>{t(hasSolved ? 'draw.guess.waitForOthers' : `draw.guess.hints.${turn.hints}`)}</span>
      </p>
    </div>
  );
};

export const GuessScreen = ({ room, turn, me, drawing, connected, isTyping, send, onLeave }) => {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const drawer = room.players.find(p => p.userId === turn.drawerId);
  const place = turn.solved.indexOf(me.userId) + 1;
  const drawingNumber = useDrawingNumber(turn);

  const submit = (e) => {
    e.preventDefault();
    if (!connected || !text.trim()) return;
    send('guess', { text });
    setText('');
  };

  return (
    <div className={`draw-screen draw-guess ${isTyping ? 'typing' : ''} ${turn.mask.length > SHORT_WORD ? 'long' : ''}`}>
      {!isTyping && (
        <TopBar onLeave={onLeave}>
          {drawer && <Avatar player={drawer} size={40} />}
          <div><small>{drawingNumber}</small><h1>{t('draw.guess.heading', { name: turn.drawerName })}</h1></div>
          <Timer turn={turn} big />
        </TopBar>
      )}
      <LivePaper drawing={drawing} label={t('draw.guess.label', { name: turn.drawerName })}>
        {isTyping && <Timer turn={turn} big />}
        {turn.drawerBackBy !== null && <DrawerAway turn={turn} skipText={t('draw.away.skipDrawing')} />}
      </LivePaper>
      <Clue turn={turn} hasSolved={place > 0} />
      {!isTyping && <Feed feed={turn.feed} me={me} asBubbles />}
      {place > 0 ? (
        <div role="status" className="draw-solved">{t('draw.guess.solved', { place, points: turn.points[me.userId] })}</div>
      ) : (
        <form className="draw-answer" onSubmit={submit}>
          <input
            value={text} onChange={e => setText(e.target.value)} maxLength={MAX_GUESS_LENGTH}
            aria-label={t('draw.guess.answer')} placeholder={t('draw.guess.placeholder')}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send"
          />
          {/* Without this the button would take the focus and close the keyboard */}
          <button type="submit" disabled={!connected} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>{t('draw.guess.submit')}</button>
        </form>
      )}
    </div>
  );
};

// --- The result of a turn ---

export const RevealScreen = ({ room, turn, me, drawing, send, onLeave }) => {
  const { t } = useTranslation();
  const nameOf = useNameOf(me);
  const rankOf = ({ userId }) => {
    if (userId === turn.drawerId) return 0;
    const place = turn.solved.indexOf(userId) + 1;
    return place || Infinity;
  };
  const noteFor = (rank) => {
    if (rank === 0) return t('draw.reveal.drawer', { count: turn.solved.length });
    return rank === Infinity ? t('draw.reveal.missed') : t('draw.reveal.place', { place: rank });
  };
  const rows = room.players.map(p => ({ player: p, rank: rankOf(p) })).sort((a, b) => (a.rank === b.rank ? 0 : a.rank - b.rank));
  const next = room.players.find(p => p.userId === turn.nextDrawerId);
  const nextText = <>{next ? t('draw.reveal.next', { name: nameOf(next) }) : t('draw.reveal.toScores')} (<TurnSeconds turn={turn} />)</>;

  return (
    <div className="draw-screen draw-reveal" style={{ '--rows': rows.length }}>
      <button type="button" className="draw-close floating" aria-label={t('draw.leave.confirm')} onClick={onLeave}>✕</button>
      <div className="draw-reveal-heading">
        <span>{t(turn.drawerId === me.userId ? 'draw.reveal.myHeading' : 'draw.reveal.heading', { name: turn.drawerName })}</span>
        <h1 className="draw-title" style={fitWord(turn.word, 310, 52, 26)}>{turn.word}</h1>
      </div>
      <LivePaper drawing={drawing} label={turn.word} emptyText={t('draw.reveal.blank')} className="tilted" />
      <div className="draw-card draw-list">
        {rows.map(({ player, rank }) => {
          const points = turn.points[player.userId] || 0;
          return (
            <div key={player.userId}>
              <Avatar player={player} /><span>{nameOf(player)}</span><small>{noteFor(rank)}</small>
              <strong className={points ? '' : 'none'}>{points ? `+${points}` : 0}</strong>
            </div>
          );
        })}
      </div>
      {me.isHost
        ? <button type="button" className="draw-main-button" onClick={() => send('next')}>{nextText}</button>
        : <div className="draw-next">{nextText}</div>}
    </div>
  );
};
