import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Home from './pages/Home';
import SpyGameTemplate from './pages/SpyGameTemplate';
import MusicSpyGame from './pages/MusicSpyGame';
import HuntGame from './pages/HuntGame';
import NotFound from './pages/NotFound';
import LanguageToggle from './components/LanguageToggle';

// Brings along three.js, which nothing else needs
const PaintGame = lazy(() => import('./pages/PaintGame'));
const ShootoutGame = lazy(() => import('./pages/ShootoutGame'));
const DrawGame = lazy(() => import('./pages/DrawGame'));
const SketchSpyGame = lazy(() => import('./pages/SketchSpyGame'));
const ActSpyGame = lazy(() => import('./pages/ActSpyGame'));

function App() {
  return (
    <Router>
      <div className="app-container">
        <LanguageToggle />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/spy" element={<SpyGameTemplate />} />
          <Route path="/spy-music" element={<MusicSpyGame />} />
          <Route path="/spy-sketch" element={<Suspense fallback={null}><SketchSpyGame /></Suspense>} />
          <Route path="/spy-act" element={<Suspense fallback={null}><ActSpyGame /></Suspense>} />
          <Route path="/hunt" element={<HuntGame />} />
          <Route path="/shootout" element={<Suspense fallback={null}><ShootoutGame /></Suspense>} />
          <Route path="/draw" element={<Suspense fallback={null}><DrawGame /></Suspense>} />
          <Route path="/paint" element={<Suspense fallback={null}><PaintGame /></Suspense>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
