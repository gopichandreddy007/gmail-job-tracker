import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { DEMO } from './api.js';
import App from './App.jsx';
import './styles.css';

// The static live demo uses hash URLs so it works on any static host.
const Router = DEMO ? HashRouter : BrowserRouter;

createRoot(document.getElementById('root')).render(
  <Router>
    <App />
  </Router>,
);
