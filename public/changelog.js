// What changed in each version, for "Nouveautés" under Compte. The newest comes first, and its number is the
// version of the site. Each change that people can notice adds one entry at the top.
export const CHANGES = [
  [24, '2026-12-31', 'Relire un livre ou une série', 'Ouvre un livre lu et touche « Relire ce livre », ou « Relire la série » pour remettre toute la série dans « À lire ». Chaque lecture reste sur l’étagère de son année.'],
  [23, '2026-12-30', 'Lien vers mes autres outils', 'Compte contient un lien vers tools.laendrun.ch, où se trouvent mes autres outils.'],
  [22, '2026-12-30', 'Correction du choix de la période', 'Le menu Période de la page Stats fonctionne de nouveau.'],
  [21, '2026-12-30', 'Version et nouveautés', 'Compte montre la version du site, dit si c’est la dernière, et liste ce qui a changé.'],
  [20, '2026-12-30', 'Partager un ISBN vers l’appli', 'Sur Android, sélectionne un ISBN dans une autre appli, puis choisis Partager et Biblio : la recherche s’ouvre sur ce livre.'],
  [19, '2026-12-29', 'Hors ligne', 'Le site s’ouvre sans connexion. Ta progression est gardée sur l’appareil, puis envoyée au retour de la connexion.'],
  [18, '2026-12-29', 'Livres en cours sur un lutrin', 'Ils sont ouverts sur l’étagère de l’année, avec un marque-page.'],
  [17, '2026-12-29', 'Un seul chat de chaque', 'Les trois chats restent près du haut de la page et changent de place chaque jour.'],
  [16, '2026-12-29', 'La nuit sur les étagères', 'Avec le thème sombre, les lumières s’allument et les chats dorment. Certains livres forment de petites piles.'],
  [15, '2026-12-29', 'Correction de l’aperçu des couleurs', 'L’aperçu dans les détails d’un livre montre de nouveau le livre.'],
  [14, '2026-12-29', 'Chats à caresser et saisons', 'Touche un chat pour le caresser. Les étagères et les chapeaux suivent les saisons.'],
  [13, '2026-12-29', 'Chats redessinés', 'Ils ressemblent maintenant aux vrais.'],
  [12, '2026-12-29', 'Chats et décorations', 'Chaque année peut gagner 12 décorations pour son étagère, selon tes lectures.'],
  [11, '2026-12-29', 'La recherche reste ouverte', 'Tu peux ajouter plusieurs livres à la suite. Les livres de la bibliothèque partagée apparaissent pendant que tu tapes.'],
  [10, '2026-12-29', 'Statistiques', 'Livres et pages lus, auteurs les plus lus, temps de lecture et jours de suite.'],
  [9, '2026-12-29', 'Couleur du titre', 'Choisis la couleur du titre sur le dos de chaque livre.'],
  [8, '2026-12-29', 'Appli à installer', 'Le site s’installe comme une appli sur le téléphone ou l’ordinateur.'],
  [7, '2026-12-29', 'Couleur des livres', 'Choisis la couleur de chaque livre sur l’étagère.'],
  [6, '2026-12-29', 'Scanner un code-barres', 'Le bouton Scanner lit l’ISBN avec la caméra, si le navigateur le permet.'],
  [5, '2026-12-29', 'Séries rangées ensemble', 'Les livres d’une série se suivent sur l’étagère de l’année.'],
  [4, '2026-12-29', 'Séries à ouvrir et fermer', 'Touche le nom d’une série dans « À lire » pour la fermer ou l’ouvrir.'],
  [3, '2026-12-29', 'Séries', 'Donne à un livre sa série et son tome. « À lire » est groupé par série.'],
  [2, '2026-12-29', 'Langue de la recherche', 'Choisis la langue des livres cherchés dans les catalogues.'],
  [1, '2026-12-29', 'Recherche par titre ou auteur', 'Trouve de nouveaux livres sans connaître leur ISBN.'],
].map(([version, day, title, text]) => ({ version, day, title, text }));
export const VERSION = CHANGES[0].version;
