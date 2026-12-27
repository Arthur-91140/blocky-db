// jsdom ne connaît pas les préférences du système
window.matchMedia ??= ((requete: string) => ({
  matches: false, media: requete, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  addListener: () => {}, removeListener: () => {},
})) as typeof window.matchMedia;
localStorage.setItem('langue', 'fr');
