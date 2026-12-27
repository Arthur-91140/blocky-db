/** Reconnaît un pays derrière son nom français ou anglais, ou l'un de ses codes ISO. */

import type { Valeur } from '@blocky-db/graphiques';
import type { Langue } from '../etat/preferences.ts';
import type { Monde } from './contexte.ts';

/** Codes ISO 3166-1 : deux lettres, trois lettres, puis le numéro qu'emploient les contours. */
const CODES = `
  AFAFG004 ALALB008 DZDZA012 ASASM016 ADAND020 AOAGO024 AIAIA660 AQATA010 AGATG028 ARARG032 AMARM051 AWABW533 AUAUS036 ATAUT040 AZAZE031
  BSBHS044 BHBHR048 BDBGD050 BBBRB052 BYBLR112 BEBEL056 BZBLZ084 BJBEN204 BMBMU060 BTBTN064 BOBOL068 BABIH070 BWBWA072 BVBVT074 BRBRA076
  IOIOT086 BNBRN096 BGBGR100 BFBFA854 BIBDI108 KHKHM116 CMCMR120 CACAN124 CVCPV132 KYCYM136 CFCAF140 TDTCD148 CLCHL152 CNCHN156 CXCXR162
  CCCCK166 COCOL170 KMCOM174 CGCOG178 CDCOD180 CKCOK184 CRCRI188 CICIV384 HRHRV191 CUCUB192 CYCYP196 CZCZE203 DKDNK208 DJDJI262 DMDMA212
  DODOM214 ECECU218 EGEGY818 SVSLV222 GQGNQ226 ERERI232 EEEST233 ETETH231 FKFLK238 FOFRO234 FJFJI242 FIFIN246 FRFRA250 GFGUF254 PFPYF258
  TFATF260 GAGAB266 GMGMB270 GEGEO268 DEDEU276 GHGHA288 GIGIB292 GRGRC300 GLGRL304 GDGRD308 GPGLP312 GUGUM316 GTGTM320 GNGIN324 GWGNB624
  GYGUY328 HTHTI332 HMHMD334 VAVAT336 HNHND340 HKHKG344 HUHUN348 ISISL352 ININD356 IDIDN360 IRIRN364 IQIRQ368 IEIRL372 ILISR376 ITITA380
  JMJAM388 JPJPN392 JOJOR400 KZKAZ398 KEKEN404 KIKIR296 KPPRK408 KRKOR410 KWKWT414 KGKGZ417 LALAO418 LVLVA428 LBLBN422 LSLSO426 LRLBR430
  LYLBY434 LILIE438 LTLTU440 LULUX442 MOMAC446 MGMDG450 MWMWI454 MYMYS458 MVMDV462 MLMLI466 MTMLT470 MHMHL584 MQMTQ474 MRMRT478 MUMUS480
  YTMYT175 MXMEX484 FMFSM583 MDMDA498 MCMCO492 MNMNG496 MSMSR500 MAMAR504 MZMOZ508 MMMMR104 NANAM516 NRNRU520 NPNPL524 NLNLD528 NCNCL540
  NZNZL554 NINIC558 NENER562 NGNGA566 NUNIU570 NFNFK574 MPMNP580 MKMKD807 NONOR578 OMOMN512 PKPAK586 PWPLW585 PSPSE275 PAPAN591 PGPNG598
  PYPRY600 PEPER604 PHPHL608 PNPCN612 PLPOL616 PTPRT620 PRPRI630 QAQAT634 REREU638 ROROU642 RURUS643 RWRWA646 SHSHN654 KNKNA659 LCLCA662
  PMSPM666 VCVCT670 WSWSM882 SMSMR674 STSTP678 SASAU682 SNSEN686 SCSYC690 SLSLE694 SGSGP702 SKSVK703 SISVN705 SBSLB090 SOSOM706 ZAZAF710
  GSSGS239 ESESP724 LKLKA144 SDSDN729 SRSUR740 SJSJM744 SZSWZ748 SESWE752 CHCHE756 SYSYR760 TWTWN158 TJTJK762 TZTZA834 THTHA764 TLTLS626
  TGTGO768 TKTKL772 TOTON776 TTTTO780 TNTUN788 TRTUR792 TMTKM795 TCTCA796 TVTUV798 UGUGA800 UAUKR804 AEARE784 GBGBR826 USUSA840 UMUMI581
  UYURY858 UZUZB860 VUVUT548 VEVEN862 VNVNM704 VGVGB092 VIVIR850 WFWLF876 EHESH732 YEYEM887 ZMZMB894 ZWZWE716 AXALA248 BQBES535 CWCUW531
  GGGGY831 IMIMN833 JEJEY832 MEMNE499 BLBLM652 MFMAF663 RSSRB688 SXSXM534 SSSSD728`;

/** Noms courants que les dictionnaires du navigateur n'emploient pas. */
const AUSSI: Record<string, string> = {
  US: 'usa,u s a,etats unis d amerique,united states of america,amerique', GB: 'uk,u k,angleterre,england,great britain,grande bretagne,ecosse,scotland', RU: 'russian federation,federation de russie',
  CZ: 'republique tcheque,czech republic', KR: 'coree,coree du sud,south korea,korea,republic of korea', KP: 'coree du nord,north korea', NL: 'hollande,holland,the netherlands', CI: 'ivory coast',
  CD: 'rdc,drc,congo kinshasa,republique democratique du congo,democratic republic of the congo', CG: 'congo,congo brazzaville,republique du congo', MM: 'birmanie,burma', MK: 'macedoine,macedonia',
  TR: 'turkey,turquie', VN: 'viet nam', IR: 'iran', SY: 'syrie,syria', LA: 'laos', MD: 'moldavie,moldova', TZ: 'tanzanie,tanzania', BO: 'bolivie,bolivia', VE: 'venezuela', TW: 'taiwan',
  PS: 'palestine', SZ: 'swaziland,eswatini', CV: 'cap vert,cape verde', TL: 'timor oriental,east timor', BN: 'brunei', VA: 'vatican', AE: 'eau,uae,emirats arabes unis', CN: 'chine,china',
  HK: 'hong kong', MO: 'macao,macau',
};

/** Le Kosovo n'a pas de numéro officiel ; les contours le connaissent par son nom. */
const KOSOVO = 'Kosovo';

const simplifier = (nom: string) =>
  nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' et ').replace(/[^a-z0-9]+/g, ' ').replace(/^(?:the|la|le|les|l) /, '').trim();

/** Dictionnaire des noms vers le numéro du pays. Construit une fois, au premier besoin. */
let noms: Map<string, string> | null = null;
const deuxLettres = new Map<string, string>();

function construire(): Map<string, string> {
  const m = new Map<string, string>([['kosovo', KOSOVO], ['xk', KOSOVO], ['xkx', KOSOVO]]);
  const langues = ['fr', 'en'].map((l) => new Intl.DisplayNames(l, { type: 'region' }));
  for (const code of CODES.trim().split(/\s+/)) {
    const [deux, trois, numero] = [code.slice(0, 2), code.slice(2, 5), code.slice(5)];
    deuxLettres.set(numero, deux);
    for (const nom of [deux, trois, ...langues.map((l) => l.of(deux) ?? ''), ...(AUSSI[deux]?.split(',') ?? [])]) if (nom) m.set(simplifier(nom), numero);
    m.set(numero, numero);
  }
  return m;
}

export function trouverPays(v: Valeur): string | null {
  if (v === null || typeof v === 'boolean') return null;
  noms ??= construire();
  return noms.get(simplifier(typeof v === 'number' ? String(v).padStart(3, '0') : v)) ?? null;
}

export function nommerPays(id: string, langue: Langue): string {
  noms ??= construire();
  const code = deuxLettres.get(id);
  return code ? (new Intl.DisplayNames(langue, { type: 'region' }).of(code) ?? id) : id;
}

type Anneau = [number, number][];
interface Pays {
  id?: string;
  properties: { name: string };
  geometry: { type: 'Polygon'; coordinates: Anneau[] } | { type: 'MultiPolygon'; coordinates: Anneau[][] };
}

/** Un pays à cheval sur la ligne de changement de date serait tracé d'un bord à l'autre de la carte : on le prolonge à l'est. */
const derouler = (a: Anneau): Anneau => (a.some(([x], k) => k > 0 && Math.abs(x - a[k - 1]![0]) > 180) ? a.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : a);

export type Cadre = [ouest: number, nord: number, est: number, sud: number];
/** Étendue de chaque pays, territoires lointains exclus : la Guyane n'a pas à décentrer la France. */
const cadres = new Map<string, Cadre>();

function mesurer(polygones: Anneau[][]): Cadre {
  const boites = polygones.map((p): Cadre => [Math.min(...p[0]!.map((q) => q[0])), Math.max(...p[0]!.map((q) => q[1])), Math.max(...p[0]!.map((q) => q[0])), Math.min(...p[0]!.map((q) => q[1]))]);
  return boites.sort((a, b) => (b[2] - b[0]) * (b[1] - b[3]) - (a[2] - a[0]) * (a[1] - a[3]))[0]!;
}

/** Cadre qui contient ces pays. */
export function cadrer(ids: Iterable<string>): Cadre | null {
  const boites = [...ids].map((id) => cadres.get(id)).filter((b) => b !== undefined);
  return boites.length ? boites.reduce(([o, n, e, s], b) => [Math.min(o, b[0]), Math.max(n, b[1]), Math.max(e, b[2]), Math.min(s, b[3])]) : null;
}

let charge: Promise<object> | null = null;

/** Contours des pays, servis par le site. Celui de l'Antarctique prend de la place sans rien montrer. */
export function chargerLesContours(): Promise<object> {
  charge ??= (async () => {
    const [{ feature }, { default: monde }] = await Promise.all([import('topojson-client'), import('world-atlas/countries-50m.json')]);
    const lu = feature(monde as never, monde.objects.countries as never) as unknown as { features: Pays[] };
    return {
      type: 'FeatureCollection',
      features: lu.features.filter((f) => f.id !== '010').map((f) => {
        const id = f.id ?? f.properties.name;
        const polygones = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map((p) => p.map(derouler));
        cadres.set(id, mesurer(polygones));
        return { ...f, geometry: { type: 'MultiPolygon', coordinates: polygones }, properties: { ...f.properties, id } };
      }),
    };
  })();
  charge.catch(() => (charge = null));
  return charge;
}

export const mondeEn = (langue: Langue): Monde => ({ trouver: trouverPays, nommer: (id) => nommerPays(id, langue), cadrer });
