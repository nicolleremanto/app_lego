# Vu du ciel, en briques

Une capture Google Maps en vue satellite devient une maquette 3D en briques LEGO®, avec la référence de chaque pièce.

*[English below](#english)*

1. Déposez ou collez une capture (vue satellite, strictement du dessus).
2. Cadrez la zone et choisissez la taille : 32, 48, 64 ou 96 tenons de côté.
3. Tournez autour de la maquette, montez-la étage par étage, corrigez ce que l'analyse a manqué.
4. Exportez la liste : BrickLink (XML), Rebrickable (CSV), tableur (CSV) ou modèle LDraw pour BrickLink Studio.

Tout se passe dans le navigateur : aucune image n'est envoyée à un serveur.

## Ce que garantit la liste de pièces

- Une pièce n'est proposée dans une couleur que si LEGO lui a donné un numéro d'élément **et** qu'elle figure dans au moins une boîte sortie depuis 2015 (base Rebrickable, septembre 2026).
- Chaque maquette est contrôlée : aucune collision, aucune pièce sans appui jusqu'à la plaque de base.
- Les numéros BrickLink qui diffèrent de ceux de Rebrickable sont convertis (`3070b` devient `3070`, `59900` devient `4589b`).

La disponibilité et le prix du moment ne sont pas vérifiés.

## Limites

- **Les hauteurs sont estimées.** Une vue du dessus ne les contient pas. Elles viennent de la longueur des ombres, en supposant un soleil à 45°, ou à défaut de la taille du bâtiment. Le curseur « Relief » et l'outil « Corriger » permettent d'ajuster.
- **Les façades sont inventées** : leur couleur est choisie pour s'accorder au toit.
- Bâtiments et routes sont repérés par un petit réseau de neurones ; l'eau par ce réseau puis par sa couleur ; herbe et arbres par leur couleur et leur texture. Les libellés de Google Maps gênent l'analyse.
- **Ce que l'analyse manque souvent** : les étangs et canaux presque noirs (même couleur qu'une rue à l'ombre), les bois sans feuilles, les grues et les navires. L'outil « Corriger » sert à cela.

## Développement

```bash
npm install
```
```bash
npm run dev
```
```bash
npm test
```

| Dossier | Rôle |
|---|---|
| `src/engine/analyze.ts` | image → classe, couleur et hauteur de chaque tenon |
| `src/engine/build.ts` | tenons → briques, puis contrôle de montage |
| `src/engine/export.ts` | formats d'export |
| `src/viewer.ts` | rendu 3D |
| `scripts/build_catalog.py` | régénère le catalogue depuis les fichiers Rebrickable |
| `ml/` | entraînement du modèle de repérage |

Le site se déploie sur GitHub Pages à chaque push sur `main` (Settings → Pages → Source : **GitHub Actions**).

## English

Turn a Google Maps satellite screenshot into a 3D LEGO® brick model with a real parts list. It runs entirely in the browser; the interface is in French and English. Heights are estimated from shadows, since a view from above does not contain them.

## Crédits

Voir [NOTICE.md](NOTICE.md). LEGO® est une marque du groupe LEGO, qui ne parraine ni n'approuve ce projet.
