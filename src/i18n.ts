const fr = {
  title: 'Vu du ciel, en briques',
  lead: 'Déposez une capture Google Maps en vue satellite. Vous obtenez la maquette 3D et la liste des pièces à commander.',
  drop: 'Déposez votre capture ici', browse: 'Choisir une image', paste: 'ou collez-la avec Ctrl+V',
  try: 'Ou essayez avec une vue d’exemple', private: 'L’image reste sur votre appareil : tout le calcul se fait dans le navigateur.',
  tips: 'Pour un bon résultat', tip1: 'Vue satellite strictement du dessus, sans inclinaison 3D.', tip2: 'Masquez les libellés dans Calques › Plus.', tip3: 'Cadrez un quartier de 150 à 500 m de large.',
  cropTitle: 'Cadrez la zone à construire', cropHelp: 'Glissez le carré (ou utilisez les flèches du clavier) pour éviter les menus de Google Maps.', cropSize: 'Taille du cadre',
  board: 'Taille de la maquette', go: 'Construire', back: 'Changer d’image',
  working: 'Repérage des bâtiments et des routes…', first: 'Au premier lancement, le modèle d’analyse se télécharge (environ 10 Mo).',
  relief: 'Relief', trees: 'Arbres', windows: 'Fenêtres', layers: 'Étage de montage', all: 'complet',
  pieces: 'pièces', refs: 'références', side: 'de côté', tall: 'de haut', home: 'Vue 3D', above: 'Vue du dessus', photo: 'Image PNG',
  fix: 'Corriger', fixHelp: 'L’analyse se trompe parfois. Peignez les tenons à corriger, ou touchez un bâtiment pour régler sa hauteur. Au clavier : flèches puis Espace.',
  building: 'Bâtiment', road: 'Route', water: 'Eau', grass: 'Herbe', tree: 'Arbre', ground: 'Sol', select: 'Sélection',
  height: 'Hauteur', roof: 'Toit', reset: 'Tout réinitialiser', none: 'Touchez un bâtiment pour le sélectionner.',
  list: 'Liste des pièces', listHelp: 'Chaque référence existe réellement dans cette couleur : elle figure dans au moins une boîte LEGO sortie depuis 2015.',
  qty: 'Qté', part: 'Pièce', design: 'Réf. pièce', element: 'Réf. élément LEGO', color: 'Couleur', bl: 'BrickLink',
  csv: 'Tableur CSV', xml: 'BrickLink XML', reb: 'Rebrickable CSV', ldr: 'Modèle LDraw',
  ok: 'Montable : aucune pièce en l’air, aucune collision.', bad: 'Attention, contrôle de montage en échec :',
  heights: 'Une vue du dessus ne contient pas les hauteurs. Elles sont estimées d’après les ombres, puis accentuées pour rester lisibles.', noshadow: 'Aucune ombre exploitable ici : les hauteurs sont estimées d’après la taille des bâtiments.',
  notImage: 'Ce fichier n’est pas une image lisible. Essayez un PNG ou un JPEG.', small: 'Image trop petite : il faut au moins 200 pixels de côté.',
  empty: 'Rien de reconnaissable sur cette image : ni bâtiment, ni route, ni eau, ni arbre. Est-ce bien une vue satellite ?',
  failed: 'L’analyse a échoué. Vérifiez votre connexion puis réessayez.', nogl: 'La 3D (WebGL) est désactivée sur ce navigateur. La liste des pièces reste disponible.',
  legal: 'Projet indépendant. LEGO® est une marque du groupe LEGO, qui ne parraine ni n’approuve ce site. Google Maps est une marque de Google. Vos captures restent soumises aux conditions de Google Maps.',
  credits: 'Exemples et modèle d’analyse : SpaceNet, CC BY-SA 4.0. Références de pièces : Rebrickable.', copy: 'Références de la pièce',
};
const en: typeof fr = {
  title: 'Seen from above, in bricks',
  lead: 'Drop a Google Maps satellite screenshot. You get the 3D model and the list of parts to order.',
  drop: 'Drop your screenshot here', browse: 'Choose a picture', paste: 'or paste it with Ctrl+V',
  try: 'Or try a sample view', private: 'The picture stays on your device: everything is computed in the browser.',
  tips: 'For a good result', tip1: 'Satellite view straight from above, no 3D tilt.', tip2: 'Hide the labels in Layers › More.', tip3: 'Frame an area 150 to 500 m wide.',
  cropTitle: 'Frame the area to build', cropHelp: 'Drag the square (or use the arrow keys) to leave out the Google Maps menus.', cropSize: 'Frame size',
  board: 'Model size', go: 'Build', back: 'Change picture',
  working: 'Finding buildings and roads…', first: 'The first run downloads the analysis model (about 10 MB).',
  relief: 'Relief', trees: 'Trees', windows: 'Windows', layers: 'Building layer', all: 'complete',
  pieces: 'pieces', refs: 'references', side: 'per side', tall: 'tall', home: '3D view', above: 'Top view', photo: 'PNG picture',
  fix: 'Correct', fixHelp: 'The analysis is sometimes wrong. Paint the studs to correct, or tap a building to set its height. Keyboard: arrows, then Space.',
  building: 'Building', road: 'Road', water: 'Water', grass: 'Grass', tree: 'Tree', ground: 'Ground', select: 'Select',
  height: 'Height', roof: 'Roof', reset: 'Reset everything', none: 'Tap a building to select it.',
  list: 'Parts list', listHelp: 'Every reference really exists in that colour: it is in at least one LEGO set released since 2015.',
  qty: 'Qty', part: 'Part', design: 'Part no.', element: 'LEGO element ID', color: 'Colour', bl: 'BrickLink',
  csv: 'CSV spreadsheet', xml: 'BrickLink XML', reb: 'Rebrickable CSV', ldr: 'LDraw model',
  ok: 'Buildable: no floating piece, no collision.', bad: 'Warning, the buildability check failed:',
  heights: 'A view from above holds no heights. They are estimated from the shadows, then exaggerated to stay readable.', noshadow: 'No usable shadow here: heights are estimated from the size of the buildings.',
  notImage: 'This file is not a readable picture. Try a PNG or a JPEG.', small: 'Picture too small: at least 200 pixels per side are needed.',
  empty: 'Nothing recognisable in this picture: no building, road, water or tree. Is it a satellite view?',
  failed: 'The analysis failed. Check your connection and try again.', nogl: '3D (WebGL) is disabled in this browser. The parts list is still available.',
  legal: 'Independent project. LEGO® is a trademark of the LEGO Group, which does not sponsor or endorse this site. Google Maps is a trademark of Google. Your screenshots remain subject to the Google Maps terms.',
  credits: 'Samples and analysis model: SpaceNet, CC BY-SA 4.0. Part references: Rebrickable.', copy: 'Part references',
};
export type Key = keyof typeof fr;
let saved: string | null = null;
try { saved = localStorage.getItem('lang'); } catch { /* private mode */ }
export let lang = (saved ?? navigator.language).startsWith('fr') ? 'fr' : 'en';
export const t = (k: Key) => (lang === 'fr' ? fr : en)[k];
export const num = (v: number) => v.toLocaleString(lang);
export function apply() {
  document.documentElement.lang = lang;
  document.title = t('title');
  for (const e of document.querySelectorAll<HTMLElement>('[data-t]')) e.textContent = t(e.dataset.t as Key);
}
export function toggle() {
  lang = lang === 'fr' ? 'en' : 'fr';
  try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
  apply();
}
