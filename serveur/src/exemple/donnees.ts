/**
 * Contenu de la base d'exemple.
 * Jeux, studios et années sont réels. Joueurs, parties, succès et prix sont inventés.
 */

/** Genre : [français, anglais]. */
export const GENRES = {
  action: ['Action', 'Action'],
  aventure: ['Aventure', 'Adventure'],
  plateforme: ['Plateforme', 'Platformer'],
  reflexion: ['Réflexion', 'Puzzle'],
  strategie: ['Stratégie', 'Strategy'],
  gestion: ['Gestion', 'Management'],
  role: ['Jeu de rôle', 'Role-playing'],
  roguelike: ['Roguelike', 'Roguelike'],
  simulation: ['Simulation', 'Simulation'],
  tir: ['Tir', 'Shooter'],
  course: ['Course', 'Racing'],
  survie: ['Survie', 'Survival'],
  construction: ['Construction', 'Sandbox'],
  rythme: ['Rythme', 'Rhythm'],
} as const satisfies Record<string, readonly [string, string]>;

export type Genre = keyof typeof GENRES;

/** Pays : [français, anglais]. */
export const PAYS = {
  us: ['États-Unis', 'United States'],
  ca: ['Canada', 'Canada'],
  fr: ['France', 'France'],
  be: ['Belgique', 'Belgium'],
  ch: ['Suisse', 'Switzerland'],
  uk: ['Royaume-Uni', 'United Kingdom'],
  se: ['Suède', 'Sweden'],
  dk: ['Danemark', 'Denmark'],
  fi: ['Finlande', 'Finland'],
  pl: ['Pologne', 'Poland'],
  cz: ['Tchéquie', 'Czechia'],
  at: ['Autriche', 'Austria'],
  jp: ['Japon', 'Japan'],
  au: ['Australie', 'Australia'],
  ee: ['Estonie', 'Estonia'],
  es: ['Espagne', 'Spain'],
  de: ['Allemagne', 'Germany'],
} as const satisfies Record<string, readonly [string, string]>;

export type Pays = keyof typeof PAYS;

/** [studio, pays, année de fondation ou null, jeux : [titre, année, genre, prix, a un score]]. */
export const STUDIOS: readonly [string, Pays, number | null, readonly [string, number, Genre, number, boolean][]][] = [
  ['Valve', 'us', 1996, [['Half-Life 2', 2004, 'tir', 9.75, false], ['Portal', 2007, 'reflexion', 9.75, false], ['Portal 2', 2011, 'reflexion', 9.75, false], ['Left 4 Dead 2', 2009, 'tir', 9.75, true]]],
  ['Supergiant Games', 'us', 2009, [['Bastion', 2011, 'action', 14.99, true], ['Transistor', 2014, 'role', 19.99, false], ['Hades', 2020, 'roguelike', 24.5, true]]],
  ['Team Cherry', 'au', 2014, [['Hollow Knight', 2017, 'plateforme', 14.79, false], ['Hollow Knight: Silksong', 2025, 'plateforme', 19.5, false]]],
  ['ConcernedApe', 'us', null, [['Stardew Valley', 2016, 'gestion', 13.99, false]]],
  ['Wube Software', 'cz', null, [['Factorio', 2020, 'gestion', 32, false]]],
  ['Re-Logic', 'us', 2011, [['Terraria', 2011, 'construction', 9.75, false]]],
  ['Mega Crit', 'us', null, [['Slay the Spire', 2019, 'roguelike', 22.99, true]]],
  ['Mobius Digital', 'us', 2013, [['Outer Wilds', 2019, 'aventure', 20.99, false]]],
  ['ZA/UM', 'ee', null, [['Disco Elysium', 2019, 'role', 39.99, false]]],
  ['Maddy Makes Games', 'ca', null, [['Celeste', 2018, 'plateforme', 19.5, true]]],
  ['FromSoftware', 'jp', 1986, [['Dark Souls', 2011, 'role', 39.99, false], ['Bloodborne', 2015, 'role', 19.99, false], ['Sekiro', 2019, 'action', 59.99, false], ['Elden Ring', 2022, 'role', 59.99, false]]],
  ['CD Projekt Red', 'pl', 2002, [['The Witcher 3', 2015, 'role', 29.99, false], ['Cyberpunk 2077', 2020, 'role', 59.99, false]]],
  ['Larian Studios', 'be', 1996, [['Divinity: Original Sin II', 2017, 'role', 44.99, false], ["Baldur's Gate 3", 2023, 'role', 59.99, false]]],
  ['Klei Entertainment', 'ca', 2005, [['Mark of the Ninja', 2012, 'action', 14.99, true], ["Don't Starve", 2013, 'survie', 9.75, true], ['Oxygen Not Included', 2019, 'gestion', 22.99, false]]],
  ['Motion Twin', 'fr', 2001, [['Dead Cells', 2018, 'roguelike', 24.99, true]]],
  ['Arkane Studios', 'fr', 1999, [['Dishonored', 2012, 'action', 9.99, false], ['Dishonored 2', 2016, 'action', 29.99, false], ['Prey', 2017, 'tir', 29.99, false]]],
  ['Dontnod', 'fr', 2008, [['Life is Strange', 2015, 'aventure', 19.99, false]]],
  ['Asobo Studio', 'fr', 2002, [['A Plague Tale: Innocence', 2019, 'aventure', 39.99, false], ['Microsoft Flight Simulator', 2020, 'simulation', 69.99, false]]],
  ['Sandfall Interactive', 'fr', 2020, [['Clair Obscur: Expedition 33', 2025, 'role', 49.99, false]]],
  ['Ubisoft Montpellier', 'fr', 1994, [['Rayman Legends', 2013, 'plateforme', 19.99, true]]],
  ['Mojang Studios', 'se', 2009, [['Minecraft', 2011, 'construction', 23.95, false]]],
  ['Playdead', 'dk', 2006, [['Limbo', 2010, 'reflexion', 9.75, false], ['Inside', 2016, 'reflexion', 19.5, false]]],
  ['Moon Studios', 'at', 2010, [['Ori and the Blind Forest', 2015, 'plateforme', 19.99, false], ['Ori and the Will of the Wisps', 2020, 'plateforme', 29.99, false]]],
  ['Campo Santo', 'us', 2013, [['Firewatch', 2016, 'aventure', 19.5, false]]],
  ['Toby Fox', 'us', null, [['Undertale', 2015, 'role', 9.75, false]]],
  ['Lucas Pope', 'us', null, [['Papers, Please', 2013, 'simulation', 8.99, true], ['Return of the Obra Dinn', 2018, 'reflexion', 16.79, false]]],
  ['Subset Games', 'us', null, [['FTL: Faster Than Light', 2012, 'roguelike', 9.75, true], ['Into the Breach', 2018, 'strategie', 14.99, true]]],
  ['Firaxis Games', 'us', 1996, [['Civilization V', 2010, 'strategie', 29.99, true], ['Civilization VI', 2016, 'strategie', 59.99, true], ['XCOM 2', 2016, 'strategie', 49.99, false]]],
  ['Blizzard Entertainment', 'us', 1991, [['StarCraft II', 2010, 'strategie', 0, true], ['Diablo III', 2012, 'role', 19.99, false], ['Overwatch', 2016, 'tir', 0, true]]],
  ['Naughty Dog', 'us', 1984, [['The Last of Us', 2013, 'aventure', 39.99, false], ['Uncharted 4', 2016, 'aventure', 39.99, false]]],
  ['Bethesda Game Studios', 'us', 2001, [['Skyrim', 2011, 'role', 39.99, false], ['Fallout 4', 2015, 'role', 19.99, false]]],
  ['Obsidian Entertainment', 'us', 2003, [['Fallout: New Vegas', 2010, 'role', 9.99, false], ['Pillars of Eternity', 2015, 'role', 29.99, false]]],
  ['Atlus', 'jp', 1986, [['Persona 5', 2016, 'role', 59.99, false]]],
  ['Studio MDHR', 'ca', null, [['Cuphead', 2017, 'action', 19.99, true]]],
  ['Hempuli', 'fi', null, [['Baba Is You', 2019, 'reflexion', 12.99, false]]],
  ['Remedy', 'fi', 1995, [['Control', 2019, 'action', 39.99, false], ['Alan Wake 2', 2023, 'aventure', 49.99, false]]],
  ['Innersloth', 'us', 2015, [['Among Us', 2018, 'reflexion', 3.99, true]]],
  ['Psyonix', 'us', null, [['Rocket League', 2015, 'course', 0, true]]],
  ['Playground Games', 'uk', 2010, [['Forza Horizon 5', 2021, 'course', 69.99, true]]],
  ['Harmonix', 'us', 1995, [['Rock Band 4', 2015, 'rythme', 29.99, true]]],
];

export const ADJECTIFS = [
  'petit', 'grand', 'vieux', 'brave', 'calme', 'rapide', 'discret', 'joyeux', 'curieux', 'rusé', 'rouge', 'bleu', 'gris', 'doré',
] as const;
export const ANIMAUX = [
  'renard', 'blaireau', 'héron', 'loup', 'castor', 'corbeau', 'lynx', 'merle', 'ours', 'poulpe', 'requin', 'tapir', 'panda', 'furet', 'hibou',
] as const;
export const ADJECTIVES = [
  'small', 'big', 'old', 'brave', 'quiet', 'quick', 'sly', 'jolly', 'curious', 'clever', 'red', 'blue', 'grey', 'golden',
] as const;
export const ANIMALS = [
  'fox', 'badger', 'heron', 'wolf', 'beaver', 'raven', 'lynx', 'robin', 'bear', 'octopus', 'shark', 'tapir', 'panda', 'ferret', 'owl',
] as const;

/** Succès communs à tous les jeux : [français, anglais, points, rareté de 0 (tout le monde) à 1 (presque personne)]. */
export const SUCCES: readonly [string, string, number, number][] = [
  ['Premiers pas', 'First steps', 5, 0.05],
  ['Première victoire', 'First win', 10, 0.2],
  ['Une heure de jeu', 'One hour in', 5, 0.1],
  ['Dix heures de jeu', 'Ten hours in', 15, 0.45],
  ['Jusqu’au bout de la nuit', 'Up all night', 20, 0.6],
  ['Collectionneur', 'Collector', 25, 0.7],
  ['Sans une égratignure', 'Not a scratch', 50, 0.9],
  ['En famille', 'With family', 10, 0.55],
  ['Record personnel', 'Personal best', 20, 0.4],
  ['Explorateur', 'Explorer', 15, 0.5],
  ['Mode difficile', 'Hard mode', 40, 0.8],
  ['Terminé', 'Finished', 30, 0.65],
  ['Tout, absolument tout', 'Everything', 100, 0.96],
  ['Retour en arrière', 'Second thoughts', 10, 0.35],
];
