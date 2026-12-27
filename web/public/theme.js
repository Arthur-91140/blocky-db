// Pose le thème avant le premier affichage, pour éviter un éclair blanc en thème sombre.
(function () {
  var choix = null;
  try {
    choix = localStorage.getItem('theme');
  } catch (e) {}
  var sombre = choix === 'sombre' || (choix !== 'clair' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = sombre ? 'sombre' : 'clair';
})();
