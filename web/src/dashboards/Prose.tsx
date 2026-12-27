/** Texte d'une tuile : titres, listes, gras et liens, sans jamais y laisser passer de HTML. */

import type { ReactNode } from 'react';

/** Gras, italique, code et liens dans une ligne. */
function enLigne(texte: string): ReactNode[] {
  const morceaux: ReactNode[] = [];
  const motif = /\*\*(.+?)\*\*|(?<![\w*])\*([^*\s][^*]*)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let fin = 0;
  for (const m of texte.matchAll(motif)) {
    morceaux.push(texte.slice(fin, m.index));
    const cle = m.index;
    if (m[1]) morceaux.push(<strong key={cle}>{m[1]}</strong>);
    else if (m[2]) morceaux.push(<em key={cle}>{m[2]}</em>);
    else if (m[3]) morceaux.push(<code key={cle}>{m[3]}</code>);
    else morceaux.push(<a key={cle} href={m[5]} target="_blank" rel="noreferrer noopener">{m[4]}</a>);
    fin = m.index + m[0].length;
  }
  return [...morceaux, texte.slice(fin)];
}

export function Prose({ texte }: { texte: string }) {
  const blocs = texte.replace(/\r\n/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="prose">
      {blocs.map((b, k) => {
        const lignes = b.split('\n');
        const titre = /^(#{1,3})\s+(.+)$/.exec(lignes[0]!);
        if (titre && lignes.length === 1) return titre[1]!.length === 1 ? <h3 key={k}>{enLigne(titre[2]!)}</h3> : <h4 key={k}>{enLigne(titre[2]!)}</h4>;
        if (lignes.every((l) => /^[-*]\s+/.test(l))) return <ul key={k}>{lignes.map((l, n) => <li key={n}>{enLigne(l.replace(/^[-*]\s+/, ''))}</li>)}</ul>;
        return <p key={k}>{lignes.flatMap((l, n) => (n ? [<br key={`b${n}`} />, ...enLigne(l)] : enLigne(l)))}</p>;
      })}
    </div>
  );
}
