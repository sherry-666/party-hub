import React, { useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { Avatar } from './parts';

const TURN_OPTIONS = [1, 2, 3];
const SECONDS_OPTIONS = [60, 80, 100];
const CATEGORIES = ['food', 'animals', 'life', 'idioms', 'jobs', 'movies', 'sports', 'places'];
const SECONDS_BETWEEN_DRAWINGS = 20; // Picking a word and looking at the result

const Segments = ({ label, options, value, format, onChange }) => (
  <div className="draw-setting" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="draw-segments">
      {options.map(option => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{format(option)}</button>
      ))}
    </div>
  </div>
);

const HostSettings = ({ settings, playerCount, onChange }) => {
  const { t } = useTranslation();
  const { turnsEach, seconds, categories } = settings;
  const drawings = turnsEach * playerCount;
  const toggleCategory = (category) => {
    const next = categories.includes(category) ? categories.filter(c => c !== category) : [...categories, category];
    if (next.length > 0) onChange({ categories: next });
  };
  return (
    <div className="draw-card draw-settings">
      <Segments
        label={t('draw.lobby.turnsEach')} options={TURN_OPTIONS} value={turnsEach}
        format={count => t('draw.lobby.times', { count })} onChange={value => onChange({ turnsEach: value })}
      />
      <Segments
        label={t('draw.lobby.timeEach')} options={SECONDS_OPTIONS} value={seconds}
        format={count => t('draw.lobby.seconds', { count })} onChange={value => onChange({ seconds: value })}
      />
      <div className="draw-categories" role="group" aria-label={t('draw.lobby.words')}>
        <div className="draw-setting"><span>{t('draw.lobby.words')}</span><small>{t('draw.lobby.atLeastOne')}</small></div>
        <div className="draw-category-grid">
          {CATEGORIES.map(category => (
            <button key={category} type="button" aria-pressed={categories.includes(category)} onClick={() => toggleCategory(category)}>
              {t(`draw.categories.${category}`)}
            </button>
          ))}
        </div>
      </div>
      <small>{t('draw.lobby.estimate', { drawings, minutes: Math.round(drawings * (seconds + SECONDS_BETWEEN_DRAWINGS) / 60) })}</small>
    </div>
  );
};

const GuestSettings = ({ settings, missing }) => {
  const { t } = useTranslation();
  const categories = settings.categories.map(category => t(`draw.categories.${category}`)).join(t('draw.listSeparator'));
  return (
    <>
      <div role="status" className="draw-message">
        <strong>{missing > 0 ? t('draw.lobby.missing', { count: missing }) : t('draw.lobby.complete')}</strong>
        <span>{t(missing > 0 ? 'draw.lobby.waitForPlayers' : 'draw.lobby.waitForHost')}</span>
      </div>
      <dl className="draw-card draw-summary">
        <div><dt>{t('draw.lobby.turnsEach')}</dt><dd>{t('draw.lobby.times', { count: settings.turnsEach })}</dd></div>
        <div><dt>{t('draw.lobby.timeEach')}</dt><dd>{t('draw.lobby.seconds', { count: settings.seconds })}</dd></div>
        <div><dt>{t('draw.lobby.words')}</dt><dd>{categories}</dd></div>
      </dl>
    </>
  );
};

const Rules = ({ onClose }) => {
  const { t } = useTranslation();
  return (
    <div className="draw-screen draw-rules">
      <h1 className="draw-title">{t('draw.rules.heading')}</h1>
      <ol className="draw-steps">
        {t('draw.rules.steps').map(({ title, text }) => <li key={title}><div><strong>{title}</strong><p>{text}</p></div></li>)}
      </ol>
      <div className="draw-card">
        <h2>{t('draw.rules.points')}</h2>
        <div className="draw-points">
          {t('draw.rules.guessers').map(({ points, who }) => <div key={who}><strong>{points}</strong>{who}</div>)}
        </div>
        <dl className="draw-summary">
          {t('draw.rules.extras').map(({ what, points }) => <div key={what}><dt>{what}</dt><dd>{points}</dd></div>)}
        </dl>
      </div>
      <button type="button" className="draw-main-button" onClick={onClose}>{t('draw.rules.close')}</button>
    </div>
  );
};

const Lobby = ({ room, me, send, onLeave }) => {
  const { t } = useTranslation();
  const [isReadingRules, setIsReadingRules] = useState(false);
  const { players, settings, minPlayers, gameCode } = room;
  const missing = minPlayers - players.filter(p => p.isOnline).length;

  if (isReadingRules) return <Rules onClose={() => setIsReadingRules(false)} />;
  return (
    <div className={`draw-screen draw-lobby ${me.isHost ? '' : 'guest'}`}>
      <header className="draw-top spread">
        <button type="button" className="draw-small-button" onClick={onLeave}>{t('draw.leave.confirm')}</button>
        <h1 className="draw-title">{t('draw.title')}</h1>
        <button type="button" className="draw-small-button" onClick={() => setIsReadingRules(true)}>{t('draw.rules.open')}</button>
      </header>
      <div className="draw-card draw-code">
        <div><small>{t('draw.lobby.code')}</small><strong>{gameCode}</strong></div>
        <small>{t('draw.lobby.joined', { count: players.length })}<br />{t('draw.lobby.howToJoin')}</small>
      </div>
      <ul className="draw-seats">
        {players.map(p => (
          <li key={p.userId} className={p.isOnline ? '' : 'offline'}>
            <Avatar player={p} size={44} />
            <span>{p.userId === me.userId ? t('draw.you') : p.name}{p.isHost && <em>{t('draw.lobby.host')}</em>}{!p.isOnline && ` ${t('draw.offline')}`}</span>
          </li>
        ))}
        {Array.from({ length: Math.max(0, minPlayers - players.length) }, (_, i) => (
          <li key={i} className="free"><i /><span>{t('draw.lobby.freeSeat')}</span></li>
        ))}
      </ul>
      {me.isHost ? (
        <>
          <HostSettings
            settings={settings} playerCount={Math.max(minPlayers, players.length)}
            onChange={change => send('update-settings', { settings: change })}
          />
          <button type="button" className="draw-main-button sticky" disabled={missing > 0} onClick={() => send('start')}>
            {missing > 0 ? t('draw.lobby.missing', { count: missing }) : t('draw.lobby.start')}
          </button>
        </>
      ) : <GuestSettings settings={settings} missing={missing} />}
    </div>
  );
};

export default Lobby;
