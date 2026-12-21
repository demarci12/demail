import type { WarmupThread } from "../types";

export const threads: WarmupThread[] = [
  {
    theme: "events-and-travel",
    subject: "Vonat Szegedre szombaton",
    turns: [
      "Szia {{to_first}},\n\nmegnéztem a szombati vonatokat Szegedre. A nyolc ötvenhármas negyed tizenkettőre ér le, a következő már csak délre. Melyikre vegyem meg a jegyeket?",
      "A korábbira, így ebéd előtt még sétálhatunk a Tisza-parton. Hazafelé a hat óra körüli jó lenne. Ha van hely, az asztalos ülést kérd, elhozom a kártyát.",
      "Megvettem a jegyeket, asztalos helyet kaptunk oda és vissza is. Háromnegyed kilenckor találkozzunk a nagy óránál.\n\n{{from_first}}",
      "Ott leszek a nagy óránál. Szendvicset én viszek, te gondoskodj a kávéról.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Hányan jövünk a kerti ebédre?",
    turns: [
      "Vasárnapra összeszámoltam a vendégeket, és tizenhatnál tartok. Ti hárman vagy négyen jöttök? A húst holnap rendelem meg, ahhoz kellene a végleges szám.",
      "Négyen jövünk, a nagymama is csatlakozik. Ő nem eszik csípőset, neki sütök külön egy kis zöldséget. Széket hozzunk, vagy van elég?",
      "Két összecsukható szék jól jönne, ha befér az autóba. Akkor húsz főre rendelek, a csípős szószt pedig külön tálba teszem.\n\n{{from_first}}",
      "Befér, a csomagtartóban úgyis ott vannak. Délre érkezünk, és hozunk egy tepsi meggyes pitét is.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Szállás a konferencia közelében",
    turns: [
      "Szia {{to_first}}, a pécsi konferencia melletti szálloda már betelt. Találtam egy panziót tíz perc sétára, reggelivel. Foglaljak kettőnknek, vagy te máshol gondolkodsz?",
      "Foglalj nyugodtan, a tíz perc séta jól is esik majd. Két külön szobát kérnék, mert korán kelek futni. A második éjszakára is maradunk?",
      "Két külön szobát foglaltam két éjszakára, a lemondás keddig ingyenes. A visszaigazolást kinyomtatom, hogy ne a telefonon kelljen keresgélni.\n\n{{from_first}}",
      "Köszönöm, így pénteken nem kell rohannunk. A futócipőt akkor már be is csomagolom.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Osztálytalálkozó helyszíne",
    turns: [
      "Két helyet találtam az osztálytalálkozóra. A kisvendéglő olcsóbb, de csak negyvenen férünk el, a kultúrház nagyobb, viszont az ételt nekünk kell megoldani. Te merre hajlasz?",
      "A kisvendéglő felé. Tavaly harminchárman jöttek el, negyvennél idén sem leszünk többen. Az étellel pedig így senkinek nem lesz gondja.",
      "Akkor lefoglalom a kisvendéglőt május harmadik szombatjára. A meghívót megírod, vagy kérjem meg Katit, akinek megvan mindenki elérhetősége?\n\n{{from_first}}",
      "Kérd meg Katit, ő tényleg mindenkit ismer. Én összeszedem a régi fényképeket, és hozok egy kivetítőt.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Átszállás Bécsben, elég az ötven perc?",
    turns: [
      "Szia {{to_first}},\n\nBécsben ötven perc jutna az átszállásra. Te gyakran jársz arra, szerinted ez elég, vagy válasszam a későbbi járatot? Csak kézipoggyászom lesz.",
      "Kézipoggyásszal elég, ha az első gép nem késik. Ülj előre, mert a busz sokat elvesz az időből. Télen óvatosabb lennék, de áprilisban ritka a csúszás.",
      "Köszönöm, akkor maradok a rövidebbnél, és előre kérek helyet. Ha lemaradnék, két órával később megy még egy.\n\n{{from_first}}",
      "Pontosan, az a két óra jó tartalék. A kapuk mellett van egy pékség, a túrós rétest érdemes megkóstolni.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Meglepetés Zoli születésnapjára",
    turns: [
      "Zoli jövő pénteken lesz negyven, és szeretnénk meglepni egy vacsorával. A felesége hétre elcsalja otthonról. Be tudnál szállni a szervezésbe?",
      "Naná, szívesen segítek. A tortát elvállalom, ismerek egy cukrászt a szomszéd utcában. Diós vagy csokis legyen?",
      "Csokis, a diót nem szereti. Kérlek, este hat után vidd oda, az étteremben tudnak róla, és beteszik a hűtőbe.\n\n{{from_first}}",
      "Csokis torta, hat után, értettem. Gyertyát is hozok, csak negyvenet ne kelljen meggyújtani.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Túra a Pilisben, ha nem esik",
    turns: [
      "Szia {{to_first}}, vasárnapra tizennégy kilométeres kört néztem ki a Pilisben. Van benne egy meredekebb szakasz, de a tetején szép a kilátás. Velünk tartasz, ha az idő is úgy akarja?",
      "Persze, már hiányzott egy jó séta. A tizennégy kilométer kényelmes, csak a térdem miatt lefelé lassabb leszek. Autóval megyünk vagy busszal?",
      "Busszal mennénk, így nem kell ugyanoda visszaérni. Fél kilenckor indul, nyolc huszonötkor várlak a megállóban. Lefelé senki nem siet.\n\n{{from_first}}",
      "Fél kilenc előtt ott leszek. Viszek botot és egy termosz teát, szombat este még ránézek az előrejelzésre.",
    ],
  },
  {
    theme: "events-and-travel",
    subject: "Parkolás a szombati meccsnél",
    turns: [
      "Szombaton a stadion körül lezárják az utcákat, ezt most olvastam. Autóval mennél, vagy inkább villamossal? A kezdés hatkor van.",
      "Inkább villamossal, a múltkor negyven percig kerestem helyet. Fél ötkor felszállok a hídnál, onnan húsz perc. A jegyek nálad vannak, ugye?",
      "Nálam vannak, a kettes kapunál megyünk be. A második kocsiba szállj, ott leszek a hátsó ajtónál.\n\n{{from_first}}",
      "Második kocsi, hátsó ajtó. Hozok sálat neked is, estére lehűl az idő.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Az első fejezet eleje",
    turns: [
      "Szia {{to_first}},\n\nelolvastam az első fejezetet, és nagyon tetszett a kikötő leírása. Az eleje viszont lassan indul, Vera csak a harmadik oldalon szólal meg. Gondolkodtál azon, hogy rögtön vele kezdj?",
      "Gondolkodtam, de féltem, hogy akkor elvész a hangulat. Talán egy rövid párbeszéddel nyitok, és a kikötő utána jön. Mennyit hagynál meg a leírásból?",
      "Körülbelül a felét. A hajókürtöt és a hálókat mindenképp, azoktól éreztem magam ott. A párbeszédes nyitás szerintem működni fog.\n\n{{from_first}}",
      "A hajókürt marad, az az én kedvencem is. Hétvégén átírom, és vasárnap este elküldöm az új elejét.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Nem kel meg a kovász",
    turns: [
      "Harmadik napja etetem a kovászt, de alig nő. Teljes kiőrlésű lisztet használok és langyos vizet. Mit rontok el szerinted?",
      "Valószínűleg semmit, csak hidegebb van a konyhában. Tedd a hűtő tetejére, és etesd naponta kétszer, fele annyi vízzel. Az ötödik nap körül szokott beindulni.",
      "Átraktam a hűtő tetejére, és ma reggelre végre buborékos lett. Köszönöm, már majdnem feladtam.\n\n{{from_first}}",
      "Ugye, hogy megérte várni! Ha megduplázódik négy óra alatt, süthetsz vele. Az első kenyérhez ne tégy bele túl sok rozst.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Milyen fonal kell a babatakaróhoz?",
    turns: [
      "Szia {{to_first}}, babatakarót szeretnék horgolni az unokahúgomnak. A pamut könnyebben mosható, a merinó puhább. Neked melyikkel van jobb tapasztalatod?",
      "Babának pamutot vennék, mert azt hetente fogják mosni. A merinó gyönyörű, de egy rossz program, és összemegy. Nyolcvanszor nyolcvanas méretnél négy gombolyag elég.",
      "Akkor pamut lesz, vajszínű és halványzöld csíkokkal. Öt gombolyagot veszek, ha marad, sapkát is készítek belőle.\n\n{{from_first}}",
      "A vajszín és a zöld szép együtt. A szélét kagylómintával fejezd be, gyorsan megvan és nagyon mutatós.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Képek a hajnali Balatonról",
    turns: [
      "Kiválogattam a hajnali képeket a Balatonról, tizenkettő maradt. A stég nélküli felvételek nyugodtabbak, de a stéges szerintem többet mesél. Te melyiket tennéd a sorozat elejére?",
      "A stégeset, mert ott van hová vezetnie a szemnek. Utána jöhetnek a csendesebbek, és a végére azt hagynám, amelyiken felszáll a köd. A két nádas közül egy elég.",
      "Ezt a sorrendet próbálom ki. Az egyik nádast kiveszem, úgyis bizonytalan voltam benne, így tizenegy kép marad.\n\n{{from_first}}",
      "Tizenegy jó szám egy ilyen sorozathoz. Ha kinyomtatod őket, matt papírra tedd, a köd azon szebben látszik.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Megkarcolódott a tálalószekrény",
    turns: [
      "Szia {{to_first}},\n\na nagymama tálalószekrényén pakolás közben lett egy tízcentis karcolás. Nem mély, de fényben látszik. Csiszoljam le az egész ajtót, vagy van kíméletesebb módja?",
      "Az egész ajtót semmiképp, a régi felület pótolhatatlan. Először viasszal próbáld, egy árnyalattal sötétebbel, mint a fa. Ha megszáradt, puha ruhával dörzsöld át.",
      "A viasz bevált, már csak akkor látszik, ha tudom, hol keressem. Hálás vagyok, hogy lebeszéltél a csiszolásról.\n\n{{from_first}}",
      "Nagyon örülök, kár lett volna érte. Fél évente érdemes átviaszolni, akkor sokáig ilyen szép marad.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "A kórus őszi műsora",
    turns: [
      "Összeállítottam a kórus őszi műsorát, nyolc darab, nagyjából negyven perc. A Kodály a közepére került, mert az a legnehezebb. Nem lesz így túl nehéz az első fele?",
      "Kicsit az lesz, két lassú darab is van előtte. Az egyik helyére tennék egy népdalt, attól felélénkül a közönség. A befejezés viszont szerintem telitalálat.",
      "A második lassú helyére bekerül a népdal, a lassút pedig a szünet utánra teszem. A keddi próbán végigénekeljük ebben a sorrendben.\n\n{{from_first}}",
      "Így jó íve lesz az estének. Kedden ott vagyok, hozom az altoknak a hiányzó kottákat.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Repedés a kerámiatálon",
    turns: [
      "Szia {{to_first}}, a legutóbbi égetésnél két tálam alja elrepedt, pedig ugyanúgy készültek, mint a többi. A szélük vékony lett, az aljuk vastagabb maradt. Lehet, hogy ez okozta?",
      "Szinte biztosan. A vékony rész gyorsabban szárad, és elhúzza az alját. Két napig takard le őket fóliával, hogy egyszerre száradjanak, és az aljából vegyél vissza egy keveset.",
      "Ezt most értettem meg igazán, eddig ablak mellett szárítottam őket. A következő négyet letakarom, és lassabban haladok.\n\n{{from_first}}",
      "Az ablak mellett tényleg gyorsan kiszáradnak. Szombaton bent vagyok a műhelyben, hozd el az egyiket, megnézzük együtt.",
    ],
  },
  {
    theme: "creative-and-craft",
    subject: "Paszpartu a négy rajzhoz",
    turns: [
      "Keretezni viszem a négy rajzot, és a paszpartu színén gondolkodom. A tört fehér biztonságos, a világosszürke izgalmasabb. Melyik illene jobban a szénrajzokhoz?",
      "Szénhez a tört fehéret választanám, a szürke elveszi a mélységét. A szélességgel viszont lehetsz bátor, hét centi alatt szegényes. A keret maradjon vékony és fekete.",
      "Tört fehér, hét centi, vékony fekete keret. A keretező szerint két hét, így még a kiállítás előtt meglesz.\n\n{{from_first}}",
      "Két hét még kényelmes. A hátoldalukra írd fel ceruzával az évszámot, később jól fog jönni.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "A lencseleves receptje",
    turns: [
      "Szia {{to_first}},\n\nkérted a lencseleves receptjét. Egy hagyma, két sárgarépa, egy szál zeller, húsz deka lencse és egy liter alaplé. A zöldséget pirítsd meg először, a végén pedig egy kanál ecettől lesz igazán jó.",
      "Köszönöm, vasárnap megfőzöm. A lencsét előtte be kell áztatni, vagy mehet bele szárazon? Hatan leszünk, úgyhogy duplázom az egészet.",
      "Mehet szárazon, csak mosd át. Dupla adagnál az alapléből két és fél litert számolj, mert a lencse sokat felszív.\n\n{{from_first}}",
      "Két és fél liter, felírtam. Friss kenyeret veszek mellé, és hétfőn elmesélem, mit szóltak hozzá a gyerekek.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Kidőlt a kerítés a viharban",
    turns: [
      "A tegnapi viharban kidőlt két mező a kerítésből a hátsó kertnél. Nem tudom, hogy a miénk vagy a szomszédé. Nálatok hogyan derült ki, amikor hasonló történt?",
      "Mi a régi tervrajzon néztük meg, azon be volt jelölve. Általában a jobb oldali a sajátod, de ez utcánként változhat. Beszélj a szomszéddal, mielőtt bármit rendelsz.",
      "Átmentem hozzá, és kiderült, hogy a közös kerítést annak idején ketten építették. Megfelezzük a költséget, szombaton együtt állítjuk vissza.\n\n{{from_first}}",
      "Ennél jobban nem is alakulhatott volna. Ha kell cölöpverő, a garázsban ott van az enyém, szívesen kölcsönadom.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Jó könyv a hosszú útra",
    turns: [
      "Szia {{to_first}}, jövő héten kilenc órát ülök buszon, és szeretnék valami olvasmányosat. A legutóbbi ajánlásod, a világítótoronyos regény nagyon bejött. Van még hasonló a polcodon?",
      "Van, egy családról szól, akik révészek a Duna mellett. Rövid fejezetek, szép mondatok, nem lehet letenni. Szívesen odaadom, ha nem zavar, hogy tele van aláhúzással.",
      "Az aláhúzásokat kifejezetten szeretem, olyan, mintha együtt olvasnánk. Csütörtökön hazafelé beugranék érte, ha hat körül otthon vagy.\n\n{{from_first}}",
      "Hatkor már itthon leszek, csengess nyugodtan. Kikészítem az előszobába egy zacskó sütivel az útra.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Futás, hatodik hét",
    turns: [
      "A félmaratoni felkészülés hatodik hetében járok, és tizenkét kilométer után húz a vádlim. Nem fáj, inkább feszül. Pihenjek pár napot, vagy csak lassítsak?",
      "Előbb lassítanék, és az egyik futást kicserélném úszásra. Esténként nyújts tíz percet, reggel pedig igyál többet. Ha egy hét múlva is feszül, nézesd meg gyógytornásszal.",
      "Ez vállalható, az uszoda úgyis útba esik. A vasárnapi hosszú futást nyolc kilométerre rövidítem, és figyelek a nyújtásra.\n\n{{from_first}}",
      "Nyolc kilométer bőven elég most. A verseny még hat hét, sokkal többet ér, ha frissen állsz rajthoz.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Sárgulnak a paradicsom levelei",
    turns: [
      "Szia {{to_first}},\n\naz erkélyen sárgulni kezdtek a paradicsom alsó levelei. Minden este locsolom, napot is eleget kap. Tápanyaghiány lehet, vagy túl sok a víz?",
      "Az erkélyes ládánál inkább a sok víz a gyanús. Két naponta locsold, reggel, és nézd meg, kifolyik-e az alján. A sárga leveleket csípd le, a növénynek már nem kellenek.",
      "Megnéztem, el volt dugulva a láda alja, állt benne a víz. Kitisztítottam, és a reggeli locsolásra váltok.\n\n{{from_first}}",
      "Akkor megvan a tettes. Két hét múlva már új hajtásokat kell látnod, addig ne adj neki tápoldatot.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Bicikli a nyolcéves lányomnak",
    turns: [
      "Lili kinőtte a biciklijét, és tavaszra újat keresünk. Nyolcéves, százharminc centi magas. A huszonnégyes kerék nem lesz neki túl nagy?",
      "Pont jó lesz, a lányom is ekkora volt, amikor váltottunk. Olyat nézzetek, amelyiken a nyereg egészen leereszthető. A váltó három fokozattal bőven elég a parkba.",
      "Akkor huszonnégyest keresünk, három fokozattal. Szombaton elmegyünk a körúti boltba, ott ki is lehet próbálni őket az udvaron.\n\n{{from_first}}",
      "Jó bolt, segítőkészek. Sisakot is próbáltassatok vele, a régi biztosan szűk már.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Macskával az állatorvoshoz",
    turns: [
      "Szia {{to_first}}, kedden oltásra viszem Mázlit, és előre félek a hordozótól. Legutóbb húsz percig kergettem a lakásban. Ti hogyan csináljátok?",
      "Mi már két nappal előtte kinyitva kitesszük a hordozót, benne a kedvenc takarójával. Indulás előtt jutalomfalat kerül a végébe, és magától besétál. Türelem kell hozzá, de megéri.",
      "Vasárnap kiteszem a nappaliba a hordozót a szürke takaróval. Ha most sikerül, Mázli egész héten tonhalat kap.\n\n{{from_first}}",
      "A tonhal minden macskát meggyőz. Kedden írd meg, hogyan ment, szurkolok nektek.",
    ],
  },
  {
    theme: "everyday-life",
    subject: "Lomtalanítás előtt a padláson",
    turns: [
      "Hétvégén kipakolom a padlást, mert jövő kedden lomtalanítás lesz. Találtam két doboz társasjátékot és egy régi lemezjátszót. Kell belőlük valami, mielőtt elajándékozom?",
      "A lemezjátszó nagyon érdekelne, apám lemezei évek óta a szekrényben állnak. A társasok közül csak a várépítős. A többinek az iskola biztosan örülne.",
      "Félreteszem neked mindkettőt, a többit felajánlom az iskolának. A lemezjátszóhoz új tű kellhet, régóta nem használta senki.\n\n{{from_first}}",
      "Tűt szerzek hozzá, van egy jó kis bolt a piac mellett. Szombat délután átmegyek értük, és segítek lehordani a nehezebb dobozokat.",
    ],
  },
];
