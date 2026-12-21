-- Sending in each lead's own timezone. Off per campaign by default; the campaign timezone is the fallback.

-- Region/City names only: Postgres reads bare offsets such as UTC+2 with the opposite sign.
create function public.is_timezone(p text) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or char_length(p) > 64 or p ~* '^(posix|right)/'
    or not (p = 'UTC' or p ~ '^[A-Za-z][A-Za-z_]*(/[A-Za-z_-]+){1,2}$') then
    return false;
  end if;
  perform timestamptz '2026-01-01 00:00:00+00' at time zone p;
  return true;
exception when invalid_parameter_value then
  return false;
end;
$$;

-- The timezone the contact's own fields imply: a timezone field, or a country whose whole territory shares one clock.
-- Countries with several clocks (US, CA, BR, AU, ES and so on) are left out on purpose, so they are never guessed.
create function public.guess_timezone(p_fields jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_zones constant jsonb := '{
"ci":"Africa/Abidjan","côte d’ivoire":"Africa/Abidjan","elefántcsontpart":"Africa/Abidjan","gh":"Africa/Accra","ghana":"Africa/Accra","ghána":"Africa/Accra",
"et":"Africa/Addis_Ababa","ethiopia":"Africa/Addis_Ababa","etiópia":"Africa/Addis_Ababa","dz":"Africa/Algiers","algeria":"Africa/Algiers","algéria":"Africa/Algiers",
"er":"Africa/Asmara","eritrea":"Africa/Asmara","ml":"Africa/Bamako","mali":"Africa/Bamako","cf":"Africa/Bangui","central african republic":"Africa/Bangui",
"közép-afrikai köztársaság":"Africa/Bangui","gm":"Africa/Banjul","gambia":"Africa/Banjul","gw":"Africa/Bissau","guinea-bissau":"Africa/Bissau","bissau-guinea":"Africa/Bissau",
"mw":"Africa/Blantyre","malawi":"Africa/Blantyre","cg":"Africa/Brazzaville","congo - brazzaville":"Africa/Brazzaville","kongó – brazzaville":"Africa/Brazzaville",
"bi":"Africa/Bujumbura","burundi":"Africa/Bujumbura","eg":"Africa/Cairo","egypt":"Africa/Cairo","egyiptom":"Africa/Cairo","ma":"Africa/Casablanca","morocco":"Africa/Casablanca",
"marokkó":"Africa/Casablanca","gn":"Africa/Conakry","guinea":"Africa/Conakry","sn":"Africa/Dakar","senegal":"Africa/Dakar","szenegál":"Africa/Dakar","tz":"Africa/Dar_es_Salaam",
"tanzania":"Africa/Dar_es_Salaam","tanzánia":"Africa/Dar_es_Salaam","dj":"Africa/Djibouti","djibouti":"Africa/Djibouti","dzsibuti":"Africa/Djibouti","cm":"Africa/Douala",
"cameroon":"Africa/Douala","kamerun":"Africa/Douala","sl":"Africa/Freetown","sierra leone":"Africa/Freetown","bw":"Africa/Gaborone","botswana":"Africa/Gaborone",
"zw":"Africa/Harare","zimbabwe":"Africa/Harare","za":"Africa/Johannesburg","south africa":"Africa/Johannesburg","dél-afrikai köztársaság":"Africa/Johannesburg","ss":"Africa/Juba",
"south sudan":"Africa/Juba","dél-szudán":"Africa/Juba","ug":"Africa/Kampala","uganda":"Africa/Kampala","sd":"Africa/Khartoum","sudan":"Africa/Khartoum","szudán":"Africa/Khartoum",
"rw":"Africa/Kigali","rwanda":"Africa/Kigali","ruanda":"Africa/Kigali","ng":"Africa/Lagos","nigeria":"Africa/Lagos","nigéria":"Africa/Lagos","ga":"Africa/Libreville",
"gabon":"Africa/Libreville","tg":"Africa/Lome","togo":"Africa/Lome","ao":"Africa/Luanda","angola":"Africa/Luanda","zm":"Africa/Lusaka","zambia":"Africa/Lusaka",
"gq":"Africa/Malabo","equatorial guinea":"Africa/Malabo","egyenlítői-guinea":"Africa/Malabo","mz":"Africa/Maputo","mozambique":"Africa/Maputo","mozambik":"Africa/Maputo",
"ls":"Africa/Maseru","lesotho":"Africa/Maseru","sz":"Africa/Mbabane","eswatini":"Africa/Mbabane","szváziföld":"Africa/Mbabane","so":"Africa/Mogadishu","somalia":"Africa/Mogadishu",
"szomália":"Africa/Mogadishu","lr":"Africa/Monrovia","liberia":"Africa/Monrovia","libéria":"Africa/Monrovia","ke":"Africa/Nairobi","kenya":"Africa/Nairobi","td":"Africa/Ndjamena",
"chad":"Africa/Ndjamena","csád":"Africa/Ndjamena","ne":"Africa/Niamey","niger":"Africa/Niamey","mr":"Africa/Nouakchott","mauritania":"Africa/Nouakchott",
"mauritánia":"Africa/Nouakchott","bf":"Africa/Ouagadougou","burkina faso":"Africa/Ouagadougou","bj":"Africa/Porto-Novo","benin":"Africa/Porto-Novo","st":"Africa/Sao_Tome",
"são tomé & príncipe":"Africa/Sao_Tome","são tomé és príncipe":"Africa/Sao_Tome","ly":"Africa/Tripoli","libya":"Africa/Tripoli","líbia":"Africa/Tripoli","tn":"Africa/Tunis",
"tunisia":"Africa/Tunis","tunézia":"Africa/Tunis","na":"Africa/Windhoek","namibia":"Africa/Windhoek","namíbia":"Africa/Windhoek","ai":"America/Anguilla",
"anguilla":"America/Anguilla","ag":"America/Antigua","antigua & barbuda":"America/Antigua","antigua és barbuda":"America/Antigua","ar":"America/Argentina/Buenos_Aires",
"argentina":"America/Argentina/Buenos_Aires","argentína":"America/Argentina/Buenos_Aires","aw":"America/Aruba","aruba":"America/Aruba","py":"America/Asuncion",
"paraguay":"America/Asuncion","bb":"America/Barbados","barbados":"America/Barbados","bz":"America/Belize","belize":"America/Belize","co":"America/Bogota",
"colombia":"America/Bogota","kolumbia":"America/Bogota","ve":"America/Caracas","venezuela":"America/Caracas","gf":"America/Cayenne","french guiana":"America/Cayenne",
"francia guyana":"America/Cayenne","ky":"America/Cayman","cayman islands":"America/Cayman","kajmán-szigetek":"America/Cayman","cr":"America/Costa_Rica",
"costa rica":"America/Costa_Rica","cw":"America/Curacao","curaçao":"America/Curacao","dm":"America/Dominica","dominica":"America/Dominica","dominika":"America/Dominica",
"sv":"America/El_Salvador","el salvador":"America/El_Salvador","salvador":"America/El_Salvador","tc":"America/Grand_Turk","turks & caicos islands":"America/Grand_Turk",
"turks- és caicos-szigetek":"America/Grand_Turk","gd":"America/Grenada","grenada":"America/Grenada","gp":"America/Guadeloupe","guadeloupe":"America/Guadeloupe",
"gt":"America/Guatemala","guatemala":"America/Guatemala","gy":"America/Guyana","guyana":"America/Guyana","cu":"America/Havana","cuba":"America/Havana","kuba":"America/Havana",
"jm":"America/Jamaica","jamaica":"America/Jamaica","bo":"America/La_Paz","bolivia":"America/La_Paz","bolívia":"America/La_Paz","pe":"America/Lima","peru":"America/Lima",
"sx":"America/Lower_Princes","sint maarten":"America/Lower_Princes","ni":"America/Managua","nicaragua":"America/Managua","mf":"America/Marigot","st. martin":"America/Marigot",
"saint martin":"America/Marigot","mq":"America/Martinique","martinique":"America/Martinique","pm":"America/Miquelon","st. pierre & miquelon":"America/Miquelon",
"saint-pierre és miquelon":"America/Miquelon","uy":"America/Montevideo","uruguay":"America/Montevideo","ms":"America/Montserrat","montserrat":"America/Montserrat",
"bs":"America/Nassau","bahamas":"America/Nassau","bahama-szigetek":"America/Nassau","pa":"America/Panama","panama":"America/Panama","sr":"America/Paramaribo",
"suriname":"America/Paramaribo","ht":"America/Port-au-Prince","haiti":"America/Port-au-Prince","tt":"America/Port_of_Spain","trinidad & tobago":"America/Port_of_Spain",
"trinidad és tobago":"America/Port_of_Spain","pr":"America/Puerto_Rico","puerto rico":"America/Puerto_Rico","do":"America/Santo_Domingo",
"dominican republic":"America/Santo_Domingo","dominikai köztársaság":"America/Santo_Domingo","bl":"America/St_Barthelemy","st. barthélemy":"America/St_Barthelemy",
"saint-barthélemy":"America/St_Barthelemy","kn":"America/St_Kitts","st. kitts & nevis":"America/St_Kitts","saint kitts és nevis":"America/St_Kitts","lc":"America/St_Lucia",
"st. lucia":"America/St_Lucia","saint lucia":"America/St_Lucia","vi":"America/St_Thomas","u.s. virgin islands":"America/St_Thomas","amerikai virgin-szigetek":"America/St_Thomas",
"vc":"America/St_Vincent","st. vincent & grenadines":"America/St_Vincent","saint vincent és a grenadine-szigetek":"America/St_Vincent","hn":"America/Tegucigalpa",
"honduras":"America/Tegucigalpa","vg":"America/Tortola","british virgin islands":"America/Tortola","brit virgin-szigetek":"America/Tortola","sj":"Arctic/Longyearbyen",
"svalbard & jan mayen":"Arctic/Longyearbyen","svalbard és jan mayen":"Arctic/Longyearbyen","ye":"Asia/Aden","yemen":"Asia/Aden","jemen":"Asia/Aden","jo":"Asia/Amman",
"jordan":"Asia/Amman","jordánia":"Asia/Amman","tm":"Asia/Ashgabat","turkmenistan":"Asia/Ashgabat","türkmenisztán":"Asia/Ashgabat","iq":"Asia/Baghdad","iraq":"Asia/Baghdad",
"irak":"Asia/Baghdad","bh":"Asia/Bahrain","bahrain":"Asia/Bahrain","bahrein":"Asia/Bahrain","az":"Asia/Baku","azerbaijan":"Asia/Baku","azerbajdzsán":"Asia/Baku",
"th":"Asia/Bangkok","thailand":"Asia/Bangkok","thaiföld":"Asia/Bangkok","lb":"Asia/Beirut","lebanon":"Asia/Beirut","libanon":"Asia/Beirut","kg":"Asia/Bishkek",
"kyrgyzstan":"Asia/Bishkek","kirgizisztán":"Asia/Bishkek","bn":"Asia/Brunei","brunei":"Asia/Brunei","lk":"Asia/Colombo","sri lanka":"Asia/Colombo","srí lanka":"Asia/Colombo",
"sy":"Asia/Damascus","syria":"Asia/Damascus","szíria":"Asia/Damascus","bd":"Asia/Dhaka","bangladesh":"Asia/Dhaka","banglades":"Asia/Dhaka","tl":"Asia/Dili",
"timor-leste":"Asia/Dili","kelet-timor":"Asia/Dili","ae":"Asia/Dubai","united arab emirates":"Asia/Dubai","egyesült arab emírségek":"Asia/Dubai","uae":"Asia/Dubai",
"tj":"Asia/Dushanbe","tajikistan":"Asia/Dushanbe","tádzsikisztán":"Asia/Dushanbe","vn":"Asia/Ho_Chi_Minh","vietnam":"Asia/Ho_Chi_Minh","vietnám":"Asia/Ho_Chi_Minh",
"hk":"Asia/Hong_Kong","hong kong sar china":"Asia/Hong_Kong","hongkong kkt":"Asia/Hong_Kong","il":"Asia/Jerusalem","israel":"Asia/Jerusalem","izrael":"Asia/Jerusalem",
"af":"Asia/Kabul","afghanistan":"Asia/Kabul","afganisztán":"Asia/Kabul","pk":"Asia/Karachi","pakistan":"Asia/Karachi","pakisztán":"Asia/Karachi","np":"Asia/Kathmandu",
"nepal":"Asia/Kathmandu","nepál":"Asia/Kathmandu","in":"Asia/Kolkata","india":"Asia/Kolkata","my":"Asia/Kuala_Lumpur","malaysia":"Asia/Kuala_Lumpur","malajzia":"Asia/Kuala_Lumpur",
"kw":"Asia/Kuwait","kuwait":"Asia/Kuwait","kuvait":"Asia/Kuwait","mo":"Asia/Macau","macao sar china":"Asia/Macau","makaó kkt":"Asia/Macau","ph":"Asia/Manila",
"philippines":"Asia/Manila","fülöp-szigetek":"Asia/Manila","om":"Asia/Muscat","oman":"Asia/Muscat","omán":"Asia/Muscat","cy":"Asia/Nicosia","cyprus":"Asia/Nicosia",
"ciprus":"Asia/Nicosia","kh":"Asia/Phnom_Penh","cambodia":"Asia/Phnom_Penh","kambodzsa":"Asia/Phnom_Penh","kp":"Asia/Pyongyang","north korea":"Asia/Pyongyang",
"észak-korea":"Asia/Pyongyang","qa":"Asia/Qatar","qatar":"Asia/Qatar","katar":"Asia/Qatar","sa":"Asia/Riyadh","saudi arabia":"Asia/Riyadh","szaúd-arábia":"Asia/Riyadh",
"kr":"Asia/Seoul","south korea":"Asia/Seoul","dél-korea":"Asia/Seoul","korea, republic of":"Asia/Seoul","sg":"Asia/Singapore","singapore":"Asia/Singapore",
"szingapúr":"Asia/Singapore","tw":"Asia/Taipei","taiwan":"Asia/Taipei","tajvan":"Asia/Taipei","uz":"Asia/Tashkent","uzbekistan":"Asia/Tashkent","üzbegisztán":"Asia/Tashkent",
"ge":"Asia/Tbilisi","georgia":"Asia/Tbilisi","grúzia":"Asia/Tbilisi","ir":"Asia/Tehran","iran":"Asia/Tehran","irán":"Asia/Tehran","bt":"Asia/Thimphu","bhutan":"Asia/Thimphu",
"bhután":"Asia/Thimphu","jp":"Asia/Tokyo","japan":"Asia/Tokyo","japán":"Asia/Tokyo","la":"Asia/Vientiane","laos":"Asia/Vientiane","laosz":"Asia/Vientiane","mm":"Asia/Yangon",
"myanmar (burma)":"Asia/Yangon","mianmar":"Asia/Yangon","am":"Asia/Yerevan","armenia":"Asia/Yerevan","örményország":"Asia/Yerevan","bm":"Atlantic/Bermuda",
"bermuda":"Atlantic/Bermuda","cv":"Atlantic/Cape_Verde","cape verde":"Atlantic/Cape_Verde","zöld-foki köztársaság":"Atlantic/Cape_Verde","fo":"Atlantic/Faroe",
"faroe islands":"Atlantic/Faroe","feröer szigetek":"Atlantic/Faroe","is":"Atlantic/Reykjavik","iceland":"Atlantic/Reykjavik","izland":"Atlantic/Reykjavik",
"gs":"Atlantic/South_Georgia","south georgia & south sandwich islands":"Atlantic/South_Georgia","déli-georgia és déli-sandwich-szigetek":"Atlantic/South_Georgia",
"sh":"Atlantic/St_Helena","st. helena":"Atlantic/St_Helena","szent ilona":"Atlantic/St_Helena","fk":"Atlantic/Stanley","falkland islands":"Atlantic/Stanley",
"falkland-szigetek":"Atlantic/Stanley","nl":"Europe/Amsterdam","netherlands":"Europe/Amsterdam","hollandia":"Europe/Amsterdam","the netherlands":"Europe/Amsterdam",
"holland":"Europe/Amsterdam","nederland":"Europe/Amsterdam","ad":"Europe/Andorra","andorra":"Europe/Andorra","gr":"Europe/Athens","greece":"Europe/Athens",
"görögország":"Europe/Athens","rs":"Europe/Belgrade","serbia":"Europe/Belgrade","szerbia":"Europe/Belgrade","de":"Europe/Berlin","germany":"Europe/Berlin",
"németország":"Europe/Berlin","deutschland":"Europe/Berlin","sk":"Europe/Bratislava","slovakia":"Europe/Bratislava","szlovákia":"Europe/Bratislava","slovensko":"Europe/Bratislava",
"be":"Europe/Brussels","belgium":"Europe/Brussels","ro":"Europe/Bucharest","romania":"Europe/Bucharest","románia":"Europe/Bucharest","românia":"Europe/Bucharest",
"hu":"Europe/Budapest","hungary":"Europe/Budapest","magyarország":"Europe/Budapest","magyarorszag":"Europe/Budapest","md":"Europe/Chisinau","moldova":"Europe/Chisinau",
"dk":"Europe/Copenhagen","denmark":"Europe/Copenhagen","dánia":"Europe/Copenhagen","danmark":"Europe/Copenhagen","ie":"Europe/Dublin","ireland":"Europe/Dublin",
"írország":"Europe/Dublin","gi":"Europe/Gibraltar","gibraltar":"Europe/Gibraltar","gibraltár":"Europe/Gibraltar","gg":"Europe/Guernsey","guernsey":"Europe/Guernsey",
"fi":"Europe/Helsinki","finland":"Europe/Helsinki","finnország":"Europe/Helsinki","suomi":"Europe/Helsinki","im":"Europe/Isle_of_Man","isle of man":"Europe/Isle_of_Man",
"man-sziget":"Europe/Isle_of_Man","tr":"Europe/Istanbul","türkiye":"Europe/Istanbul","törökország":"Europe/Istanbul","turkey":"Europe/Istanbul","je":"Europe/Jersey",
"jersey":"Europe/Jersey","si":"Europe/Ljubljana","slovenia":"Europe/Ljubljana","szlovénia":"Europe/Ljubljana","slovenija":"Europe/Ljubljana","gb":"Europe/London",
"united kingdom":"Europe/London","egyesült királyság":"Europe/London","uk":"Europe/London","great britain":"Europe/London","england":"Europe/London","scotland":"Europe/London",
"wales":"Europe/London","britain":"Europe/London","nagy-britannia":"Europe/London","anglia":"Europe/London","lu":"Europe/Luxembourg","luxembourg":"Europe/Luxembourg",
"luxemburg":"Europe/Luxembourg","mt":"Europe/Malta","malta":"Europe/Malta","málta":"Europe/Malta","ax":"Europe/Mariehamn","åland islands":"Europe/Mariehamn",
"åland-szigetek":"Europe/Mariehamn","by":"Europe/Minsk","belarus":"Europe/Minsk","belarusz":"Europe/Minsk","mc":"Europe/Monaco","monaco":"Europe/Monaco","no":"Europe/Oslo",
"norway":"Europe/Oslo","norvégia":"Europe/Oslo","norge":"Europe/Oslo","fr":"Europe/Paris","france":"Europe/Paris","franciaország":"Europe/Paris","me":"Europe/Podgorica",
"montenegro":"Europe/Podgorica","montenegró":"Europe/Podgorica","cz":"Europe/Prague","czechia":"Europe/Prague","csehország":"Europe/Prague","czech republic":"Europe/Prague",
"cseh köztársaság":"Europe/Prague","lv":"Europe/Riga","latvia":"Europe/Riga","lettország":"Europe/Riga","it":"Europe/Rome","italy":"Europe/Rome","olaszország":"Europe/Rome",
"italia":"Europe/Rome","sm":"Europe/San_Marino","san marino":"Europe/San_Marino","ba":"Europe/Sarajevo","bosnia & herzegovina":"Europe/Sarajevo",
"bosznia-hercegovina":"Europe/Sarajevo","mk":"Europe/Skopje","north macedonia":"Europe/Skopje","észak-macedónia":"Europe/Skopje","bg":"Europe/Sofia","bulgaria":"Europe/Sofia",
"bulgária":"Europe/Sofia","se":"Europe/Stockholm","sweden":"Europe/Stockholm","svédország":"Europe/Stockholm","sverige":"Europe/Stockholm","ee":"Europe/Tallinn",
"estonia":"Europe/Tallinn","észtország":"Europe/Tallinn","al":"Europe/Tirane","albania":"Europe/Tirane","albánia":"Europe/Tirane","li":"Europe/Vaduz",
"liechtenstein":"Europe/Vaduz","va":"Europe/Vatican","vatican city":"Europe/Vatican","vatikán":"Europe/Vatican","at":"Europe/Vienna","austria":"Europe/Vienna",
"ausztria":"Europe/Vienna","österreich":"Europe/Vienna","osterreich":"Europe/Vienna","lt":"Europe/Vilnius","lithuania":"Europe/Vilnius","litvánia":"Europe/Vilnius",
"pl":"Europe/Warsaw","poland":"Europe/Warsaw","lengyelország":"Europe/Warsaw","polska":"Europe/Warsaw","hr":"Europe/Zagreb","croatia":"Europe/Zagreb",
"horvátország":"Europe/Zagreb","hrvatska":"Europe/Zagreb","ch":"Europe/Zurich","switzerland":"Europe/Zurich","svájc":"Europe/Zurich","schweiz":"Europe/Zurich",
"suisse":"Europe/Zurich","svizzera":"Europe/Zurich","mg":"Indian/Antananarivo","madagascar":"Indian/Antananarivo","madagaszkár":"Indian/Antananarivo","io":"Indian/Chagos",
"british indian ocean territory":"Indian/Chagos","brit indiai-óceáni terület":"Indian/Chagos","cx":"Indian/Christmas","christmas island":"Indian/Christmas",
"karácsony-sziget":"Indian/Christmas","cc":"Indian/Cocos","cocos (keeling) islands":"Indian/Cocos","kókusz (keeling)-szigetek":"Indian/Cocos","km":"Indian/Comoro",
"comoros":"Indian/Comoro","comore-szigetek":"Indian/Comoro","sc":"Indian/Mahe","seychelles":"Indian/Mahe","seychelle-szigetek":"Indian/Mahe","mv":"Indian/Maldives",
"maldives":"Indian/Maldives","maldív-szigetek":"Indian/Maldives","mu":"Indian/Mauritius","mauritius":"Indian/Mauritius","yt":"Indian/Mayotte","mayotte":"Indian/Mayotte",
"re":"Indian/Reunion","réunion":"Indian/Reunion","ws":"Pacific/Apia","samoa":"Pacific/Apia","szamoa":"Pacific/Apia","vu":"Pacific/Efate","vanuatu":"Pacific/Efate",
"tk":"Pacific/Fakaofo","tokelau":"Pacific/Fakaofo","fj":"Pacific/Fiji","fiji":"Pacific/Fiji","fidzsi":"Pacific/Fiji","tv":"Pacific/Funafuti","tuvalu":"Pacific/Funafuti",
"sb":"Pacific/Guadalcanal","solomon islands":"Pacific/Guadalcanal","salamon-szigetek":"Pacific/Guadalcanal","gu":"Pacific/Guam","guam":"Pacific/Guam","mh":"Pacific/Majuro",
"marshall islands":"Pacific/Majuro","marshall-szigetek":"Pacific/Majuro","nr":"Pacific/Nauru","nauru":"Pacific/Nauru","nu":"Pacific/Niue","niue":"Pacific/Niue",
"nf":"Pacific/Norfolk","norfolk island":"Pacific/Norfolk","norfolk-sziget":"Pacific/Norfolk","nc":"Pacific/Noumea","new caledonia":"Pacific/Noumea","új-kaledónia":"Pacific/Noumea",
"as":"Pacific/Pago_Pago","american samoa":"Pacific/Pago_Pago","amerikai szamoa":"Pacific/Pago_Pago","pw":"Pacific/Palau","palau":"Pacific/Palau","pn":"Pacific/Pitcairn",
"pitcairn islands":"Pacific/Pitcairn","pitcairn-szigetek":"Pacific/Pitcairn","ck":"Pacific/Rarotonga","cook islands":"Pacific/Rarotonga","cook-szigetek":"Pacific/Rarotonga",
"mp":"Pacific/Saipan","northern mariana islands":"Pacific/Saipan","északi mariana-szigetek":"Pacific/Saipan","to":"Pacific/Tongatapu","tonga":"Pacific/Tongatapu",
"wf":"Pacific/Wallis","wallis & futuna":"Pacific/Wallis","wallis és futuna":"Pacific/Wallis"
}';
  v_key text;
  v_value text;
  v_zone text;
  v_country text;
  v_named text;
  v_clear boolean := true;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then return null; end if;
  for v_key, v_value in select lower(regexp_replace(field.key, '[\s_-]+', '', 'g')), btrim(field.value) from jsonb_each_text(p_fields) field loop
    if coalesce(v_value, '') = '' then continue; end if;
    if v_key in ('timezone', 'tz', 'időzóna') and public.is_timezone(v_value) then
      if v_named is not null and v_named <> v_value then return null; end if;
      v_named := v_value;
    elsif v_key in ('country', 'countrycode', 'countryname', 'ország', 'országkód') then
      v_zone := v_zones ->> lower(v_value);
      if v_zone is null or (v_country is not null and v_country <> v_zone) then v_clear := false; end if;
      v_country := v_zone;
    end if;
  end loop;
  return coalesce(v_named, case when v_clear then v_country end);
end;
$$;

-- Generated columns and checks run as the writing role, so both writers need execute.
revoke all on function public.is_timezone(text), public.guess_timezone(jsonb) from public, anon, authenticated;
grant execute on function public.is_timezone(text), public.guess_timezone(jsonb) to authenticated, service_role;

alter table public.contacts
  add column timezone text constraint contacts_timezone_valid check (timezone is null or public.is_timezone(timezone)),
  add column timezone_guess text generated always as (public.guess_timezone(custom_fields)) stored;

alter table public.campaigns add column lead_local_time boolean not null default false;

create index campaign_contacts_campaign_due_idx on public.campaign_contacts (campaign_id, next_send_at) where status = 'active';

-- p_now while the window is open on that clock, otherwise its next opening. Same wall-clock test as reserve_campaign_send.
create function public.lead_window_opens(p_now timestamptz, p_zone text, p_days smallint, p_start time, p_end time) returns timestamptz
language plpgsql stable set search_path = ''
as $$
declare
  v_local timestamp;
  v_day date;
  v_opens timestamptz;
begin
  v_local := p_now at time zone p_zone; -- in the body, because the handler below does not cover declarations
  v_day := v_local::date;
  if (p_days & (1 << extract(dow from v_local)::integer)) <> 0 and v_local::time >= p_start and v_local::time < p_end then
    return p_now;
  end if;
  for i in 0..7 loop
    if (p_days & (1 << extract(dow from v_day + i)::integer)) <> 0 then
      v_opens := (v_day + i + p_start) at time zone p_zone;
      if v_opens > p_now then return v_opens; end if;
    end if;
  end loop;
  return p_now + interval '1 day';
exception when invalid_parameter_value then
  -- An unreadable campaign timezone must not stop the queue for everyone; the sender decides that row.
  return p_now;
end;
$$;
revoke all on function public.lead_window_opens(timestamptz, text, smallint, time, time) from public, anon, authenticated;
grant execute on function public.lead_window_opens(timestamptz, text, smallint, time, time) to service_role;

-- From 20260101006900. Email steps of leads outside their own window move to its next opening first, so they never fill a batch.
create or replace function public.claim_campaign_work(batch integer, supports_branch boolean) returns setof public.campaign_contacts
language sql security invoker set search_path = ''
as $$
  with dispatch as materialized (
    select singleton from public.campaign_dispatch_control where singleton and not held for share
  ), due as (
    -- One bounded index range per campaign, so a tick costs nothing extra while no campaign uses lead time.
    select cc.id, cc.contact_id, c.organization_id, c.timezone, c.send_days, c.send_start, c.send_end
    from public.campaigns c
    cross join lateral (
      select q.id, q.contact_id
      from public.campaign_contacts q
      where q.campaign_id = c.id and q.organization_id = c.organization_id and q.status = 'active' and q.next_send_at <= now()
        and exists (
          select 1 from public.campaign_steps step
          where step.campaign_id = q.campaign_id and step.organization_id = q.organization_id
            and step.position = q.current_step and step.type = 'email'
        )
      order by q.next_send_at
      limit 1000
      for update of q skip locked
    ) cc
    where c.lead_local_time and c.status = 'active' and batch > 0 and exists (select 1 from dispatch)
  ), closed as (
    select due.id, w.opens
    from due
    join public.contacts contact on contact.id = due.contact_id and contact.organization_id = due.organization_id
    cross join lateral (select public.lead_window_opens(now(), coalesce(contact.timezone, contact.timezone_guess, due.timezone),
      due.send_days, due.send_start, due.send_end) as opens) w
    where w.opens > now()
  )
  update public.campaign_contacts cc set next_send_at = closed.opens
  from closed where cc.id = closed.id;

  with dispatch as materialized (
    select singleton from public.campaign_dispatch_control where singleton and not held for share
  ), due as (
    select cc.id
    from public.campaign_contacts cc
    join public.campaigns c on c.id = cc.campaign_id and c.organization_id = cc.organization_id
    where c.status = 'active' and cc.status = 'active' and cc.next_send_at <= now()
      and exists (select 1 from dispatch)
      and (supports_branch or not exists (
        select 1 from public.campaign_steps step
        where step.campaign_id = c.id and step.organization_id = c.organization_id and step.type = 'branch'
      ))
      and (not c.lead_local_time or not exists (
        select 1 from public.campaign_steps step
        join public.contacts contact on contact.id = cc.contact_id and contact.organization_id = cc.organization_id
        where step.campaign_id = cc.campaign_id and step.organization_id = cc.organization_id
          and step.position = cc.current_step and step.type = 'email'
          and public.lead_window_opens(now(), coalesce(contact.timezone, contact.timezone_guess, c.timezone),
            c.send_days, c.send_start, c.send_end) > now()
      ))
    order by cc.next_send_at
    limit greatest(batch, 0)
    for update of cc skip locked
  )
  update public.campaign_contacts cc
  set next_send_at = now() + interval '10 minutes'
  from due where cc.id = due.id
  returning cc.*;
$$;

-- From 20260101006800. The window and p_window_day follow the lead's clock when the switch is on; daily counts keep the campaign and mailbox days.
create or replace function public.reserve_campaign_send(
  p_org uuid, p_campaign uuid, p_enrollment uuid, p_lease timestamptz, p_position integer,
  p_mailbox uuid, p_step uuid, p_recipient text, p_message uuid, p_subject text,
  p_mailbox_cap integer, p_instance_cap integer,
  p_variant uuid default null, p_rfc_message_id text default null, p_window_day date default null
) returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_campaign public.campaigns;
  v_mailbox public.mailboxes;
  v_contact uuid;
  v_now timestamptz;
  v_mailbox_day timestamptz;
  v_campaign_day timestamptz;
  v_local timestamp;
  v_zone text;
  v_band text;
  v_gap double precision;
  v_mailbox_cap integer;
begin
  select * into v_campaign from public.campaigns
  where id = p_campaign and organization_id = p_org for update;
  if not found or v_campaign.status <> 'active' then return false; end if;

  select * into v_mailbox from public.mailboxes
  where id = p_mailbox and organization_id = p_org and status = 'active' for update;
  if not found then return false; end if;

  if v_mailbox.provider = 'resend' then
    perform pg_advisory_xact_lock(hashtext('demail:resend-campaign-cap')::bigint);
  end if;
  v_zone := v_campaign.timezone;
  if v_campaign.lead_local_time then
    select coalesce(contact.timezone, contact.timezone_guess, v_campaign.timezone) into v_zone
    from public.campaign_contacts enrollment
    join public.contacts contact on contact.id = enrollment.contact_id and contact.organization_id = enrollment.organization_id
    where enrollment.id = p_enrollment and enrollment.organization_id = p_org and enrollment.campaign_id = p_campaign;
    if not found then return false; end if;
  end if;
  v_now := clock_timestamp();
  v_local := v_now at time zone v_zone;
  v_mailbox_day := date_trunc('day', v_now at time zone v_mailbox.timezone) at time zone v_mailbox.timezone;
  v_campaign_day := date_trunc('day', v_now at time zone v_campaign.timezone) at time zone v_campaign.timezone;
  if (v_campaign.send_days & (1 << extract(dow from v_local)::integer)) = 0 or
     v_local::time < v_campaign.send_start or v_local::time >= v_campaign.send_end or
     (p_window_day is not null and p_window_day <> v_local::date) then
    return false;
  end if;
  select band into v_band from public.mailbox_health where mailbox_id = p_mailbox and organization_id = p_org;
  if v_band = 'paused' then return false; end if;
  v_gap := v_mailbox.min_gap_seconds::double precision * case when v_band = 'throttled' then 2 else 1 end;
  if p_mailbox_cap is null or p_mailbox_cap < 1 then return false; end if;
  v_mailbox_cap := least(p_mailbox_cap, v_mailbox.daily_limit);
  if v_band = 'throttled' then v_mailbox_cap := greatest(1, v_mailbox_cap / 2); end if;

  select enrollment.contact_id into v_contact
  from public.campaign_contacts enrollment
  join public.contacts contact on contact.id = enrollment.contact_id and contact.organization_id = enrollment.organization_id
  join public.campaign_steps step on step.campaign_id = enrollment.campaign_id and step.organization_id = enrollment.organization_id
    and step.id = p_step and step.position = enrollment.current_step and step.type = 'email'
  join public.campaign_mailboxes assignment on assignment.campaign_id = enrollment.campaign_id
    and assignment.organization_id = enrollment.organization_id and assignment.mailbox_id = p_mailbox
  join public.mailboxes mailbox on mailbox.id = assignment.mailbox_id and mailbox.organization_id = assignment.organization_id
  where enrollment.id = p_enrollment and enrollment.organization_id = p_org and enrollment.campaign_id = p_campaign
    and enrollment.status = 'active' and enrollment.current_step = p_position
    and enrollment.next_send_at = p_lease and p_lease > clock_timestamp()
    and mailbox.status = 'active' and contact.email = p_recipient
    and contact.subscribed and contact.verify_status is distinct from 'invalid'
    and not exists (
      select 1 from public.suppressed_recipients suppression
      where suppression.organization_id = p_org and lower(suppression.email) = lower(p_recipient)
        and (suppression.expires_at is null or suppression.expires_at > now())
    )
  for update of enrollment;
  if not found then return false; end if;

  if (
    select count(*) from public.messages
    where organization_id = p_org and mailbox_id = p_mailbox
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) >= v_mailbox_day
  ) >= v_mailbox_cap then return false; end if;

  if v_gap > 0 and exists (
    select 1 from public.messages
    where organization_id = p_org and mailbox_id = p_mailbox
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) > v_now - make_interval(secs => v_gap)
  ) then return false; end if;

  if v_campaign.daily_limit is not null and (
    select count(*) from public.messages
    where organization_id = p_org and campaign_id = p_campaign
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) >= v_campaign_day
  ) >= v_campaign.daily_limit then return false; end if;

  if v_mailbox.provider = 'resend' and (p_instance_cap is null or p_instance_cap < 1 or (
    select count(*) from public.messages message
    left join public.mailboxes sender on sender.id = message.mailbox_id and sender.organization_id = message.organization_id
    where (message.status = 'sent' and message.resend_id is not null
      or (message.status = 'queued' or (message.status = 'failed' and message.error = 'Provider delivery could not be confirmed.'))
        and sender.provider = 'resend')
      and coalesce(message.sent_at, message.created_at) >= (date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC')
  ) >= p_instance_cap) then return false; end if;

  insert into public.messages (id, organization_id, campaign_id, contact_id, step_id, mailbox_id, status,
    rfc_message_id, idempotency_key, subject, variant_id)
  values (p_message, p_org, p_campaign, v_contact, p_step, p_mailbox, 'queued',
    p_rfc_message_id, p_enrollment::text || ':' || p_position::text, p_subject, p_variant)
  on conflict (idempotency_key) do nothing;
  return found;
end;
$$;

-- How the campaign's active leads would be timed: a set timezone, a guessed one, or the campaign's.
create function public.campaign_lead_timezones(p_org uuid, p_campaign uuid)
returns table (known bigint, guessed bigint, missing bigint)
language sql stable security invoker set search_path = ''
as $$
  select count(*) filter (where contact.timezone is not null),
    count(*) filter (where contact.timezone is null and contact.timezone_guess is not null),
    count(*) filter (where contact.timezone is null and contact.timezone_guess is null)
  from public.campaign_contacts enrollment
  join public.contacts contact on contact.id = enrollment.contact_id and contact.organization_id = enrollment.organization_id
  where enrollment.organization_id = p_org and enrollment.campaign_id = p_campaign and enrollment.status = 'active';
$$;
revoke all on function public.campaign_lead_timezones(uuid, uuid) from public, anon, authenticated;
grant execute on function public.campaign_lead_timezones(uuid, uuid) to authenticated, service_role;

-- From 20260101007400, with the timezone column. A name this database does not know is dropped instead of failing the batch.
create or replace function public.import_contact_batch(p_org uuid, p_rows jsonb)
returns table (created integer, updated integer, skipped integer)
language plpgsql security invoker set search_path = ''
as $$
declare
  candidate record;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise sqlstate 'PT400' using message = 'Expected up to 500 contact rows';
  end if;
  if current_user <> 'service_role' and not public.is_org_member(p_org) then
    raise insufficient_privilege using message = 'Workspace access required';
  end if;

  created := 0;
  updated := 0;
  skipped := 0;
  for candidate in
    select lower(btrim(row.email)) as email, nullif(row.first_name, '') as first_name,
      nullif(row.last_name, '') as last_name, nullif(row.company, '') as company,
      nullif(row.phone, '') as phone, coalesce(row.custom, '{}'::jsonb) as custom,
      case when public.is_timezone(row.timezone) then row.timezone end as timezone
    from jsonb_to_recordset(p_rows) as row(email text, first_name text, last_name text, company text, phone text, custom jsonb, timezone text)
    order by 1
  loop
    if exists (
      select 1 from public.suppressed_recipients suppressed
      where suppressed.organization_id = p_org and lower(suppressed.email) = candidate.email
        and (suppressed.expires_at is null or suppressed.expires_at > now())
    ) then
      skipped := skipped + 1;
      continue;
    end if;

    insert into public.contacts (organization_id, email, first_name, last_name, company, phone, custom_fields, timezone)
    values (p_org, candidate.email, candidate.first_name, candidate.last_name, candidate.company, candidate.phone, candidate.custom, candidate.timezone)
    on conflict (organization_id, lower(email)) do nothing;
    if found then
      created := created + 1;
      continue;
    end if;

    update public.contacts contact
    set first_name = coalesce(candidate.first_name, contact.first_name),
        last_name = coalesce(candidate.last_name, contact.last_name),
        company = coalesce(candidate.company, contact.company),
        phone = coalesce(candidate.phone, contact.phone),
        timezone = coalesce(candidate.timezone, contact.timezone),
        custom_fields = contact.custom_fields || candidate.custom
    where contact.organization_id = p_org and lower(contact.email) = candidate.email;
    if found then
      updated := updated + 1;
    else
      skipped := skipped + 1;
    end if;
  end loop;
  return next;
end;
$$;
