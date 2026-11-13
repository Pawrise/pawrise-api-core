# Référentiel des races

`src/seed/breeds.ts` est généré, ne pas le modifier à la main :

```bash
cd scripts/build-breeds && python3 build_breeds.py ../../src/seed/breeds.ts
```

- `fci_breeds.json` : nomenclature FCI (numéro → nom officiel), relevée sur https://www.fci.be/fr/nomenclature/races.aspx (lettres A à Z).
- `wiki_fr.json` : noms français d'usage par numéro FCI, relevés sur https://fr.wikipedia.org/wiki/Liste_de_races_de_chiens.
- `build_breeds.py` : noms ajoutés ou corrigés à la main, codes historiques des apps conservés, variétés proposées
  séparément (Berger belge, Épagneul nain continental, Spitz allemand), races hors FCI répandues en France.
