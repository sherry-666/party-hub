import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import SpyRoom, { Modal } from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import wordsData from '../assets/spy/words_comprehensive.json';

const COVER_HEIGHT = 150;
const categoriesByLanguage = (lang) => wordsData.categories.filter(c => c.language === lang);

const WordCard = ({ card }) => {
  const { t } = useTranslation();
  const text = { BLIND_SPY: t('spy.game.blindSpy'), BLANK: t('spy.game.whiteboardWord') }[card.type] || card.word;
  return (
    <div className="word-reveal-section glass-card">
      <div className="secret-word">{text}</div>
      {/* Falls back over the word as soon as it is released */}
      <motion.div
        className="scratch-card-cover"
        drag="y"
        dragConstraints={{ top: -COVER_HEIGHT, bottom: 0 }}
        dragElastic={0}
        dragMomentum={false}
        dragSnapToOrigin
      >
        {t('spy.game.scratchHint')}
      </motion.div>

      <style dangerouslySetInnerHTML={{ __html: `
        .word-reveal-section {
          position: relative;
          height: ${COVER_HEIGHT}px;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .secret-word { font-size: 2em; font-weight: bold; text-align: center; padding: 0 15px; }
        .scratch-card-cover {
          position: absolute;
          inset: 0;
          z-index: 10;
          display: flex;
          align-items: center;
          justify-content: center;
          background: linear-gradient(135deg, #4f46e5, #ec4899);
          color: #fff;
          font-weight: bold;
          cursor: grab;
          user-select: none;
          -webkit-user-select: none;
        }
      `}} />
    </div>
  );
};

const WordbankSettings = ({ settings, onChange }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const { wordbankLanguage, selectedCategories } = settings;
  const categories = categoriesByLanguage(wordbankLanguage);
  const counts = { selected: selectedCategories.length, total: categories.length };

  const toggleCategory = (name, isSelected) => {
    const selection = isSelected ? [...selectedCategories, name] : selectedCategories.filter(c => c !== name);
    if (selection.length > 0) onChange({ selectedCategories: selection }); // Prevent deselecting all
  };

  const languageButton = (language, label) => (
    <button
      type="button"
      className={`btn ${wordbankLanguage === language ? 'btn-primary' : 'btn-secondary'}`}
      style={{ flex: 1, padding: '8px 12px', fontSize: '0.9em' }}
      onClick={() => {
        if (language === wordbankLanguage) return;
        onChange({ wordbankLanguage: language, selectedCategories: categoriesByLanguage(language).filter(c => !c.adult).map(c => c.name) });
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <button className="btn btn-secondary btn-sm" onClick={() => setIsOpen(true)} style={{ width: '100%', marginTop: '18px' }}>
        {t('spy.waiting.wordbankButton', counts)}
      </button>

      {/* In a portal: the animated settings card would otherwise contain the fixed overlay */}
      {createPortal(
        <AnimatePresence>
          {isOpen && (
            <Modal style={{ maxHeight: '80vh' }}>
              <h3>{t('spy.wordbank.title', counts)}</h3>
              <p style={{ fontSize: '0.9em' }}>{t('spy.wordbank.instruction')}</p>

              <div>
                <div style={{ fontSize: '0.85em', color: 'rgba(255,255,255,0.6)', marginBottom: '8px', fontWeight: 600 }}>
                  {t('spy.wordbank.languageLabel')}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {languageButton('zh', t('spy.wordbank.languageZh'))}
                  {languageButton('en', t('spy.wordbank.languageEn'))}
                </div>
              </div>

              <div className="category-list" style={{ flex: 1, minHeight: 0, overflowY: 'auto', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '10px' }}>
                {categories.map(cat => (
                  <label key={cat.name} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(255,255,255,0.05)', padding: '12px', borderRadius: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={selectedCategories.includes(cat.name)}
                      onChange={(e) => toggleCategory(cat.name, e.target.checked)}
                      style={{ width: '18px', height: '18px', flexShrink: 0, accentColor: '#4f46e5' }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: '600', fontSize: '1.05em' }}>{cat.name} <span style={{ fontSize: '0.8em', color: 'rgba(255,255,255,0.5)', fontWeight: 'normal' }}>{t('spy.wordbank.groupCount', { count: cat.words.length })}</span></div>
                      <div style={{ fontSize: '0.8em', color: 'rgba(255,255,255,0.6)', marginTop: '4px' }}>{cat.description}</div>
                    </div>
                  </label>
                ))}
              </div>

              <button className="btn btn-primary" onClick={() => setIsOpen(false)}>{t('spy.wordbank.done')}</button>
            </Modal>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

const SpyGameTemplate = () => {
  const { t, lang } = useTranslation();
  return (
    <SpyRoom
      gameType="word"
      hostSettings={{ wordbankLanguage: lang }}
      surpriseHint={t('spy.waiting.surpriseHint')}
      wordKeys={{ label: 'spy.over.wordLabel', none: 'spy.over.noWord' }}
      renderCard={(card) => <WordCard card={card} />}
      renderSettings={(settings, onChange) => <WordbankSettings settings={settings} onChange={onChange} />}
    />
  );
};

export default SpyGameTemplate;
