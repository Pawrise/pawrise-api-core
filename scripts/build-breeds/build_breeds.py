"""Construit src/seed/breeds.ts d'API-CORE : nomenclature FCI (fci.be, races.aspx) + noms français courants."""
import json, re, sys
fci = json.load(open("fci_breeds.json"))          # numéro FCI -> nom officiel (majuscules)
wiki = json.load(open("wiki_fr.json"))            # numéro FCI (+ variété a-d) -> nom français (Wikipédia)

# Noms français pour les races FCI absentes de la liste Wikipédia, ou mal numérotées là-bas.
MANUAL = {
 "2": "Setter anglais", "6": "Setter Gordon", "7": "Airedale Terrier", "8": "Terrier australien",
 "10": "Border Terrier", "13": "English Toy Terrier", "16": "Bobtail", "25": "Billy",
 "38": "Welsh Corgi Cardigan", "39": "Welsh Corgi Pembroke", "41": "Berger yougoslave de Charplanina",
 "46": "Bouvier de l'Appenzell", "47": "Bouvier de l'Entlebuch", "65": "Bichon maltais",
 "73": "Scottish Terrier", "74": "Sealyham Terrier", "75": "Skye Terrier", "85": "West Highland White Terrier",
 "87": "Berger catalan", "88": "Berger des Shetland", "100": "Basset de Westphalie",
 "103": "Terrier de chasse allemand", "113": "Berger de Brie (Briard)", "120": "Setter irlandais rouge",
 "126": "Welsh Springer Spaniel", "130": "Drever", "144": "Boxer", "171": "Bouvier des Ardennes",
 "175": "Épagneul français", "186": "Affenpinscher", "191": "Bouvier des Flandres", "194": "Berger bergamasque",
 "196": "Bichon bolonais", "209": "Terrier du Tibet", "212": "Samoyède", "215": "Bichon à poil frisé",
 "222": "Stabyhoun", "236": "Silky Terrier", "247": "Aïdi (chien de montagne de l'Atlas)",
 "250": "Bichon havanais", "252": "Berger polonais de Podhale", "253": "Carlin", "257": "Shiba",
 "260": "Tosa", "261": "Hokkaido", "275": "Rastreador brésilien", "287": "Bouvier australien",
 "302": "Glen of Imaal Terrier", "308": "Smous des Pays-Bas", "309": "Shar-Pei", "319": "Shikoku",
 "328": "Berger du Caucase", "330": "Setter irlandais rouge et blanc", "341": "Terrier brésilien",
 "344": "Akita américain", "351": "Bouvier australien à queue courte", "355": "Tornjak",
 "361": "Chien courant de la Maremme", "367": "Berger américain miniature", "369": "Bouledogue continental",
 "370": "Ratier valencien", "371": "Ratier andalou", "372": "Tazy kazakh", "373": "Berger roumain Corb",
 "374": "Bouledogue campeiro", "375": "Chien courant des Apennins", "376": "Chien courant colombien",
 "377": "Chien courant des Tatras", "378": "Berger macédonien Karaman",
}
# Noms d'usage en France, préférés au libellé de Wikipédia.
RENAME = {
 "50": "Terre-neuve", "160": "Lévrier irlandais (Irish Wolfhound)", "162": "Whippet", "158": "Greyhound",
 "140": "Boston Terrier", "286": "American Staffordshire Terrier (Amstaff)", "331": "Berger d'Anatolie (Kangal)",
 "339": "Parson Russell Terrier", "343": "Cane Corso", "15c": "Berger belge Malinois", "15d": "Berger belge Tervueren",
 "3": "Kerry Blue Terrier", "71": "Manchester Terrier", "61": "Saint-Bernard", "12": "Fox-terrier à poil lisse",
 "201": "Berger de la Maremme et des Abruzzes", "77a": "Papillon (épagneul nain continental)",
 "77b": "Phalène (épagneul nain continental)", "97a": "Spitz loup (Keeshond)", "97d": "Petit spitz",
 "97e": "Spitz nain (Loulou de Poméranie)", "359": "Bull Terrier miniature",
}
# Codes déjà utilisés par les apps et les tests : on les garde.
KEEP = {
 "255": ("akita_inu", "Akita Inu"), "161": ("beagle", "Beagle"), "166": ("german_shepherd", "Berger allemand"),
 "342": ("australian_shepherd", "Berger australien"), "297": ("border_collie", "Border Collie"),
 "101": ("french_bulldog", "Bouledogue français"), "172": ("poodle", "Caniche"), "218": ("chihuahua", "Chihuahua"),
 "111": ("golden_retriever", "Golden Retriever"), "270": ("siberian_husky", "Husky sibérien"),
 "15c": ("belgian_malinois", "Berger belge Malinois"), "45": ("bernese_mountain", "Bouvier bernois"),
 "136": ("cavalier_king", "Cavalier King Charles"), "5": ("english_cocker", "Cocker anglais"),
 "345": ("jack_russell", "Jack Russell Terrier"), "122": ("labrador_retriever", "Labrador Retriever"),
 "208": ("shih_tzu", "Shih Tzu"), "76": ("staffordshire", "Staffordshire Bull Terrier"),
 "148": ("dachshund", "Teckel"), "86": ("yorkshire_terrier", "Yorkshire Terrier"),
}
# Variétés cherchées sous leur propre nom (la race FCI parente n'est pas proposée seule).
VARIETIES = {"15": ["15a", "15b", "15c", "15d"], "77": ["77a", "77b"], "97": ["97a", "97b", "97c", "97d", "97e"]}
# Hors FCI mais très répandues en France.
EXTRA = [
 ("american_bully", "American Bully", "purebred"), ("american_bulldog", "Bouledogue américain", "purebred"),
 ("labradoodle", "Labradoodle", "mixed"), ("goldendoodle", "Goldendoodle", "mixed"),
 ("cockapoo", "Cockapoo", "mixed"), ("chien_corse", "Chien corse (Cursinu)", "purebred"),
]

rows = []
for num in sorted(fci, key=int):
    for key in VARIETIES.get(num, [num]):
        if key in KEEP:
            code, name = KEEP[key]
        else:
            name = RENAME.get(key) or MANUAL.get(key) or wiki.get(key)
            if not name:
                sys.exit(f"pas de nom pour {key} {fci[num]}")
            code = f"fci_{key}"
        rows.append((code, name, "purebred", key, fci[num]))
rows += [(c, n, t, None, None) for c, n, t in EXTRA]

names = [r[1].casefold() for r in rows]
dups = {n for n in names if names.count(n) > 1}
assert not dups, dups
assert all(len(r[0]) <= 20 for r in rows)
print(len(rows), "races", file=sys.stderr)

def ts(s): return s.replace("\\", "\\\\").replace("'", "\\'")
out = ["// Généré par scripts/build-breeds (nomenclature FCI, fci.be, + noms français d'usage) : ne pas modifier à la main.",
       "// Codes : `fci_<numéro FCI>` (variété : lettre), codes historiques des apps conservés, hors FCI en clair.",
       "export const FCI_BREEDS: { code: string; name: string; typeCode: 'purebred' | 'mixed'; fci?: string }[] = ["]
for code, name, typ, key, official in sorted(rows, key=lambda r: r[1].casefold()):
    extra = f", fci: '{key}'" if key else ""
    out.append(f"  {{ code: '{code}', name: '{ts(name)}', typeCode: '{typ}'{extra} }},")
out.append("];")
open(sys.argv[1], "w").write("\n".join(out) + "\n")
