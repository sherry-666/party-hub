import React, { useEffect, useState } from 'react';
import { Modal } from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import { Thumbnail } from './parts';
import { paintAlbum } from './album';

const MAX_NAMED_WINNERS = 3;

// `me` is addressed as "you"; without it everyone goes by their name.
const describeResult = (t, room, me = null) => {
  const ranking = [...room.players].sort((a, b) => b.score - a.score).map((p, _, all) => ({
    ...p,
    name: p.userId === me?.userId ? t('draw.you') : p.name,
    place: all.findIndex(other => other.score === p.score) + 1
  }));
  const winners = ranking.filter(p => p.place === 1);
  const runnerUp = ranking[winners.length];
  const { drawn } = room.result;
  if (winners.length > 1) {
    const heading = winners.length > MAX_NAMED_WINNERS || winners[0].score === 0
      ? t('draw.final.draw')
      : t('draw.final.shared', { names: winners.map(p => p.name).join(t('draw.listSeparator')) });
    return { ranking, heading, summary: t('draw.final.drawn', { drawn }) };
  }
  return {
    ranking,
    heading: t(winners[0].userId === me?.userId ? 'draw.final.iWon' : 'draw.final.won', { name: winners[0].name }),
    summary: runnerUp
      ? t('draw.final.ahead', { drawn, points: winners[0].score - runnerUp.score })
      : t('draw.final.drawn', { drawn })
  };
};

// Shows all drawings as one picture. Every browser can save a picture that is held
// down, including those inside chat apps, where neither sharing nor downloads work.
const Album = ({ drawings, room, onClose }) => {
  const { t } = useTranslation();
  const [album, setAlbum] = useState(null); // { url, file }
  useEffect(() => {
    let url = null;
    let isOpen = true;
    const { heading, summary } = describeResult(t, room);
    paintAlbum({ title: t('draw.title'), heading, summary, drawings, byline: name => t('draw.final.by', { name }) }).then(blob => {
      if (!isOpen) return;
      url = URL.createObjectURL(blob);
      setAlbum({ url, file: new File([blob], 'draw-and-guess.png', { type: blob.type }) });
    });
    return () => {
      isOpen = false;
      if (url) URL.revokeObjectURL(url);
    };
    // What it shows no longer changes once the game is over
  }, []);

  const canShare = album && navigator.canShare?.({ files: [album.file] });
  return (
    <Modal>
      <div className="draw-album">
        {album ? <img src={album.url} alt={t('draw.final.albumAlt')} /> : <p>{t('draw.final.painting')}</p>}
        <small>{t('draw.final.holdToSave')}</small>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.back')}</button>
        {canShare
          ? <button type="button" className="btn btn-primary" onClick={() => navigator.share({ files: [album.file] }).catch(() => {})}>{t('draw.final.share')}</button>
          : <a className={`btn btn-primary ${album ? '' : 'disabled'}`} href={album?.url} download={album?.file.name}>{t('draw.final.download')}</a>}
      </div>
    </Modal>
  );
};

const Final = ({ room, me, gallery, send, onLeave }) => {
  const { t } = useTranslation();
  const [isAlbumOpen, setIsAlbumOpen] = useState(false);
  const { ranking, heading, summary } = describeResult(t, room, me);
  const { votes, myFavourite } = room.result;

  return (
    <div className="draw-screen draw-final">
      <button type="button" className="draw-close floating" aria-label={t('draw.leave.confirm')} onClick={onLeave}>✕</button>
      <div className="draw-final-heading">
        <h1 className="draw-title">{heading}</h1>
        <span>{summary}</span>
      </div>
      <div className="draw-final-body">
        <ol className="draw-ranking" style={{ '--rows': Math.ceil(ranking.length / 2) }}>
          {ranking.map(p => (
            <li key={p.userId} className={p.place === 1 ? 'first' : ''}><b>{p.place}</b><span>{p.name}</span><strong>{p.score}</strong></li>
          ))}
        </ol>
        {gallery.length > 0 && (
          <>
            <div className="draw-gallery-heading"><h2>{t('draw.final.favourite')}</h2><small>{t('draw.final.count', { count: gallery.length })}</small></div>
            <div className="draw-gallery">
              {gallery.map(({ word, drawerName, strokes }, i) => (
                <button
                  key={i} type="button" aria-pressed={myFavourite === i} aria-label={`${word}, ${t('draw.final.by', { name: drawerName })}`}
                  onClick={() => send('favourite', { index: myFavourite === i ? null : i })}
                >
                  <Thumbnail strokes={strokes} />
                  <span><span>{word}</span>{votes[i] > 0 && <em>{t('draw.final.votes', { count: votes[i] })}</em>}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="draw-final-actions">
        <button type="button" className="draw-outline-button" disabled={gallery.length === 0} onClick={() => setIsAlbumOpen(true)}>{t('draw.final.save')}</button>
        {me.isHost
          ? <button type="button" className="draw-main-button" onClick={() => send('again')}>{t('draw.final.again')}</button>
          : <div className="draw-next">{t('draw.final.waitForHost')}</div>}
      </div>
      {isAlbumOpen && <Album drawings={gallery} room={room} onClose={() => setIsAlbumOpen(false)} />}
    </div>
  );
};

export default Final;
