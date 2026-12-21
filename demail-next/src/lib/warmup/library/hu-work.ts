import type { WarmupThread } from "../types";

export const threads: WarmupThread[] = [
  {
    theme: "work-planning",
    subject: "A negyedéves terv első oldala",
    turns: [
      "Szia {{to_first}},\n\nátolvastam a negyedéves terv első oldalát, és szerintem túl sok cél került rá. Hét pont van, de a csapat ebből reálisan négyet tud végigvinni. Te melyik hármat tennéd át a következő negyedévre?",
      "Én is soknak éreztem. A partneri oldalt, a belső képzést és az archívum rendezését nyugodtan áttenném, egyik sem sürgős. A számlázás viszont maradjon az első helyen, arra már a pénzügy is számít.",
      "Rendben, ezt a hármat átmozgatom, és a számlázás marad az élen. Délután átírom az oldalt, és belinkelem a közös mappába, hogy mindenki lássa a változást.\n\n{{from_first}}",
      "Köszönöm, így sokkal átláthatóbb lesz. Ha kész, ránézek a határidőkre is, mert a márciusi dátumot kicsit szorosnak látom.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Ki viszi tovább az ügyfélszolgálati táblát?",
    turns: [
      "Réka jövő héttől szülési szabadságon lesz, és eddig ő vezette az ügyfélszolgálati táblát. Valakinek át kell vennie, mielőtt elmegy. Neked beleférne, vagy keressünk mást a csapatból?",
      "Heti egy-két órában beleférne, ha a riportot nem nekem kell összerakni. Azt eddig is Gábor csinálta, szerintem szívesen megtartja. Leülnék Rékával fél órára, hogy lássam, milyen címkéket használ.",
      "Ez jó felosztás. Megkérem Rékát, hogy csütörtökön mutassa meg neked a táblát, Gábornak pedig szólok a riportról. Ha közben kiderül, hogy több idő kell rá, jelezd nyugodtan.\n\nÜdv,\n{{from_first}}",
      "Csütörtök délelőtt jó, tíztől szabad vagyok. Addig átnézem a múlt havi bejegyzéseket, hogy ne a nulláról kelljen kezdenünk.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Jegyzet a tegnapi megbeszélésről",
    turns: [
      "Szia {{to_first}}, összeszedtem a tegnapi megbeszélés teendőit, de egy ponton elakadtam. Nem emlékszem, hogy a raktárkészlet egyeztetését ki vállalta. Te voltál, vagy Eszter?",
      "Eszter vállalta, én csak az elmúlt évi számokat küldöm át neki. Azt is mondta, hogy a hónap végéig szeretne vele végezni. A többi pont szerintem is úgy van, ahogy írtad.",
      "Akkor Eszter neve mellé írom, tőled pedig a tavalyi számokat. Kiteszem a jegyzetet a megosztott mappába, a jövő heti alkalom elején azzal kezdünk.\n\n{{from_first}}",
      "Szuper. A tavalyi számokat még ma átküldöm, csak egy oszlopot kell benne kijavítanom.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Két jelentkező az elemzői helyre",
    turns: [
      "Végeztem a beszélgetésekkel, és két jelentkező maradt az elemzői helyre. Az egyik nagyon erős a számokban, a másik jobban magyaráz és több iparágat látott. Te melyik szempontot tartod fontosabbnak ennél a szerepnél?",
      "Itt szerintem a magyarázat többet ér, mert hetente egyeztet majd az értékesítéssel. A táblázatokat meg lehet tanulni, az ügyfél nyelvén beszélni nehezebb. Azért adnék nekik egy rövid közös feladatot, mielőtt döntünk.",
      "Jó ötlet a feladat. Kiválasztok egy régi adatsort, és mindketten kapnak rá két napot, utána húsz percben elmondják, mit láttak benne. Szeretném, ha te is ott lennél.\n\n{{from_first}}",
      "Ott leszek, írd be a naptárba. Kérdezzük meg tőlük azt is, mit csinálnának másképp, ha több idejük lett volna, abból sok kiderül.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Keret az új irodai székekre",
    turns: [
      "Szia {{to_first}},\n\na jövő évi keretbe hatszázezer forintot írtam az új székekre. Tizenkét széket kell cserélni, a többi még jó állapotban van. Elfogadhatónak tartod, vagy osszuk két részletre?",
      "Két részletet javasolnék, hat szék tavasszal és hat ősszel. Így marad pénz a tárgyaló lámpájára, ami már tényleg zavaró. A legrosszabb székek a bejárat melletti szobában vannak, azokkal kezdjük.",
      "Meggyőztél. Áprilisra hat széket írok be, a lámpát pedig februárra. Az őszi rész előtt megnézzük, hogy bevált-e a típus, amit választunk.\n\nKöszönettel,\n{{from_first}}",
      "Így jó lesz. Ha kéred, egy délután végigmérem a szobákat, mert a bejáratnál a magas háttámla nem fér el az asztal mögött.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Csúszik a honlap szövege",
    turns: [
      "A honlap szövege két napot csúszik, mert a szolgáltatások oldalát újra kellett írnom. Hétfőig kész, de a tördelésre így kevesebb idő marad. Gond ez nálad?",
      "Két nap még belefér, a képekkel úgyis lenne dolgom. Annyit kérek, hogy a főoldal címsorát előbb küldd el, mert attól függ az egész elrendezés. A többi ráér hétfőig.",
      "A címsort még ma elküldöm két változatban, válaszd ki, amelyik jobban kiadja a sort. A szolgáltatások oldala végül rövidebb lett, szerintem jót tett neki.\n\n{{from_first}}",
      "A rövidebb mindig jobb. Várom a két változatot, holnap délelőtt az elrendezéssel kezdek.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Mit tanultunk a raktár költözéséből",
    turns: [
      "Szia {{to_first}}, jövő héten szeretném lezárni a raktár költözését egy rövid összegzéssel. Mi volt szerinted a legnagyobb tanulság? Nekem az, hogy a polcok feliratait a pakolás előtt kellett volna elkészíteni.",
      "A feliratokkal egyetértek. Én még azt venném fel, hogy két napig párhuzamosan kellett volna mindkét helyen dolgoznunk. A szerdai kapkodás abból jött, hogy a régi címen már nem volt senki.",
      "Mindkettő bekerül. Azt is leírom, ami jól sikerült, például a fuvarosok pontosak voltak, és semmi nem tört el. Egy oldalnál nem lesz hosszabb.\n\n{{from_first}}",
      "Egy oldal pont elég. A fuvarosok telefonszámát is tedd bele, biztosan kell még valakinek.",
    ],
  },
  {
    theme: "work-planning",
    subject: "Novemberi ügyelet beosztása",
    turns: [
      "Készítem a novemberi ügyeletet, és a második hét még üres. Bence szabadságon van, Orsi pedig már két hetet vállalt. Át tudnád venni azt az öt napot, ha cserébe a decemberi hetedet elviszem?",
      "A csere nekem kifejezetten jó, decemberben úgyis utaznék. Egyedül a november 12. délután gond, akkor fogorvoshoz megyek. Azt a pár órát valaki lefedné?",
      "A 12-i délutánt átveszem, úgyis bent leszek. Akkor beírom a neved a második hétre, a decemberi heted pedig az enyém.\n\nÜdv,\n{{from_first}}",
      "Nagyon köszönöm, így végre meg tudom venni a vonatjegyet. Szólj, ha a táblázatban még változik valami.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Áttehetjük a keddi egyeztetést?",
    turns: [
      "Szia {{to_first}},\n\na keddi egyeztetés nálam ütközik egy orvosi vizsgálattal. Szerdán tíz és tizenkettő között, vagy csütörtökön kettő után ráérek. Valamelyik megfelel neked?",
      "A szerda fél tizenegy jó, csütörtökön egész nap úton vagyok. Fél óra elég lesz, ha előtte elküldöd a kérdéseket. A termet átfoglalom.",
      "Legyen szerda fél tizenegy. A kérdéseket hétfő estig összeírom, összesen négy lesz. Köszönöm, hogy intézed a termet.\n\n{{from_first}}",
      "Megvan, a kisebb tárgyalót kaptuk meg. Szerdán találkozunk, a vizsgálathoz pedig minden jót.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Péntek helyett csütörtöki ebéd",
    turns: [
      "Pénteken mégsem tudok ebédelni, mert délben értem jön a szerelő. Mit szólnál a csütörtökhöz, ugyanott, ugyanakkor? Ha nem jó, a jövő hetet is szívesen nézem.",
      "A csütörtök tökéletes, úgyis a környéken leszek. Negyed egyre odaérek, mert a délelőtti megbeszélés gyakran elhúzódik. Kérsz asztalt a teraszon, ha nem esik?",
      "Megkérdezem a teraszt, ha pedig esik, az ablak mellé ülünk. Negyed egy jó, legfeljebb iszom egy kávét, amíg megjössz.\n\n{{from_first}}",
      "Akkor csütörtökön negyed egykor. Elhozom a könyvet is, amit tavasszal kértem kölcsön tőled.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Mikor jó a festő?",
    turns: [
      "Szia {{to_first}}, a festő két napot ajánlott, 18-át vagy 25-ét. Mindkettő hétfő, és reggel hétre jönne. Te melyik napon tudnád beengedni?",
      "A 25. nekem biztosabb, 18-án korán vonatozom. Hétre ott leszek a kulccsal. Azt kérdezd meg tőle, kérlek, hogy a bútorokat előre el kell-e húznunk a faltól.",
      "Lefoglaltam a 25-ét. Azt mondta, elég, ha fél méter hely marad a fal mellett, a takarást hozza magával. A függönyt viszont vegyük le előző este.\n\n{{from_first}}",
      "Rendben, vasárnap leszedem a függönyt és arrébb tolom a polcot. A színkódot felírtam egy cetlire, az ajtófélfán lesz.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Félreértés az időpont körül",
    turns: [
      "Most látom, hogy a naptárban kettő óra szerepel, a levelemben viszont hármat írtam. Az én hibám volt, a három óra a helyes. Remélem, nem szerveztél köré semmit.",
      "Semmi gond, a három óra is szabad. Időben szóltál, mert épp indultam volna. A naptárat javítsd ki, kérlek, mert Juditnak is onnan jön a jelzés.",
      "Kijavítottam, és Juditnak külön is írtam. Köszönöm a türelmet, legközelebb a naptárból másolom ki az időpontot.\n\n{{from_first}}",
      "Velem is megesett már. Akkor háromkor, a második emeleten.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Nyári szabadságok egyeztetése",
    turns: [
      "Szia {{to_first}},\n\nelkezdtem összeírni a nyári szabadságokat. Én július második felét szeretném kivenni. Te gondolkodtál már azon, mikor mennél?",
      "Augusztus első két hete lenne jó, akkor van zárva az óvoda. Így nem ütközünk, és egy hét köztünk is marad az átadásra. Zsófi mintha júniust említett volna.",
      "Remek, akkor beírom az augusztus első két hetét. Zsófit megkérdezem, és ha ő tényleg júniusban megy, mindig lesz bent valaki kettőnk közül.\n\n{{from_first}}",
      "Ez így megnyugtató. Az átadáshoz készítek egy listát a nyitott ügyekről, hogy július végén csak végig kelljen futnunk rajta.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Fél óra a héten?",
    turns: [
      "Lenne fél órád a héten a tavaszi kiállítás standjáról? A méretekről és a feliratokról kellene döntenünk, mielőtt a nyomda bezár húsvétra. Nálam a szerda délután és a péntek reggel szabad.",
      "A péntek reggel jó, kilenctől ráérek. Addig megkeresem a tavalyi stand rajzát, mert a pult magassága akkor bevált. Hívj a mobilomon, a vonal az irodában szakadozik.",
      "Pénteken kilenckor hívlak a mobilodon. Ha a rajzot előtte átküldöd, bejelölöm rajta, hová kerülne a két felirat.\n\nÜdv,\n{{from_first}}",
      "Csütörtök estig nálad lesz a rajz. A bal oldali falon volt egy konnektor, azt hagyjuk szabadon.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Zongoraóra új időpontja",
    turns: [
      "Szia {{to_first}}, a zeneiskola átrakta Marci óráját hétfőről szerdára, fél ötre. Szerdánként te hozod a gyerekeket, ugye? Megoldható, hogy ott várj rá háromnegyed órát?",
      "Megoldható, van ott egy kis kávézó, addig dolgozom. Lencsit előtte hazaviszem, mert neki öttől úszása van. A kotta nála lesz, vagy adjátok ide külön?",
      "A kottát beteszem a táskájába, neked csak a pénztárcát kell eszedbe juttatni a büfé miatt. Nagyon hálás vagyok, cserébe viszem őket pénteken.\n\n{{from_first}}",
      "Megegyeztünk, a péntek jól jön. Szerdán írok, ha végeztek, hogy tudd, mikorra érünk haza.",
    ],
  },
  {
    theme: "scheduling",
    subject: "Korábban kezdenénk hétfőn",
    turns: [
      "Hétfőn fél kilenckor kezdenénk kilenc helyett, mert a vendégek tízkor már indulnak a gyárba. Neked ez vállalható a vonattal? Ha nem, az első részt átszervezem.",
      "A hat negyvenes vonattal beérek nyolc húszra, szóval vállalható. Egy kávéra viszont szükségem lesz. A bemutatót vasárnap felteszem a gépre, hogy reggel ne azzal menjen az idő.",
      "Kávé lesz, pogácsa is. Akkor a sorrend marad: te kezdesz a bemutatóval, utána következnek a kérdések.\n\n{{from_first}}",
      "Rendben, húsz percre készülök. Ha a vonat késne, az állomásról azonnal telefonálok.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Hiányzik két doboz a 3127-es rendelésből",
    turns: [
      "Szia {{to_first}},\n\nmegérkezett a 3127-es rendelés, de két doboz hiányzik belőle. A szállítólevélen nyolc szerepel, a raklapon csak hat volt. Meg tudnád nézni, hogy nálatok maradt-e?",
      "Megnéztem, a két doboz itt áll a rámpa mellett, lemaradt a raklapról. Elnézést a kellemetlenségért. Holnap délelőtt a futár kiviszi, külön költség nélkül.",
      "Köszönöm a gyors választ, a holnap délelőtt megfelel. Tizenegyig mindig van valaki a raktárban, a hátsó kaput keresse a futár.\n\n{{from_first}}",
      "Átadtam a futárnak a hátsó kaput. A szállítólevelet kijavítottam, a dobozokkal együtt megkapod.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Árajánlat a konyhapultra",
    turns: [
      "Megkaptam az árajánlatot a konyhapultra, köszönöm. A tölgy és a bükk között harmincezer forint a különbség. Mennyivel tartósabb a tölgy, ha naponta használjuk?",
      "A tölgy jobban bírja a vizet, a mosogató körül ez sokat számít. A bükk szép, de évente át kell olajozni, különben foltos lesz. Ha sokat főztök, én a tölgyet választanám.",
      "Akkor maradjon a tölgy, minden nap főzünk. A mosogató kivágását is kérjük, a méretet holnap lemérem és elküldöm.\n\nKöszönettel,\n{{from_first}}",
      "Rendben, a pontos méretre várok. A legyártás körülbelül három hét, a kivágás benne van az árban.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Rossz cím a 884-es számlán",
    turns: [
      "Szia {{to_first}}, a 884-es számlán a régi telephelyünk címe szerepel. A könyvelő így nem tudja befogadni. Kaphatnánk egy javítottat az új címmel?",
      "Persze, ez nálunk maradt a régi törzsadatból. Sztornózom a mostanit, és kiállítok egy újat. A fizetési határidőt is kitolom egy héttel, hogy ne legyen vele sietség.",
      "Az egy hét haladék jól jön, köszönöm. Az új cím végén a hármas épület is legyen ott, mert a postás anélkül nem talál meg minket.\n\n{{from_first}}",
      "Beírtam a hármas épületet is, a törzsadatban ugyanígy szerepel mostantól. A javított számla délutánra elkészül.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Fogytán a kávé az irodában",
    turns: [
      "Kinyitottam az utolsó csomag kávét, legfeljebb jövő szerdáig tart. Rendeljem ugyanazt, vagy próbáljuk ki a világosabb pörkölésűt? Többen panaszkodtak, hogy ez túl keserű.",
      "Rendelj felet-felet, két kiló sötétet és két kiló világosat. Egy hónap alatt kiderül, melyik fogy gyorsabban. Ha már rendelsz, szűrőpapír is kellene.",
      "Jó megoldás, így nem lesz belőle vita. Két-két kiló kávét és három csomag szűrőt rendelek, keddre itt lesz.\n\n{{from_first}}",
      "Tökéletes. Kiteszek egy lapot a gép mellé, hogy mindenki beírhassa, melyik ízlik neki.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Melyik árnyalat legyen a függöny?",
    turns: [
      "Szia {{to_first}},\n\nmegjöttek a szövetdarabok, és kettő között vacillálok. A homokszínű melegebb, a szürke jobban illik a kanapéhoz. Délutáni fényben te melyiket látnád szívesebben?",
      "Délután ott erős a nap, a szürke abban hidegnek hathat. Én a homokszínűt tenném fel, a kanapéra pedig egy szürke takarót. Akasszátok ki mindkettőt egy napra, úgy biztosra mentek.",
      "Kiakasztottam őket, és igazad van, a homokszínű nyert. Holnap megrendelem, két méter ötvenes hosszal.\n\n{{from_first}}",
      "Örülök. Ráhagyást kérj hozzá, az első mosásnál a len általában összemegy pár centit.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Szervizre vár a targonca",
    turns: [
      "A targonca bal oldali emelője szerda óta lassabban mozog. Jövő héten egyébként is esedékes az éves átvizsgálás. Előre lehetne hozni ezt pár nappal?",
      "Csütörtökön reggel van egy üres helyünk, nyolcra ott lennék. A tünet alapján olajcsere és egy tömítés kell. Addig kérlek, nehéz raklapot ne emeljetek vele.",
      "A csütörtök reggel nyolc megfelel. Szóltam a raktárban, hogy addig csak könnyű árut vigyenek, a nehezebbekhez kölcsönkértünk egy másikat.\n\nÜdv,\n{{from_first}}",
      "Köszönöm, ez így biztonságos. Hozom a tömítést is, így egy délelőtt alatt végzünk az átvizsgálással együtt.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Visszaküldeném a rossz méretű polcot",
    turns: [
      "Szia {{to_first}}, nyolcvan centis polcot rendeltem, de hatvanast kaptam. A dobozt felbontottam, a polc viszont sértetlen. Hogyan tudom kicserélni?",
      "Elnézést kérek, a csomagolásnál keverték össze a kettőt. Tedd vissza a polcot a dobozba, a futár hétfőn elviszi, és egyben hozza a nyolcvanast. Neked nem kell feladnod semmit.",
      "Ez így nagyon kényelmes, hétfőn egész nap otthon vagyok. A csavarok is a dobozban maradnak, azokhoz nem nyúltam.\n\n{{from_first}}",
      "Köszönöm, hogy szóltál a csavarokról is. A futár indulás előtt fél órával telefonál.",
    ],
  },
  {
    theme: "vendors-and-orders",
    subject: "Névjegykártyák utánnyomása",
    turns: [
      "Elfogytak a névjegykártyáim, és kétszáz darabot szeretnék újra nyomatni. A telefonszámom megváltozott, minden más marad. Elég, ha csak az új számot küldöm el?",
      "Elég, a tavalyi terv megvan nálam. Küldök róla egy képet, mielőtt nyomdába megy, azt nézd át alaposan. Kétszáz darab négy munkanap alatt készül el.",
      "Köszönöm, a képet várom. Ugyanazt a vastag, matt papírt kérem, mint legutóbb, azt többen megdicsérték.\n\n{{from_first}}",
      "A matt papírból van raktáron elég. Délutánra kész a kép, ha jóváhagyod, holnap reggel indul a nyomtatás.",
    ],
  },
];
