# Tableau

Tableaux blancs infinis pour organiser dossiers, fichiers, notes, tâches et liens.

## En ligne

**https://antoineblld.github.io/projet_smart/** — gratuit, sans compte, mis à jour automatiquement à chaque envoi sur la branche `main` (GitHub Actions → GitHub Pages, voir `.github/workflows/deploy.yml`).

Chaque visiteur a ses propres tableaux, enregistrés dans son navigateur : rien n'est envoyé sur un serveur et personne ne voit les tableaux des autres. Pour passer d'un ordinateur à l'autre, utilisez l'export / import de sauvegarde.

### Comptes, partage et temps réel (Supabase, gratuit)

Avec un compte, les tableaux sont enregistrés en ligne (et toujours sur l'appareil, pour marcher hors connexion), les fichiers aussi (50 Mo max par fichier). Le bouton **Partager** crée un lien : toute personne connectée qui l'ouvre rejoint le tableau, et chacun voit les modifications et les curseurs des autres **en direct**.

Mise en place (une fois) :
1. Créer un projet gratuit sur https://supabase.com
2. SQL Editor → coller et exécuter `supabase/schema.sql` (tables, règles d'accès, stockage, temps réel)
3. Authentication → Sign In / Providers → Email : désactiver « Confirm email »
4. Mettre le Project URL et la Publishable key dans `src/config.ts` (ou les variables `VITE_SUPABASE_URL` / `VITE_SUPABASE_KEY`)

Sans ces réglages, l'application fonctionne entièrement sur l'appareil, sans compte.

## Lancer l'application sur son Mac

**Double-cliquez sur `Tableau.app`** (dans ce dossier). L'app s'ouvre dans sa propre fenêtre (Chrome) ou dans le navigateur par défaut. Si le code a changé, elle se recompile toute seule au lancement.

- Pour la garder sous la main : glissez `Tableau.app` dans le Dock.
- Pour recréer l'app (après avoir déplacé le dossier, par exemple) : `npm run app`
- Pour développer : `npm run dev`, puis http://localhost:5199

Les données restent sur l'ordinateur, dans le navigateur utilisé (IndexedDB). Pensez à exporter une sauvegarde de temps en temps (menu latéral → « Exporter ce tableau »).

## Ce qu'on peut faire

| | |
|---|---|
| **Plusieurs tableaux** | Menu latéral (⌘B) : créer, renommer, changer l'icône, dupliquer, exporter, supprimer. « Sélectionner » (ou ⌘/⇧-clic) pour agir sur plusieurs tableaux à la fois |
| **Dossiers et fichiers** | Glisser depuis le Finder (dossiers compris). Flèche à gauche d'un dossier pour le dérouler. Glisser un élément sur un dossier pour l'y ranger, ou une ligne sur le tableau pour l'en sortir. Couleur des dossiers au clic droit |
| **Kanban** | Colonnes et cartes, glisser-déposer des cartes. Clic sur une carte : étiquettes, échéance, description, terminé |
| **Liste de tâches** | Cases à cocher avec barre de progression |
| **Calendrier** | Vue mensuelle pour planifier : évènements (heure, couleur), glisser-déposer d'un jour à l'autre. Les cartes Kanban qui ont une échéance y apparaissent aussi, et les glisser change leur échéance |
| **Zones** | Regroupent visuellement des éléments ; déplacer la zone (par son titre) déplace son contenu. Sélection multiple → clic droit → « Grouper dans une zone » |
| **Notes, titres, liens web** | Notes colorées, grands titres, cartes de liens (coller une adresse web crée un lien) |
| **Liens** | Glisser le rond bleu (à droite au survol) vers un autre élément. Double-clic sur un lien pour un libellé |
| **Étiquettes** | Personnalisables (menu latéral → Gérer). Sur les cartes Kanban et sur les éléments (clic droit → Étiquettes…). Cliquer une étiquette dans le menu latéral met en évidence ce qui la porte |
| **Recherche** | ⌘K : cherche dans tous les tableaux (noms, notes, cartes, tâches, liens) et y emmène directement |
| **Aperçu** | Double-clic ou Espace sur un fichier (images, PDF, vidéos, sons, textes) |

## Raccourcis

| | |
|---|---|
| ⌘K | Rechercher partout |
| ⌘B | Afficher / masquer les tableaux |
| Espace | Aperçu / dérouler |
| Entrée | Renommer |
| ⌫ | Supprimer |
| ⌘Z / ⌘⇧Z | Annuler / rétablir |
| ⌘A | Tout sélectionner |
| ⇧ + glisser | Sélection rectangulaire |
| ⌘ + molette, pincer | Zoom |
| ⇧1 | Tout afficher |
| ⌘V | Coller une image, une adresse web ou du texte |

## Structure

- `src/store.ts` : état, historique (annuler/rétablir), actions sur les éléments
- `src/boards.ts` : plusieurs tableaux, sauvegarde locale, étiquettes
- `src/kanban.ts` : actions des Kanban et listes de tâches
- `src/backup.ts` : export / import de sauvegardes
- `src/interactions.ts` : glisser-déposer, liens, menus contextuels
- `src/components/` : tableau, éléments, menu latéral, recherche, fenêtres
- `scripts/` : création de `Tableau.app` et petit serveur local
- `assets/icon.svg` : logo de l'application (`npm run icons` refait toutes les icônes à partir de lui, puis `npm run app` pour celle de `Tableau.app`)
