import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Home from './pages/Home';
import SpyGameTemplate from './pages/SpyGameTemplate';
import MusicSpyGame from './pages/MusicSpyGame';
import NotFound from './pages/NotFound';
import LanguageToggle from './components/LanguageToggle';

// Brings along three.js, which nothing else needs
const PaintGame = lazy(() => import('./pages/PaintGame'));
const DrawGame = lazy(() => import('./pages/DrawGame'));

function App() {
  return (
    <Router>
      <div className="app-container">
        <LanguageToggle />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/spy" element={<SpyGameTemplate />} />
          <Route path="/spy-music" element={<MusicSpyGame />} />
          <Route path="/draw" element={<Suspense fallback={null}><DrawGame /></Suspense>} />
          {/* Test version: reachable by address only, not linked from the home page yet */}
          <Route path="/paint" element={<Suspense fallback={null}><PaintGame /></Suspense>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
