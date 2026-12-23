import React, { useEffect, useRef, useState } from 'react';
import SpyRoom from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';

const formatTime = (s) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;

const MusicPlayer = ({ audioUrl, paused }) => {
  const { t } = useTranslation();
  const audioRef = useRef(null);
  // Mirrors the <audio> element's own events, so the button never disagrees with
  // what is actually audible.
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hasListened, setHasListened] = useState(false);

  useEffect(() => { if (paused) audioRef.current.pause(); }, [paused]);

  const toggle = () => {
    if (isPlaying) audioRef.current.pause();
    else audioRef.current.play().catch(err => console.error('Could not play the song:', err));
  };

  const status = !hasListened ? 'music.pressToListen' : isPlaying ? 'music.playing' : 'music.paused';
  return (
    <>
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="auto"
        onPlay={() => { setIsPlaying(true); setHasListened(true); }}
        onPause={() => setIsPlaying(false)}
        onEnded={() => { audioRef.current.currentTime = 0; }}
        onTimeUpdate={() => setProgress(audioRef.current.currentTime)}
        onDurationChange={() => setDuration(audioRef.current.duration || 0)}
      />
      <div className="music-visualizer" style={{ opacity: isPlaying ? 1 : 0.3 }}>
        {[...Array(12)].map((_, i) => (
          <div key={i} className="bar" style={{ animationDelay: `${i * 0.1}s`, animationPlayState: isPlaying ? 'running' : 'paused' }} />
        ))}
      </div>
      <div className="music-track-hint">{t(status)}</div>
      <button className={`music-play-btn ${isPlaying ? 'playing' : ''}`} onClick={toggle} aria-label={t(isPlaying ? 'music.pause' : 'music.play')}>
        {isPlaying ? '⏸' : '▶'}
      </button>
      <div className="music-progress-bar">
        <div className="music-progress-fill" style={{ width: `${duration > 0 ? (progress / duration) * 100 : 0}%` }} />
      </div>
      <div className="music-time">{formatTime(progress)} / {formatTime(duration)}</div>
      <p className="music-note">{t(hasListened ? 'music.replayNote' : 'music.privateNote')}</p>
    </>
  );
};

const MusicCard = ({ card, paused }) => {
  const { t } = useTranslation();
  const isBlindSpy = card.type === 'BLIND_SPY';
  return (
    <div className="music-player-card glass-card">
      {card.audioUrl ? <MusicPlayer key={card.audioUrl} audioUrl={card.audioUrl} paused={paused} /> : (
        <div className="music-silence">
          <div style={{ fontSize: '3rem' }}>{isBlindSpy ? '🕵️' : '🎵'}</div>
          <p>{t(isBlindSpy ? 'music.blindSpy' : 'music.blank')}</p>
          <p className="music-note">{t('music.blankNote')}</p>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .music-player-card { padding: 30px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
        .music-silence { text-align: center; padding: 20px 0; color: var(--text-muted); display: flex; flex-direction: column; gap: 8px; }
        .music-note { font-size: 0.8rem; color: rgba(255,255,255,0.4); }
        .music-visualizer { display: flex; align-items: flex-end; gap: 4px; height: 60px; }
        .music-visualizer .bar { width: 6px; border-radius: 3px; background: linear-gradient(to top, var(--primary), var(--secondary)); animation: equalize 0.8s ease-in-out infinite alternate; }
        .music-visualizer .bar:nth-child(1)  { height: 20px; } .music-visualizer .bar:nth-child(2)  { height: 45px; }
        .music-visualizer .bar:nth-child(3)  { height: 30px; } .music-visualizer .bar:nth-child(4)  { height: 55px; }
        .music-visualizer .bar:nth-child(5)  { height: 25px; } .music-visualizer .bar:nth-child(6)  { height: 50px; }
        .music-visualizer .bar:nth-child(7)  { height: 35px; } .music-visualizer .bar:nth-child(8)  { height: 60px; }
        .music-visualizer .bar:nth-child(9)  { height: 40px; } .music-visualizer .bar:nth-child(10) { height: 28px; }
        .music-visualizer .bar:nth-child(11) { height: 52px; } .music-visualizer .bar:nth-child(12) { height: 38px; }
        @keyframes equalize { from { transform: scaleY(0.3); } to { transform: scaleY(1); } }
        .music-track-hint { font-size: 0.95rem; color: var(--text-muted); }
        .music-play-btn { width: 80px; height: 80px; border-radius: 50%; border: none; background: linear-gradient(135deg, var(--primary), var(--secondary)); color: white; font-size: 2rem; cursor: pointer; box-shadow: 0 8px 30px rgba(99,102,241,0.4); transition: all 0.2s; display: flex; align-items: center; justify-content: center; }
        .music-play-btn:hover { transform: scale(1.1); box-shadow: 0 12px 40px rgba(99,102,241,0.6); }
        .music-play-btn.playing { background: linear-gradient(135deg, var(--secondary), var(--primary)); }
        .music-progress-bar { width: 100%; height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; overflow: hidden; }
        .music-progress-fill { height: 100%; background: linear-gradient(90deg, var(--primary), var(--secondary)); border-radius: 3px; transition: width 0.25s linear; }
        .music-time { font-size: 0.8rem; color: var(--text-muted); }
      `}} />
    </div>
  );
};

const MusicSpyGame = () => {
  const { t } = useTranslation();
  return (
    <SpyRoom
      gameType="music"
      icon="🎵"
      badge={`🎵 ${t('music.badge')}`}
      surpriseHint={t('music.surpriseHint')}
      wordKeys={{ label: 'music.songLabel', none: 'music.noSong' }}
      renderCard={(card, { paused }) => <MusicCard card={card} paused={paused} />}
    />
  );
};

export default MusicSpyGame;
