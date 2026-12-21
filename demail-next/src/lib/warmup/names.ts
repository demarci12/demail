// Hungarian given names used to tell the given name from the family name; "Kovács Anna" and "Anna Kovács" both greet Anna.
const GIVEN = (
  "Ábel Ádám Adél Adrián Adrienn Ágnes Ágota Ákos Albert Alexa Alexandra Aliz Alíz Amália Anasztázia Andor András Andrea Anett Angéla Anikó Anita Anna Annamária Antal Antónia Anzelm Áron Árpád Attila Aurél " +
  "Balázs Bálint Barbara Barna Barnabás Beáta Beatrix Béla Bence Bendegúz Benedek Benjámin Benő Bernadett Bertalan Bettina Bianka Blanka Boglárka Botond Brigitta Csaba Csanád Csenge Csilla Csongor " +
  "Dalma Dániel Daniella Dávid Dénes Dezső Diána Domonkos Dóra Dorina Dorka Dorottya Dominik Edina Edit Eleonóra Elek Elemér Előd Emese Emil Emília Emma Emőke Endre Enikő Erik Erika Ernő Ervin Erzsébet Eszter Etelka Eta Éva Evelin " +
  "Fanni Fanny Ferenc Flóra Flórián Franciska Frida Frigyes Fruzsina Gábor Gabriella Gáspár Gellért Gergely Gergő Géza Gitta Gizella Gréta Győző György Györgyi Gyula Hajnalka Hanga Hanna Hédi Hedvig Helga Henrietta Henrik Hermina Hugó Hunor " +
  "Ibolya Ida Ildikó Ilka Ilona Imola Imre Irén Irma István Iván Ivett Izabella Jakab János Janka Jázmin Jenő Johanna Jolán Jónás József Judit Júlia Julianna Kamilla Kálmán Kármen Károly Karina Karola Kata Katalin Katinka Kende Kevin Kincső Kinga Kitti Klára Klaudia Klaudia Koppány Kornél Kornélia Kristóf Kriszta Krisztián Krisztina " +
  "Lajos Lara László Laura Laura Lázár Léda Lehel Leila Lénárd Levente Lídia Lili Lilla Lilien Linda Liliána Liza Loránd Lóránt Lőrinc Luca Lúcia Lujza Magda Magdolna Málna Manuéla Marcell Marcella Margaréta Margit Mária Mariann Marianna Marietta Márk Márta Martin Martina Márton Máté Mátyás Matild Melinda Mercédesz Mihály Miklós Mikolt Milán Milán Mira Mirjam Mirtill Mónika Mózes " +
  "Nándor Natália Natasa Nikolett Nikoletta Nimród Noel Noémi Nóra Norbert Norina Olga Olivér Olívia Orsolya Ottó Oszkár Örs Pál Panna Patrícia Patrik Paula Péter Petra Pongrác Piroska Réka Regina Rebeka Renáta Renátó René Richárd Rita Róbert Roland Róza Rozália Rózsa Rudolf " +
  "Sámuel Sándor Sára Sarolta Simon Soma Stefánia Szabina Szabolcs Szandra Szebasztián Szilárd Szilvia Szilveszter Szofi Szonja Szófia Tamara Tamás Teréz Terézia Tibor Tihamér Tilda Timea Tímea Titusz Tivadar Tünde Ubul Valentin Valéria Vanda Vanessza Vencel Vera Veronika Viktor Viktória Vilmos Vince Viola Virág Vivien Zalán Zita Zoé Zoltán Zója Zorka Zsanett Zsófia Zsolt Zsombor Zsuzsa Zsuzsanna Zsigmond"
).split(" ");
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const byFolded = new Map(GIVEN.map((n) => [fold(n), n]));
const accented = new Set(GIVEN.map((n) => n.toLowerCase()));
const TITLES = /^(dr|ifj|id|özv|prof|phd|mba|msc|bsc)$/iu;

// The word as it is written when it already carries accents, else the name's usual spelling.
function known(word: string): string | null {
  const lower = word.toLowerCase();
  if (accented.has(lower)) return word.charAt(0).toUpperCase() + lower.slice(1);
  return word === word.normalize("NFD").replace(/\p{M}/gu, "") ? (byFolded.get(lower) ?? null) : null;
}

// The given name to greet a Hungarian mailbox by, or "" when none can be told apart with confidence.
export function hungarianGivenName(m: { from_name: string; email: string }): string {
  const words = m.from_name
    .split(/[\s,.()"]+/)
    .map((w) => w.replace(/[^\p{L}-]/gu, ""))
    .filter((w) => w && !TITLES.test(w));
  // Hungarian order puts the family name first, and many family names are also given names (Balázs Péter).
  for (const word of [...words.slice(1), ...words.slice(0, 1)]) {
    const name = known(word);
    if (name) return name;
  }
  if (words.length > 0) return "";
  const parts = (m.email.split("@")[0] ?? "").split(/[._+\-\d]+/).filter(Boolean);
  for (const part of [...parts.slice(1), ...parts.slice(0, 1)]) {
    const name = known(part);
    if (name) return name;
  }
  return "";
}
