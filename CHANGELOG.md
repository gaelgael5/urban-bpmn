# Journal des changements

Versionnage sémantique. Le paquet est publié sur PyPI
(`pip install urban-bpmn==x.y.z`) à chaque étiquette `vx.y.z`.

## 0.5.4 — 19 décembre 2026

- **Libellés des activités** (tâches, sous-processus repliés, activités
  appelées). bpmn-js centre le libellé sur toute la forme : à partir de
  trois lignes, il passe sous l'icône du type de tâche (utilisateur,
  service, manuelle…), et un libellé trop long sort du cadre. Il est
  maintenant placé ainsi, la première solution qui tient dans le cadre
  l'emporte :
  1. à la place que lui donne bpmn-js, quand elle évite l'icône ;
  2. descendu juste assez pour passer sous l'icône ;
  3. sinon, les lignes à côté de l'icône commencent après elle, les
     autres gardent toute la largeur ;
  4. sinon, la même chose en plus petit, pixel par pixel, jusqu'à 9 px ;
  5. à 9 px, le libellé s'arrête au bord du cadre par « … » ; le survol
     de l'activité montre le libellé entier (`<title>` SVG, présent aussi
     dans l'export SVG).

  Même rendu dans l'éditeur, en lecture seule et dans les exports SVG et
  PNG. Seul le dessin change : ni le XML, ni la taille des formes, ni le
  texte du libellé. Les marqueurs du bas (boucle, multi-instance, « + »)
  ne sont pas évités, comme avant.

## 0.5.3 — 19 décembre 2026

- **Collaboration** : quand rien n'est sélectionné, le panneau de propriétés
  affiche sous « Diagramme » la référence du processus de chaque participant
  (« Processus « nom » : CLÉ (type) »), en lecture seule. Le processus n'est
  pas une forme du dessin : un processus rattaché par l'hôte paraissait non
  rattaché.

## 0.5.1 — 19 décembre 2026

- Les **tags** de l'hôte rangés dans `bpmn:extensionElements` sous la forme
  `<urban:tags><urban:tag>…</urban:tag></urban:tags>` sont reconnus : ils
  ne sont plus signalés comme contenu illisible à l'ouverture, ni perdus au
  `save()` suivant. Le composant ne les affiche pas et ne les modifie pas.
  Un conteneur vide est gardé tel quel.

## 0.5.0 — 17 décembre 2026

**Rupture** par rapport à 0.4.1 : un objet de l'hôte est désigné par son
type **et** sa clé. Deux objets de même clé et de types différents
(`application/CRM`, `acteur/CRM`) se confondaient : mêmes noms, un seul
résultat de recherche, une sélection commune.

- La **clé** d'un objet rattaché devient l'identifiant **`type/CLÉ`**
  (`application/CRM`) partout où le composant désigne un objet : résultats
  de `search()`, candidats du délégué `search` (`cle`, et `objet.cle`,
  `objet.source`, `objet.cible`) et ce qu'il rend, `select()`, événement
  `selection` (`cle` et `elements[].cle`), contexte du délégué `attach`
  (`cle`), compte rendu de collage (`placed`). Les noms de champs ne
  changent pas. Un élément non rattaché garde l'identifiant de l'élément
  BPMN ; une référence sans type, la clé seule. Le type `ObjectId` et la
  fonction `referenceId({ cle, type })` sont publiés.
- Les champs qui décrivent une référence gardent la clé et le type à part :
  `ReferencedObject` (`references`, retour de `attach`), membres d'une
  collaboration, attributs XML `<urban:reference cle="…" type="…" />`.
- `references` au chargement : un élément prend le nom de l'objet de même
  type et de même clé. Quand la référence ou l'objet n'a pas de type, la
  clé seule suffit, si elle ne désigne qu'un objet.
- **Fichiers existants** : un XML dont les références ne portent que la
  clé reste lisible. Si la clé désigne un seul des objets passés dans
  `references`, la référence prend son nom et son type (écrit au prochain
  `save()`) ; sinon rien n'est deviné, et l'identifiant reste la clé seule.
  `select()` accepte aussi une clé seule quand un seul objet placé la
  porte.
- **Boîte à outils** : la clé d'un outil peut être l'identifiant
  `type/CLÉ` ; l'élément posé est rattaché à la clé `CLÉ`, avec ce type
  sauf si le délégué `drop` en rend un. Le délégué `drop` (et `action`)
  reçoit la clé d'outil telle quelle. Les membres d'une collaboration
  déjà posés sont reconnus par type et clé.
- Migration côté hôte : utiliser les clés que `search()` et le délégué
  `search` rendent (`candidats[].cle`) telles quelles ; un délégué `search`
  qui compare ou rend des clés écrites en dur les écrit `type/CLÉ`. Pour
  retrouver l'objet de l'hôte, découper l'identifiant au `/` (ni une clé
  ni un identifiant d'élément n'en contiennent). Passer le `type` de chaque
  objet dans `references`.

## 0.4.1 — 13 décembre 2026

- **Copier-coller** au clavier : Ctrl + C copie la sélection, Ctrl + X la
  coupe, Ctrl + V la colle aussitôt, centrée sous le pointeur (au milieu
  de la partie visible quand le pointeur est ailleurs) — au lieu de la
  laisser suspendue au pointeur jusqu'à un clic, ce qui, dans le composant
  web, ne posait souvent rien. Un collage est une seule modification (un
  événement `changed`, annulée par un seul Ctrl + Z) ; ce qui est collé
  devient la sélection. Il va dans la forme la plus profonde à cet endroit
  qui peut le recevoir selon les règles BPMN (couloir, piscine,
  sous-processus déplié…), sinon dans l'un de ses parents, sinon dans la
  vue affichée ; dans une collaboration, hors de toute piscine, rien
  n'est collé et un bandeau l'explique. Seuls les liens entre éléments
  copiés suivent. Un élément rattaché garde sa clé (l'objet de l'hôte est
  alors placé une fois de plus) et son indicateur.
- **`copy()`, `paste(position?)`, `canPaste()`** sur l'élément et la
  façade, et les événements **`copy`** (`{ count }`) et **`paste`** (le
  compte rendu `PasteReport`) : les noms d'urban-archimate, avec un
  comportement propre au BPMN — un collage crée de **nouveaux** éléments
  BPMN, et le presse-papiers est celui de l'éditeur (ni celui du système,
  ni partagé entre les éditeurs de la page ; il survit au chargement d'un
  autre processus). `copy()` rend le nombre d'objets copiés (un
  instantané : les modifications ultérieures des originaux ne l'atteignent
  pas) ; Ctrl + C et Ctrl + X émettent aussi `copy`. `paste(position)`
  pose le coin haut gauche du groupe à la position, en coordonnées du
  dessin ; sans position, comme Ctrl + V. Le compte rendu donne `placed`
  (les clés des éléments et relations collés, comme `search()` les rend :
  clé de l'objet de l'hôte, sinon identifiant du nouvel élément BPMN),
  `notes`, `frames` et, quand rien n'a pu être collé, `refusal` (le
  message du bandeau). `paste()` rend `null` sans rien faire quand rien
  n'est copié, en lecture seule, sans processus ou pendant une pose ; une
  position qui n'est pas `{ x, y }` la fait rejeter (`TypeError`).
  `canPaste()` dit si `paste()` collerait.
- **Ctrl + D** (dupliquer) et les outils lancés au clavier : la copie suit
  le pointeur et un clic la pose, même sans croiser de bord de forme —
  dans le shadow DOM, diagram-js ne trouvait pas la forme survolée.
  Dupliquer ne passe pas par le presse-papiers : ni `copy`, ni `paste`.
- **Sélection multiple** : Maj + clic ajoute un élément à la sélection ou
  l'en retire ; **lasso** : Maj + glisser, depuis le fond ou depuis un
  élément (qui ne bouge pas), choisit les éléments entièrement entourés,
  liens compris. Les deux gestes marchent aussi en lecture seule (le
  lasso y est nouveau).
- L'événement **`selection`** donne toute la sélection, comme
  urban-archimate : en plus du premier élément (`cle`, `elementId`,
  `type`, inchangés), `elements` — un `{ cle?, elementId, type }` par
  élément sélectionné, dans l'ordre de la sélection — et `count`. Une
  étiquette sélectionnée compte pour son élément, une seule fois :
  `elementId` est désormais celui de l'élément BPMN, et non plus celui de
  l'étiquette (`…_label`).
- Les indicateurs de rattachement suivent désormais toute modification
  (collage, annulation, rétablissement).

## 0.4.0 — 6 décembre 2026

**Rupture** par rapport à 0.3.0 : `search` et `select` s'alignent sur le
contrat urban-* partagé avec urban-archimate.

- `search(texte)` devient asynchrone : il rend toujours une promesse,
  avec ou sans délégué ; un texte qui n'est pas une chaîne la fait
  rejeter avec une `TypeError`.
- Ses résultats sont des `ObjectMatch` `{ cle, libelle }` au lieu de
  `{ slug, label }` ; le type `SearchResult` est retiré. La clé d'un
  objet est celle de l'objet de l'hôte auquel l'élément est rattaché,
  sinon l'identifiant de l'élément BPMN (l'ancien `slug`).
- Ordre : d'abord les libellés qui commencent par le texte, puis les
  autres, chaque groupe par ordre alphabétique (au lieu de : noms exacts,
  puis commençant par, puis contenant, dans l'ordre du fichier). Texte
  vide : tous les objets placés (au lieu d'une liste vide).
- Les annotations et les groupes sans clé ne sont plus cherchés ; un
  objet sans nom est trouvé par sa clé.
- `select(cle)` prend la clé rendue par `search` et rend une promesse de
  booléen ; `select(null)` est refusé (`TypeError`) au lieu d'effacer la
  sélection.
- Migration : `const [ premier ] = await element.search(texte)`, puis
  `await element.select(premier.cle)` (au lieu de `premier.slug`).

Nouveautés :

- **`search(texte)`**, sur l'élément et la façade, même contrat que
  urban-archimate : cherche parmi les objets placés dans les vues du
  processus (diagramme principal et plan de chaque sous-processus replié)
  — éléments et relations, sans les notes ni les cadres sans clé — ceux
  dont le libellé (nom dessiné, ou clé d'un objet sans nom) contient le
  texte, sans tenir compte de la casse ni des accents. La clé d'un objet
  est celle de l'objet de l'hôte auquel l'élément est rattaché, sinon
  l'identifiant de l'élément BPMN. Rend toujours une promesse de
  `ObjectMatch[]` (`{ cle, libelle }`) : d'abord les libellés qui
  commencent par le texte, puis les autres, chaque groupe par ordre
  alphabétique. Texte vide : tous les objets placés. Lecture seule :
  aucun changement, aucun événement.
- **`select(cle)`** : sélectionne toutes les places de l'objet dans la
  vue affichée, en ouvrant d'abord, au besoin, la première vue qui le
  place ; amène la sélection dans l'écran (zoom inchangé) et émet
  `selection` une seule fois, comme un clic. Rend une promesse de
  booléen : `false`, sans rien changer, quand aucune vue ne place
  l'objet. Disponible en lecture seule.
- **Délégué `search(texte, candidats)`** : l'hôte reprend la main sur la
  recherche, par exemple pour filtrer sur les propriétés de ses objets,
  y compris celles des objets reliés. Il reçoit, une fois par recherche,
  tous les objets placés (`SearchCandidate` : `{ cle, libelle, trouve,
  objet }`, où `objet` porte `source` et `cible` pour une relation) et
  rend les clés à garder, dans l'ordre voulu. Clés inconnues et doublons
  ignorés ; rejet transmis tel quel ; réponse qui n'est pas un tableau de
  chaînes → `TypeError`. Types publiés : `ObjectMatch`,
  `SearchCandidate`, `CartographyObject`.

## 0.3.0 — 6 décembre 2026

- **`fit(options?)`** : recentre le diagramme au centre de l'écran avec un
  zoom assez grand pour être consulté — le plus grand zoom qui le fait
  tenir, borné entre `minZoom` (lisibilité, 0,7 par défaut : un grand
  processus reste lisible, centré, et se parcourt) et `maxZoom` (1,5 par
  défaut : un petit processus est agrandi sans excès), avec une marge
  `padding` (40 px). Rend le zoom appliqué, ou `null` si l'élément n'est
  pas affiché. Sans effet sur le document ni événement `changed`.
- **`search(texte)`** : les objets dont le nom correspond au texte (casse,
  accents et espaces ignorés ; noms exacts, puis commençant par, puis
  contenant), rendus en `{ slug, label }`. Aucun changement sur le
  diagramme.
- **`select(slug)`** : sélectionne l'objet et le rend visible s'il est
  hors écran (zoom inchangé), émet `selection` comme un clic ;
  `select(null)` efface la sélection ; slug inconnu → `false`. Disponible
  en lecture seule (où la sélection au clic surligne désormais l'objet).
- Le chargement se termine par `fit()` : un grand processus s'ouvre
  lisible et centré (auparavant réduit jusqu'à l'illisible pour tenir
  entier).
- Page de démonstration : bouton « Recentrer ».

## 0.2.0 — 5 décembre 2026

- **Exports selon le standard urban-*** (docflow `globals`, version 1) :
  `getExportCapabilities()` et `exportDiagram()` sur l'élément, fonction
  pure `exportDocument(xml, requête)`, types `Export*` publiés, fichier
  `static/export-capabilities.json` dans le paquet Python. Formats `svg`
  (SVG autonome), `png` (nouveau, densité réglable, fond transparent
  possible) et `bpmn` (XML BPMN 2.0).
- **Exports Mermaid (`flowchart`, versions 11 et 10) et PlantUML
  (diagramme d'activité)** faits par le composant : portage fidèle des
  traducteurs d'Ossie-studio (même texte pour le même processus) ; ce
  qui est approché ou omis est compté et expliqué.
- Export indépendant de l'affichage : même contenu pour un élément
  visible, masqué, `display: none`, hors écran ou jamais attaché ; cadre
  calculé depuis le modèle ; aucun effet de bord ; octets identiques d'un
  appel à l'autre ; éléments sans dessin ou dans un sous-processus replié
  comptés et signalés.
- **Mise en page automatique** d'un processus sans dessin (`bpmndi`),
  typiquement écrit par une IA : colonnes dans l'ordre du flux, une bande
  par couloir, piscines (boîtes noires comprises), branches sur des
  lignes distinctes, événements de bord, objets de données près de leur
  tâche, tracés à angles droits. Ajoute du dessin sans jamais toucher à
  la logique ; un fichier déjà dessiné reste identique à l'octet près.
- **Placement au milieu** d'un élément sans position : centre exactement
  au milieu du prédécesseur et du successeur dessinés, en X et en Y ;
  plusieurs éléments consécutifs répartis à intervalles égaux ; un seul
  voisin : un pas après (ou avant), sur la même ligne.
- Rapport `layout` (`mode`, éléments placés) dans le résultat de
  `loadXml()` et l'événement `import-done`, sans événement `changed`.
- `loadXml()` fonctionne avant que l'élément soit dans la page (le
  document s'affiche à l'attachement) ; retirer puis remettre l'élément
  dans la page garde le document et ses modifications ; basculer
  lecture seule ou palette garde les modifications en cours.
- `exportSvg()` devient le raccourci de `exportDiagram({ format: 'svg' })` :
  le SVG a désormais une marge de 20 px et un fond blanc.
- Page de démonstration : bouton « Processus sans dessin (IA) » ; menu d'export construit depuis
  `getExportCapabilities()` (SVG, PNG, BPMN, Mermaid, PlantUML), fichiers
  nommés par le composant.

## 0.1.2 — 30 novembre 2026

- Boîte à outils : un outil de l'hôte se pose aussi par
  **glisser-déposer** sur la surface de travail (fantôme sous le
  pointeur, zoom et défilement pris en compte, Échap ou relâchement
  hors surface annule) ; le clic puis clic reste inchangé. Même
  mécanisme que urban-archimate.
- Correction : le couloir se pose dans la piscine **sous le point de
  pose** (de même pour un objet ou stockage de données en
  collaboration) ; auparavant tout allait dans la première piscine.
- Correction : recliquer l'outil armé de la boîte à outils le
  désarmait sans retirer le liseré de surbrillance ; le visuel suit
  maintenant l'état.

## 0.1.1 — 26 novembre 2026

- Correction : la police d'icônes bpmn est installée au niveau du
  document hôte (les navigateurs ignorent les `@font-face` déclarés
  dans un shadow root) — la palette et le menu contextuel affichaient
  des carrés vides.
- Boîte à outils : un outil peut porter une `description`, affichée
  au survol (à défaut, le libellé) ; la recherche filtre aussi sur la
  description. Descriptions ajoutées à la page de démonstration.

## 0.1.0 — non publié

Première version.

- Socle sur bpmn-js 18 (diagram-js 15, aligné sur `urban-archimate`),
  construction Vite, ESLint, TypeScript, tests navigateur (Chromium
  réel) et CI GitHub Actions.
- Contrat du composant : XML BPMN 2.0 standard en entrée et en sortie
  (dessin compris), liste des objets référencés avec noms à jour,
  lecture seule, choix de palette, délégués toolbox / drop / action /
  attach, un événement par modification, export SVG, erreurs
  bpmn-moddle transmises. Conventions d'API partagées avec
  `urban-archimate`.
- Palette d'atelier (sous-ensemble lisible en atelier métier) et
  panneau de propriétés minimal (nom, documentation, type de tâche) ;
  palette bpmn-js complète sur demande.
- Boîte à outils fournie par l'hôte (groupes, libellés, icônes, clés,
  recherche) et délégué de pose : piscine boîte noire, couloir, objet
  et stockage de données, collaboration avec membres à cocher ;
  avertissements non bloquants avec action.
- Références aux objets de l'hôte dans `bpmn:extensionElements`
  (`<urban:reference cle type>`), rattachement et retrait depuis le
  panneau, indicateur discret, extension ignorée sans casse par les
  autres outils BPMN.
- Élément personnalisé `<urban-bpmn>` (shadow DOM, thème par
  variables CSS `--ub-*`) et paquet Python `urban-bpmn` avec
  `mount(app, chemin)` pour FastAPI / Starlette, publié sur PyPI par
  l'intégration continue à chaque étiquette de version.
