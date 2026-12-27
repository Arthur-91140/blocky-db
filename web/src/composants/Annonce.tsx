/** Message bref en bas de l'écran. */

import { useCompte } from '../etat/compte.ts';

export function Annonce() {
  const annonce = useCompte((c) => c.annonce);
  if (!annonce) return null;
  const { texte, geste } = annonce;
  return (
    <p className="annonce" role="status">
      {texte}
      {geste && (
        <button
          type="button"
          className="lien"
          onClick={() => {
            useCompte.setState({ annonce: null });
            geste.faire();
          }}
        >
          {geste.texte}
        </button>
      )}
    </p>
  );
}
