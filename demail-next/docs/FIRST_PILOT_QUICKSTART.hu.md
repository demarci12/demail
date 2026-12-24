# Az első Demail-kampány

[English guide](FIRST_PILOT_QUICKSTART.md)

Az első próbához használjon saját, ellenőrizhető címeket. A valódi címzettlistát csak akkor töltse fel, ha a kézbesítést, a válaszokat és a leiratkozást már ellenőrizte. Tartsa be a szolgáltatójával egyeztetett küldési korlátokat.

## 1. Csatlakoztassa a postafiókot

1. Válassza ki a megfelelő munkaterületet. A **Postafiókok** menüben a tulajdonos vagy a rendszergazda csatlakoztathatja a feladót.
2. Google vagy Microsoft esetén engedélyezze a hozzáférést a szolgáltatónál. SMTP és IMAP esetén közvetlenül a Demail felületén adja meg a belépési adatokat. A Resend kampányküldéshez SMTP-n keresztül sem használható.
3. Ellenőrizze, hogy a postafiók aktív-e. A kampányszerkesztőből küldjön próbalevelet a saját címére. Nézze meg, hogy a megfelelő feladó és válaszcím jelenik-e meg.

## 2. Készítse elő a címzetteket

A **Kapcsolatok** menüben importáljon egy kis CSV-fájlt az e-mail-címekkel és a személyre szabáshoz szükséges mezőkkel. Ellenőrizze a létrehozott, frissített, kihagyott és hibás sorokat.

Ha még vizsgálja a lista eredetét, rögzítse a forrást és a gyűjtés dátumát. Az új címzetteket hagyja leiratkozott állapotban a felülvizsgálat végéig. A már meglévő címzettek feliratkozási állapota importáláskor megmarad. Egy cím kizárásához használja a tiltólistát.

Ha a munkaterületen csak bizonyos országokba engedélyezett a küldés, a tulajdonosnak vagy a rendszergazdának minden címzettnél külön rögzítenie kell a döntést, az országot és a bizonyíték hivatkozását. A hivatkozásba ne írjon jelszót vagy személyes megjegyzést.

## 3. Ellenőrizze a kampányt

1. A **Kampányok** menüben készítsen piszkozatot. Adjon hozzá egy első levelet, egy várakozási időt és egy követő levelet. Kapcsolja be a küldés leállítását válasz esetén.
2. Válassza ki a feladót. Ellenőrizze az időzónát, a küldési időszakot és a címzetteket. Nézze meg az előnézetet egy próbacímmel. Töltse ki az üres részeket, és ellenőrizze a számadatok forrását minden változatban.
3. Csak az ellenőrzött próbacímeket vegye fel. A kampányt az arra jogosult munkatárs indítsa el a Demail felületén.

## 4. Próbálja ki a leállítást

- Válaszoljon az egyik postafiókból. Keresse meg a választ az Unibox felületén.
- Egy másik postafiókból kattintson a leiratkozási hivatkozásra. A következő tervezett küldés után ellenőrizze, hogy egyik címre sem érkezett újabb levél.
- Eltérés esetén szüneteltesse a kampányt. A tulajdonos a **Beállítások → Biztonság → Összes kampány szüneteltetése** gombbal a teljes munkaterületen leállíthatja az új küldéseket. A folyamatban lévő levelek még megérkezhetnek. A szünet feloldása előtt ellenőrizze az összes aktív kampányt.
- A támogatásnak a kampány azonosítóját és az esemény hozzávetőleges időpontját adja meg. A levél tartalmát, jelszavakat és API-kulcsokat hagyja ki.

## Opcionális beállítás MCP-klienssel

A tulajdonos vagy a rendszergazda a **Beállítások → API** menüben hozhat létre kulcsot. A Streamable HTTP kliensben a megadott Demail-címhez adja hozzá az `/api/mcp` útvonalat. A kulcsot a kliens hitelesítési beállításaiban tárolja.

Ellenőrzéshez elegendő a `mailboxes:read` és a `campaigns:read` jogosultság. Piszkozat készítéséhez használja a `campaigns:write` jogosultságot. A névjegyekhez csak a feladathoz szükséges hozzáférést adja meg.

Először futtassa a `mailbox_readiness` műveletet, és ellenőrizze a munkaterületet. A `list_mailboxes` eredményében keresse a `campaign_sender_available` jelölést. Ha a `campaign_sender_issue` értéke `health_paused`, nyissa meg a **Kézbesíthetőség** oldalt. A probléma megoldása után ismételje meg az ellenőrzést. A `list_campaigns` eredményében a `sender_issue` mutatja a feladóval kapcsolatos problémát. Javítás után ismételje meg az `inspect_campaign_launch` ellenőrzést. Az indítást ember hagyja jóvá. Ha ugyanazt a mentést meg kell ismételni, használja az eredeti adatokat és az eredeti idempotenciakulcsot.

## A fizetett időszak értékelése

A **Beállítások → Számlázás** oldalon ellenőrizheti, hány levelet küldtek, hányan válaszoltak és hány találkozót foglaltak a fizetett időszakban. A munkaterület tulajdonosa jelezheti, hogy szeretné-e folytatni, és az időszak végéig módosíthatja válaszát. A visszajelzés nem változtatja meg a számlázást vagy a küldést. Új időszakra az előző megrendelés lezárása után kérhet számlát.
