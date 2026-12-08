import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppProvider } from './lib/store';
import { EvaluatePage } from './pages/EvaluatePage';
import { LibraryPage } from './pages/LibraryPage';
import { PlaygroundPage } from './pages/PlaygroundPage';
import { StudyPage } from './pages/StudyPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<StudyPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="playground" element={<PlaygroundPage />} />
            <Route path="evaluate" element={<EvaluatePage />} />
            <Route path="*" element={<StudyPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
    </ErrorBoundary>
  </StrictMode>,
);
