import './roadmap.css';

// The sketch reads its fixture and browser saves at module initialization.
// Never evaluate its module graph in the installed workspace.
if (location.pathname === '/roadmap' || location.pathname === '/roadmap/' || location.pathname === '/paired-roadmap') {
  void import('./library/index.ts');
} else {
  void import('./prototype/index.ts');
}
