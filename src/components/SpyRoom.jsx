import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from '../contexts/LanguageContext';
import { useSpyRoom } from '../hooks/useSpyRoom';
import './SpyRoom.css';

const MIN_PLAYERS = 3;
const MAX_NAME_LENGTH = 20;
// Editions replace some of these with their own
const TEXTS = {
  vote: 'spy.game.voteHeading',
  nextRound: 'spy.game.nextRound',
  SPIES: 'spy.over.spiesWin',
  REGULARS: 'spy.over.civiliansWin',
  word: 'spy.over.wordLabel',
  noWord: 'spy.over.noWord',
};
const ROLE_KEYS = { SPY: 'spy.role.spy', WHITEBOARD: 'spy.role.whiteboard', REGULAR: 'spy.role.regular' };

export const Modal = ({ children, style }) => (
  <div className="modal-overlay">
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className="modal-content glass-card"
      style={style}
    >
      {children}
    </motion.div>
  </div>
);

const OfflineStatus = ({ timeoutAt }) => {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const seconds = Math.max(0, Math.floor((timeoutAt - now) / 1000));
  return <span className="disconnect-status">🔌 {t('spy.waiting.reconnectTimer', { seconds })}</span>;
};

export const NameInput = ({ icon, onConfirm }) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (name.trim()) onConfirm(name);
  };
  return (
    <motion.form onSubmit={submit} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="setup-card glass-card">
      {icon && <div className="setup-icon">{icon}</div>}
      <h2>{t('spy.name.heading')}</h2>
      <input
        type="text"
        value={name}
        maxLength={MAX_NAME_LENGTH}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('spy.name.placeholder')}
        className="game-input"
      />
      <button type="submit" className="btn btn-primary btn-lg" disabled={!name.trim()}>{t('common.confirm')}</button>
    </motion.form>
  );
};

export const Menu = ({ onHost, onJoin }) => {
  const { t } = useTranslation();
  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="menu-grid">
      <div className="menu-card glass-card" onClick={onHost}>
        <div className="menu-icon">👑</div>
        <h3>{t('spy.menu.hostTitle')}</h3>
        <p>{t('spy.menu.hostDesc')}</p>
      </div>
      <div className="menu-card glass-card" onClick={onJoin}>
        <div className="menu-icon">🤝</div>
        <h3>{t('spy.menu.joinTitle')}</h3>
        <p>{t('spy.menu.joinDesc')}</p>
      </div>
    </motion.div>
  );
};

export const JoinInput = ({ onBack, onJoin }) => {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (code.length === 4) onJoin(code);
  };
  return (
    <motion.form onSubmit={submit} initial={{ opacity: 0, x: -50 }} animate={{ opacity: 1, x: 0 }} className="setup-card glass-card">
      <h2>{t('spy.join.heading')}</h2>
      <input
        type="text"
        maxLength={4}
        value={code}
        onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
        placeholder={t('spy.join.placeholder')}
        className="game-input code-input"
      />
      <div className="config-actions">
        <button type="button" className="btn btn-secondary" onClick={onBack}>{t('common.back')}</button>
        <button type="submit" className="btn btn-primary" disabled={code.length < 4}>{t('spy.join.join')}</button>
      </div>
    </motion.form>
  );
};

const Counter = ({ label, value, min, max, onChange }) => (
  <div className="config-item">
    <label>{label}</label>
    <div className="counter">
      <button type="button" disabled={value <= min} onClick={() => onChange(value - 1)}>-</button>
      <span>{value}</span>
      <button type="button" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  </div>
);

const Toggle = ({ id, label, hint, checked, onChange }) => (
  <div className="config-item config-toggle">
    <div className="toggle-inline">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </div>
    {hint && <p className="config-hint">{hint}</p>}
  </div>
);

const RoleSettings = ({ settings, onChange }) => {
  const { t } = useTranslation();
  const { spyCount, whiteboardCount, maxSpyCount, maxWhiteboardCount, autoRoles } = settings;
  return (
    <>
      <div className="config-grid">
        <Counter
          label={t('spy.waiting.spy', { count: spyCount })}
          value={spyCount} min={1} max={maxSpyCount}
          onChange={(count) => onChange({ spyCount: count })}
        />
        <Counter
          label={t('spy.waiting.whiteboard', { count: whiteboardCount })}
          value={whiteboardCount} min={0} max={maxWhiteboardCount}
          onChange={(count) => onChange({ whiteboardCount: count })}
        />
      </div>
      <Toggle
        id="auto-roles" label={t('spy.waiting.autoRoles')} hint={t('spy.waiting.autoRolesHint')}
        checked={autoRoles} onChange={(on) => onChange({ autoRoles: on })}
      />
    </>
  );
};

const HostSettings = ({ settings, onChange, hasFixedRoles, surpriseHint, children }) => {
  const { t } = useTranslation();
  return (
    <div className="host-config-section glass-card animate-fade-in">
      <h4>{t('spy.waiting.configHeading')}</h4>
      {!hasFixedRoles && <RoleSettings settings={settings} onChange={onChange} />}
      <Toggle
        id="surprise-mode" label={t('spy.waiting.surpriseMode')} hint={surpriseHint}
        checked={settings.surpriseMode} onChange={(on) => onChange({ surpriseMode: on })}
      />
      {children}
    </div>
  );
};

const WaitingRoom = ({ room, myId, isHost, connected, rules, onStart, onLeave, children }) => {
  const { t } = useTranslation();
  const onlineCount = room.players.filter(p => !p.isDisconnected).length;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="waiting-container">
      <div className="room-header glass-card">
        <div className="code-display">
          <span>{t('spy.waiting.roomCodeLabel')}</span>
          <h3>{room.gameCode}</h3>
        </div>
        <div className="player-stats">{t('spy.waiting.playersJoined', { count: room.players.length })}</div>
      </div>

      {rules && <p className="room-rules">{rules}</p>}

      <div className="player-list">
        {room.players.map(p => (
          <motion.div
            key={p.userId}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className={`player-badge glass-card ${p.userId === myId ? 'me' : ''} ${p.isDisconnected ? 'disconnected' : ''}`}
          >
            <div className="player-info">{p.name} {p.isHost && '👑'}</div>
            {p.isDisconnected && <OfflineStatus timeoutAt={p.timeoutAt} />}
          </motion.div>
        ))}
      </div>

      {children}

      <div className="room-footer">
        {isHost ? (
          <button className="btn btn-primary btn-lg" disabled={!connected || onlineCount < MIN_PLAYERS} onClick={onStart}>
            {t('spy.waiting.startGame', { count: onlineCount })}
          </button>
        ) : (
          <div className="waiting-msg">{t('spy.waiting.waitingHost')}</div>
        )}
        <button className="btn btn-secondary btn-sm" onClick={onLeave}>{t('spy.waiting.leaveRoom')}</button>
      </div>
    </motion.div>
  );
};

const Voting = ({ room, myId, connected, heading, renderMark, onVote }) => {
  const { t } = useTranslation();
  const { participants, alivePlayers, voters, myVote } = room.game;
  const canVote = alivePlayers.includes(myId);
  const hasVoted = voters.includes(myId);
  return (
    <div className="voting-section glass-card">
      <h4>{heading}</h4>
      <div className="player-list voting-list">
        {room.players.filter(p => participants.includes(p.userId)).map(p => {
          const isMe = p.userId === myId;
          const isAlive = alivePlayers.includes(p.userId);
          return (
            <div key={p.userId} className={`player-badge glass-card ${isAlive ? '' : 'eliminated'} ${myVote === p.userId ? 'my-vote' : ''}`}>
              <span className="voter-name">
                {renderMark?.(room.game, p.userId)}<span className="name">{p.name}</span> {isMe && t('spy.game.me')}
                {!isAlive && <span className="eliminated-tag">{t('spy.game.eliminated')}</span>}
                {isAlive && p.isDisconnected && <OfflineStatus timeoutAt={p.timeoutAt} />}
              </span>
              {isAlive && !isMe && canVote && (
                <button className="btn btn-primary btn-sm" disabled={hasVoted || !connected} onClick={() => onVote(p.userId)}>
                  {hasVoted ? (myVote === p.userId ? t('spy.game.voted') : t('spy.game.waitingVote')) : t('spy.game.voteEliminate')}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {hasVoted && (
        <div className="waiting-msg">{t('spy.game.waitingOthers', { voted: voters.length, total: alivePlayers.length })}</div>
      )}
    </div>
  );
};

const RoundResult = ({ result, isHost, connected, nextText, onNext, onLeave }) => {
  const { t } = useTranslation();
  return (
    <Modal>
      <h3>{t('spy.game.roundOverTitle')}</h3>
      <div>
        <h4 className="eliminated-name">{result.eliminatedName}</h4>
        <p>{t('spy.game.eliminatedSuffix')}</p>
        <p>{t('spy.game.revealRole', { role: t(ROLE_KEYS[result.eliminatedRole]) })}</p>
      </div>
      {isHost ? (
        <button className="btn btn-primary" disabled={!connected} onClick={onNext}>{nextText}</button>
      ) : (
        <>
          <p>{t('spy.game.waitingNextRound')}</p>
          <button className="btn btn-secondary btn-sm" onClick={onLeave}>{t('spy.waiting.leaveRoom')}</button>
        </>
      )}
    </Modal>
  );
};

const GameOver = ({ game, myId, isHost, connected, texts, renderMark, onPlayAgain, children }) => {
  const { t } = useTranslation();
  const { result } = game;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="ingame-container">
      <div className={`room-header winner glass-card ${result.winner.toLowerCase()}`}>
        <h2>{t(texts[result.winner])}</h2>
        {result.twist && <p>{t(texts[result.twist])}</p>}
      </div>
      {children}
      <div className="final-reveal glass-card">
        <h3>{t('spy.over.finalReveal')}</h3>
        {result.players.map(p => (
          <div key={p.userId} className="player-badge glass-card">
            <span className="voter-name">
              {renderMark?.(game, p.userId)}<span className="name">{p.name}</span> {p.userId === myId && t('spy.game.me')} {p.hasLeft && t('spy.over.left')}
            </span>
            <div className="reveal">
              <strong className={p.role === 'SPY' ? 'spy' : ''}>{t(ROLE_KEYS[p.role])}</strong>
              <div>{p.word ? t(texts.word, { word: p.word }) : t(texts.noWord)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="room-footer">
        {isHost ? (
          <button className="btn btn-primary btn-lg" disabled={!connected} onClick={onPlayAgain}>{t('spy.over.playAgain')}</button>
        ) : (
          <div className="waiting-msg">{t('spy.over.waitingHost')}</div>
        )}
      </div>
    </motion.div>
  );
};

// The whole "Who is the Spy" flow. The editions only differ in the card a player
// is dealt, in a few texts and settings, and in what lies on the table:
//   renderCard(card, { paused }) - the player's word or song
//   renderSettings(settings, update) - extra host settings
//   renderTable(room, { myId, connected, send }) - what everyone looks at, also at the end
//   renderMark(game, userId) - goes in front of a player's name
//   texts - replacements for TEXTS
const SpyRoom = ({
  gameType, icon, badge, rules, hostSettings, hasFixedRoles, surpriseHint, texts: ownTexts,
  renderCard, renderSettings, renderTable, renderMark
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const {
    user, room, connected, errorKey, clearError, confirmName, hostRoom, joinRoom, leaveRoom,
    send, updateSettings, startGame, vote, nextRound, playAgain
  } = useSpyRoom(gameType);
  const [isJoining, setIsJoining] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const askToLeave = () => setConfirmLeave(true);
  const myId = user?.id;
  const isHost = !!room?.players.find(p => p.userId === myId)?.isHost;
  const game = room?.game;
  const texts = { ...TEXTS, ...ownTexts };

  // Once in a room, "back" leads to the menu rather than to the code input.
  useEffect(() => { if (room) setIsJoining(false); else setConfirmLeave(false); }, [room]);

  const renderScreen = () => {
    if (!user) return <NameInput icon={icon} onConfirm={confirmName} />;
    if (!room) {
      return isJoining
        ? <JoinInput onBack={() => setIsJoining(false)} onJoin={joinRoom} />
        : <Menu onHost={() => hostRoom(hostSettings)} onJoin={() => setIsJoining(true)} />;
    }
    if (room.gameState === 'WAITING') {
      return (
        <WaitingRoom room={room} myId={myId} isHost={isHost} connected={connected} rules={rules} onStart={startGame} onLeave={askToLeave}>
          {isHost && (
            <HostSettings settings={room.settings} onChange={updateSettings} hasFixedRoles={hasFixedRoles} surpriseHint={surpriseHint}>
              {renderSettings?.(room.settings, updateSettings)}
            </HostSettings>
          )}
        </WaitingRoom>
      );
    }
    if (room.gameState === 'GAME_OVER') {
      return (
        <GameOver game={game} myId={myId} isHost={isHost} connected={connected} texts={texts} renderMark={renderMark} onPlayAgain={playAgain}>
          {renderTable?.(room, { myId, connected, send })}
        </GameOver>
      );
    }
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="ingame-container">
        {!renderTable && (
          <div className="room-header glass-card">
            <h3>{t('spy.game.heading')}</h3>
            <p>{t('spy.game.alive', { alive: game.alivePlayers.length, total: game.participants.length })}</p>
          </div>
        )}
        {game.myCard
          ? renderCard(game.myCard, { paused: !!game.roundResult })
          : <div className="spectator-note glass-card">👀 {t('spy.game.spectating')}</div>}
        {renderTable?.(room, { myId, connected, send })}
        {game.phase !== 'DRAWING' && (
          <Voting room={room} myId={myId} connected={connected} heading={t(texts.vote)} renderMark={renderMark} onVote={vote} />
        )}
        <AnimatePresence>
          {game.roundResult && (
            <RoundResult result={game.roundResult} isHost={isHost} connected={connected} nextText={t(texts.nextRound)} onNext={nextRound} onLeave={askToLeave} />
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  return (
    <div className={`spy-container ${gameType}`}>
      <nav className="game-nav animate-fade-in">
        <button className="btn btn-secondary" onClick={() => (room ? askToLeave() : navigate('/'))}>{t('spy.nav.exit')}</button>
        {badge && <div className="game-badge glass-card">{badge}</div>}
        {user && <div className="user-profile glass-card">👤 {user.name}</div>}
      </nav>

      {user && !connected && <div className="connection-banner" role="status">{t('spy.connecting')}</div>}

      <main className="game-layout">{renderScreen()}</main>

      <AnimatePresence>
        {confirmLeave && room && (
          <Modal key="leave">
            <h3>{t('common.notice')}</h3>
            <p>{t('spy.waiting.leaveConfirm')}</p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setConfirmLeave(false)}>{t('common.cancel')}</button>
              <button className="btn btn-primary" onClick={leaveRoom}>{t('common.confirm')}</button>
            </div>
          </Modal>
        )}
        {errorKey && (
          <Modal key="error">
            <h3>{t('common.error')}</h3>
            <p>{t(errorKey)}</p>
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={clearError}>{t('common.confirm')}</button>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
};

export default SpyRoom;
