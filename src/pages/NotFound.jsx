import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../contexts/LanguageContext';

const NotFound = () => {
  const { t } = useTranslation();
  return (
    <main style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '20px', padding: '20px', textAlign: 'center' }}>
      <div style={{ fontSize: '4rem' }}>🧭</div>
      <h2>{t('notFound.heading')}</h2>
      <Link to="/" className="btn btn-primary" style={{ textDecoration: 'none' }}>{t('notFound.home')}</Link>
    </main>
  );
};

export default NotFound;
