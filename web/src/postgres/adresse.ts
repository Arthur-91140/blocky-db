/** Lit une adresse `postgres://…`, telle que la donnent les hébergeurs. */

export interface AdressePg {
  hote: string;
  port: number;
  base: string;
  identifiant: string;
  motDePasse: string;
}

export function lireAdresse(texte: string): AdressePg | null {
  if (!/^postgres(?:ql)?:\/\//i.test(texte.trim())) return null;
  try {
    const u = new URL(texte.trim());
    const [identifiant, motDePasse, base] = [u.username, u.password, u.pathname.slice(1)].map(decodeURIComponent) as [string, string, string];
    if (!u.hostname) return null;
    // Sans précision, PostgreSQL ouvre la base du même nom que l'identifiant
    return { hote: decodeURIComponent(u.hostname), port: Number(u.port) || 5432, base: base || identifiant || 'postgres', identifiant: identifiant || 'postgres', motDePasse };
  } catch {
    return null;
  }
}
