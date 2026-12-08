#!/usr/bin/env node
/**
 * Two winter articles (Stand 8. Dezember 2026), each with an interactive tool:
 *   1. Reifendruck im Winter – Kälte-Rechner          (widget: reifendruck-rechner)
 *   2. Bremsweg auf Schnee und Eis – Bremsweg-Rechner  (widget: bremsweg-rechner)
 *
 *   node scripts/seed-blogs-reifendruck-bremsweg-2026.mjs --dry            # print, write nothing
 *   node scripts/seed-blogs-reifendruck-bremsweg-2026.mjs                  # upsert both by slug
 *   node scripts/seed-blogs-reifendruck-bremsweg-2026.mjs --link-existing  # also add "Weiterlesen"
 *        links to the new articles in the related winter articles (once)
 *
 * Sources for the numbers in the text:
 *  - ~0,1 bar per 10 °C, check every two weeks, measure cold: Continental
 *    (continental-tires.com, "Reifendruck im Winter").
 *  - Tread depth vs braking (185/65 R15 winter tyres, 8 → 4 → 2 mm): ADAC
 *    ("Profiltiefe: Test zeigt, wie gefährlich abgefahrene Reifen sind").
 *  - Summer tyres on snow ≈ double braking distance: Continental test,
 *    reported by AUTO BILD.
 * The widgets need the frontend PR that registers them; without it the widget
 * block simply renders nothing and the article still reads complete.
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import Blog from "../src/models/Blog.js";

dotenv.config();

const h2 = (text) => ({ type: "heading", level: "h2", text });
const h3 = (text) => ({ type: "heading", level: "h3", text });
const p = (text) => ({ type: "paragraph", text });
const ul = (items) => ({ type: "list", style: "ul", items });
const ol = (items) => ({ type: "list", style: "ol", items });
const widget = (name) => ({ type: "widget", widget: name });

const SLUG_DRUCK = "reifendruck-winter-kaelte-rechner-2026";
const SLUG_BREMS = "bremsweg-schnee-eis-winterreifen-rechner-2026";

// existing articles (internal links)
const L = {
  pflicht: "/artikel/winterreifenpflicht-2026-alpine-symbol-bussgeld",
  adac: "/artikel/adac-winterreifentest-2026-testsieger",
  ganzjahr: "/artikel/ganzjahresreifen-oder-winterreifen-2026",
  check: "/artikel/reifencheck-2026-reifen-selbst-pruefen-checkliste",
  alter: "/artikel/wie-alt-duerfen-winterreifen-sein-dot-nummer-reifenalter",
  preis: "/artikel/winterreifen-guenstig-kaufen-preisverlauf-preisalarm-2026",
  index: "/artikel/lastindex-geschwindigkeitsindex-winterreifen-91h-94v-xl",
};

const posts = [
  // ------------------------------------------------------------------ 1
  {
    slug: SLUG_DRUCK,
    coverImage: "/images/blogs/reifendruck-winter-kaelte-rechner-2026.webp",
    title: "Reifendruck im Winter 2026: Wie viel bar bei Kälte? (mit Rechner)",
    metaDescription:
      "Reifendruck im Winter: Pro 10 °C fehlen rund 0,1 bar. Mit Rechner: So viel bar brauchen Winterreifen, richtig messen und warum die Warnleuchte morgens angeht.",
    tags: [
      "Reifendruck",
      "Reifendruck Winter",
      "Winterreifen",
      "Reifendruck Rechner",
      "Reifendruckkontrolle",
      "Ratgeber",
    ],
    contentBlocks: [
      [
        p(
          "Stand: 8. Dezember 2026. Der erste richtige Frost ist da – und bei vielen Autos leuchtet morgens plötzlich die Reifendruck-Warnung. Ein Loch ist meistens nicht der Grund. Kalte Luft braucht weniger Platz als warme, deshalb sinkt der Reifendruck, sobald die Temperatur fällt. Wer seine Reifen im Herbst bei 15 Grad aufgepumpt hat, fährt im Dezember oft mit spürbar zu wenig Druck."
        ),
        p(
          "In diesem Ratgeber erfahren Sie, wie viel bar Winterreifen brauchen, wie stark die Kälte den Reifendruck senkt und wie Sie an der Tankstelle richtig nachfüllen. Mit unserem Reifendruck-Rechner sehen Sie sofort, was Sie einfüllen sollten – passend zu Ihrem Auto und der Temperatur draußen."
        ),
      ],
      [
        h2("Kurz erklärt: Reifendruck im Winter"),
        ul([
          "Pro 10 °C weniger sinkt der Reifendruck um etwa 0,1 bar (Faustregel der Reifenhersteller).",
          "Maßgeblich ist der Wert Ihres Autoherstellers – er steht im Tankdeckel, in der Fahrertür oder in der Betriebsanleitung.",
          "Nennt der Hersteller einen eigenen Winterwert, gilt dieser. Häufig sind es 0,2 bar mehr als im Sommer.",
          "Immer bei kalten Reifen messen, am besten vor der ersten Fahrt oder nach mehreren Stunden Standzeit.",
          "Im Winter alle zwei Wochen prüfen – und nach jedem starken Temperatursturz.",
        ]),
      ],
      [
        h2("Reifendruck-Rechner: So viel müssen Sie bei Kälte pumpen"),
        p(
          "Tragen Sie den Herstellerwert, die Temperatur beim Pumpen und die Temperatur draußen ein. Der Rechner zeigt, wie viel Druck Ihre Reifen draußen wirklich haben – und welchen Wert Sie an der Säule einstellen müssen, damit er draußen wieder stimmt."
        ),
        widget("reifendruck-rechner"),
        p(
          "Ein Beispiel: Ihr Auto braucht laut Aufkleber 2,3 bar. Sie pumpen in der Tiefgarage bei 15 °C genau 2,3 bar auf. Morgens bei −5 °C hat der Reifen dann nur noch etwa 2,1 bar. Damit es draußen wieder 2,3 bar sind, sollten Sie in der warmen Garage rund 2,5 bis 2,6 bar einfüllen."
        ),
      ],
      [
        h2("Warum sinkt der Reifendruck bei Kälte?"),
        p(
          "Luft dehnt sich bei Wärme aus und zieht sich bei Kälte zusammen. Im geschlossenen Reifen bedeutet das: Wird es kälter, sinkt der Druck – obwohl keine Luft entweicht. Physikalisch steckt das Gasgesetz von Gay-Lussac dahinter. Für normale Pkw-Reifen ergibt sich daraus die bekannte Faustregel von rund 0,1 bar pro 10 Grad."
        ),
        p(
          "Dazu kommt: Jeder Reifen verliert auch ohne Schaden langsam etwas Luft, typischerweise einige Zehntel bar über mehrere Monate. Wer im Oktober zum Reifenwechsel war und seitdem nicht nachgemessen hat, hat im Dezember oft beide Effekte gleichzeitig."
        ),
        h3("Warum geht die Reifendruck-Warnleuchte morgens an?"),
        p(
          "Seit November 2014 haben alle Neuwagen in der EU ein Reifendruck-Kontrollsystem (RDKS). Es meldet sich, wenn der Druck unter eine Schwelle fällt. Nach einer kalten Nacht ist das oft der Fall – nach einigen Kilometern erwärmen sich die Reifen, der Druck steigt wieder und die Leuchte geht aus. Das ist ein klares Zeichen: Der Druck ist im kalten Zustand zu niedrig und sollte korrigiert werden. Bei Autos mit indirektem System (über die ABS-Sensoren) müssen Sie das System nach dem Aufpumpen im Menü neu anlernen."
        ),
      ],
      [
        h2("Was passiert bei zu wenig Reifendruck im Winter?"),
        ul([
          "Längerer Bremsweg und schwammiges Fahrverhalten – gerade auf nasser und glatter Straße.",
          "Die Lamellen der Winterreifen arbeiten schlechter, der Grip auf Schnee lässt nach.",
          "Höherer Verbrauch durch mehr Rollwiderstand.",
          "Mehr Verschleiß an den Reifenschultern – die Reifen halten weniger Jahre.",
          "Bei deutlichem Unterdruck: Der Reifen walkt und erhitzt sich auf der Autobahn stark.",
        ]),
        p(
          "Wie stark ein schlechter Reifenzustand den Bremsweg verlängert, zeigt unser [Bremsweg-Rechner für Schnee und Eis](/artikel/" +
            SLUG_BREMS +
            ")."
        ),
      ],
      [
        h2("Reifendruck an der Tankstelle richtig messen – Schritt für Schritt"),
        ol([
          "Herstellerwert nachsehen: Aufkleber im Tankdeckel oder in der Fahrertür. Achten Sie auf den Wert für Ihre Reifengröße und Beladung (halb oder voll beladen).",
          "Möglichst kalt messen: Die nächste Tankstelle nach wenigen Kilometern ist in Ordnung. Nach längerer Autobahnfahrt zeigt das Gerät zu viel an.",
          "Ventilkappe abschrauben, Füllgerät fest aufsetzen und den Wert ablesen.",
          "Auf den Zielwert auffüllen – bei warmer Halle oder warmen Reifen etwas mehr (siehe Rechner).",
          "Warme Reifen nie auf den Normalwert ablassen: Sobald sie abkühlen, ist der Druck zu niedrig.",
          "Ventilkappe wieder aufschrauben – sie schützt das Ventil vor Schmutz und Feuchtigkeit.",
          "Reserverad oder Notrad nicht vergessen, falls vorhanden.",
        ]),
      ],
      [
        h2("Brauchen Winterreifen mehr Druck als Sommerreifen?"),
        p(
          "Nicht automatisch. Grundsätzlich gilt der Wert, den Ihr Fahrzeughersteller für die montierte Reifengröße angibt. Viele Hersteller nennen aber für Winterreifen ausdrücklich einen etwas höheren Wert – häufig 0,2 bar mehr. Steht dazu nichts auf dem Aufkleber, halten Sie den normalen Wert ein und gleichen die Kälte aus, wie oben beschrieben."
        ),
        p(
          "Ein Tipp aus der Praxis: Ein leicht erhöhter Druck (bis etwa 0,2 bar über dem Herstellerwert) schadet nicht und gleicht kalte Nächte aus. Deutlich zu viel Druck verringert dagegen die Aufstandsfläche und damit den Grip."
        ),
      ],
      [
        h2("Reifendruck und Reifenzustand: Was Sie sonst prüfen sollten"),
        p(
          "Wer den Druck prüft, sollte gleich einen Blick auf Profil und Alter werfen. Gesetzlich sind 1,6 mm Profil vorgeschrieben, der ADAC empfiehlt Winterreifen aber schon bei 4 mm zu ersetzen. Wie alt Ihre Reifen sind, verrät die DOT-Nummer – mehr dazu im Ratgeber [Wie alt dürfen Winterreifen sein?](" +
            L.alter +
            "). Eine komplette Checkliste in fünf Minuten finden Sie im [Reifencheck 2026](" +
            L.check +
            ")."
        ),
        p(
          "Sind die Reifen am Ende, lohnt der Preisvergleich: Auf Reifexa sehen Sie für jede Größe die Angebote mehrerer Shops, den Preisverlauf und können sich per Preisalarm benachrichtigen lassen – siehe [Winterreifen günstig kaufen](" +
            L.preis +
            ")."
        ),
      ],
      [
        h2("Häufige Fragen zum Reifendruck im Winter"),
        h3("Wie viel bar brauchen Winterreifen?"),
        p(
          "So viel, wie Ihr Autohersteller für die Reifengröße angibt – bei den meisten Pkw zwischen 2,0 und 2,8 bar. Gibt es einen eigenen Winterwert, gilt dieser. Bei Frost sollten Sie in einer warmen Halle etwas mehr einfüllen, damit der Wert draußen stimmt."
        ),
        h3("Wie viel Druck verliert ein Reifen pro Grad?"),
        p(
          "Etwa 0,01 bar pro Grad, also rund 0,1 bar pro 10 °C. Von 20 °C im Herbst auf −10 °C im Winter sind das schon etwa 0,3 bar."
        ),
        h3("Wie oft sollte ich den Reifendruck im Winter prüfen?"),
        p(
          "Alle zwei Wochen und zusätzlich nach einem starken Kälteeinbruch. Ein Reifendruck-Kontrollsystem ersetzt die Messung nicht – es warnt erst, wenn deutlich Druck fehlt."
        ),
        h3("Soll ich nach der Fahrt Luft ablassen, wenn der Druck zu hoch ist?"),
        p(
          "Nein. Warme Reifen zeigen immer mehr Druck an. Wer dann ablässt, hat nach dem Abkühlen zu wenig Luft im Reifen."
        ),
        h3("Hilft Stickstoff gegen Druckverlust bei Kälte?"),
        p(
          "Kaum. Stickstoff verhält sich bei Temperaturänderungen fast genauso wie normale Luft, die ohnehin zu rund 78 Prozent aus Stickstoff besteht. Regelmäßiges Prüfen bringt mehr."
        ),
      ],
    ],
  },

  // ------------------------------------------------------------------ 2
  {
    slug: SLUG_BREMS,
    coverImage: "/images/blogs/bremsweg-schnee-eis-rechner-2026.webp",
    title: "Bremsweg auf Schnee & Eis 2026: Winter- vs. Sommerreifen (mit Rechner)",
    metaDescription:
      "Bremsweg auf Schnee: Mit Sommerreifen etwa doppelt so lang wie mit Winterreifen. Rechner für Schnee, Eis und Nässe plus ADAC-Werte zur Profiltiefe.",
    tags: [
      "Bremsweg",
      "Bremsweg Schnee",
      "Bremsweg berechnen",
      "Winterreifen",
      "Profiltiefe",
      "Ratgeber",
    ],
    contentBlocks: [
      [
        p(
          "Stand: 8. Dezember 2026. Auf Schnee und Eis entscheiden wenige Meter, ob ein Auto rechtzeitig steht. Wie lang der Bremsweg wird, hängt vor allem von zwei Dingen ab, die Sie selbst in der Hand haben: der Geschwindigkeit und den Reifen. Mit Sommerreifen braucht ein Auto auf Schnee etwa doppelt so viel Weg wie mit Winterreifen – und auch abgefahrene Winterreifen verlieren deutlich an Grip."
        ),
        p(
          "Mit unserem Bremsweg-Rechner sehen Sie, wie weit Ihr Auto bei Schnee, Eis oder Nässe bis zum Stillstand rutscht – je nach Tempo, Reifenart und Profiltiefe. Dazu erklären wir die Fahrschul-Formel und was die Tests von ADAC und Reifenherstellern zeigen."
        ),
      ],
      [
        h2("Das Wichtigste in Kürze"),
        ul([
          "Anhalteweg = Reaktionsweg + Bremsweg. In einer Sekunde Reaktionszeit fahren Sie bei 50 km/h schon rund 14 Meter.",
          "Auf Schnee brauchen Sommerreifen etwa den doppelten Bremsweg von Winterreifen (Continental-Test, berichtet von AUTO BILD).",
          "Der Bremsweg wächst mit dem Quadrat der Geschwindigkeit: Doppeltes Tempo heißt rund vierfacher Bremsweg.",
          "Laut ADAC bremsen Winterreifen mit 4 mm Profil auf Schnee schon rund 12 Prozent schlechter, mit 2 mm rund 20 Prozent.",
          "Der ADAC empfiehlt, Winterreifen bei 4 mm Restprofil zu ersetzen – gesetzlich erlaubt sind 1,6 mm.",
        ]),
      ],
      [
        h2("Bremsweg-Rechner: Ihr Anhalteweg bei Schnee, Eis und Nässe"),
        p(
          "Wählen Sie Geschwindigkeit, Straßenzustand, Ihre Reifen und die Profiltiefe. Die Balken zeigen direkt, wie viel länger der Weg mit Ganzjahres- oder Sommerreifen ist."
        ),
        widget("bremsweg-rechner"),
        p(
          "Die Werte sind Richtwerte aus typischen Reibwerten, abgeglichen mit veröffentlichten Messungen. Der echte Bremsweg hängt außerdem von Auto, Reifenmodell, Beladung, ABS und Temperatur ab. Die Unterschiede zwischen den Reifenarten bleiben aber dieselben."
        ),
      ],
      [
        h2("So berechnen Sie den Bremsweg – die Fahrschul-Formel"),
        p(
          "In der Fahrschule lernt man eine einfache Faustformel. Sie gilt für eine trockene Straße und dient zum Vergleich:"
        ),
        ul([
          "Reaktionsweg = (Geschwindigkeit ÷ 10) × 3 – bei 50 km/h also 15 Meter.",
          "Bremsweg (normale Bremsung) = (Geschwindigkeit ÷ 10)² – bei 50 km/h also 25 Meter.",
          "Bremsweg (Gefahrenbremsung) = (Geschwindigkeit ÷ 10)² ÷ 2 – bei 50 km/h also 12,5 Meter.",
          "Anhalteweg = Reaktionsweg + Bremsweg – bei 50 km/h und normaler Bremsung 40 Meter.",
        ]),
        p(
          "Auf Schnee und Eis greift diese Formel zu kurz. Die Reifen übertragen dort nur einen Bruchteil der Bremskraft, deshalb wird der Bremsweg um ein Vielfaches länger. Genau dafür ist unser Rechner gedacht: Er rechnet mit der Haftung je Straßenzustand und Reifenart."
        ),
      ],
      [
        h2("Winterreifen gegen Sommerreifen auf Schnee"),
        p(
          "Winterreifen haben eine weichere Gummimischung, die auch bei Kälte elastisch bleibt, und viele feine Lamellen. Sie verzahnen sich mit dem Schnee – Schnee haftet am Schnee besser als Gummi auf Schnee. Sommerreifen werden unter etwa 7 °C hart und haben kaum Lamellen. Das Ergebnis: Bei einem Bremstest von Continental, über den AUTO BILD berichtet hat, stand das Auto mit Winterreifen nach rund 31 Metern, mit Sommerreifen erst nach etwa 62 Metern – an der Stelle, an der der Winterreifen schon stand, war das Auto mit Sommerreifen noch rund 35 km/h schnell."
        ),
        p(
          "Bei Schnee, Eis oder Schneematsch sind Sommerreifen in Deutschland ohnehin nicht erlaubt (situative Winterreifenpflicht, Alpine-Symbol vorgeschrieben). Wer erwischt wird, zahlt ab 60 Euro und bekommt einen Punkt in Flensburg. Alle Regeln stehen im Ratgeber [Winterreifenpflicht 2026](" +
            L.pflicht +
            ")."
        ),
        h3("Und Ganzjahresreifen?"),
        p(
          "Gute Ganzjahresreifen mit Alpine-Symbol sind erlaubt und auf Schnee deutlich besser als Sommerreifen. An einen guten Winterreifen kommen sie bei Schnee und Eis aber meist nicht ganz heran. Für wen sie sich trotzdem lohnen, zeigt unser Vergleich [Ganzjahresreifen oder Winterreifen?](" +
            L.ganzjahr +
            ")."
        ),
      ],
      [
        h2("Profiltiefe: Wie stark abgefahrene Reifen den Bremsweg verlängern"),
        p(
          "Der ADAC hat fünf Winterreifenmodelle in der Größe 185/65 R15 neu (rund 8 mm), mit 4 mm und mit 2 mm Restprofil getestet. Die Ergebnisse:"
        ),
        ul([
          "Bremsen auf Schnee: mit 4 mm rund 12 Prozent schlechter, mit 2 mm rund 20 Prozent längerer Bremsweg.",
          "Traktion auf Schnee: mit 4 mm rund 9 Prozent, mit 2 mm rund 16 Prozent weniger.",
          "Bremsen auf nasser Straße: mit 4 mm kaum verändert, mit 2 mm rund 17 Prozent länger (im Schnitt 37,3 statt 31,9 Meter).",
          "Aquaplaning: Schon mit 4 mm schwimmt der Reifen deutlich früher auf.",
        ]),
        p(
          "Deshalb empfiehlt der ADAC, Winterreifen bei 4 mm zu wechseln. Messen können Sie das mit einem Profiltiefenmesser oder mit einer 1-Euro-Münze: Verschwindet der goldene Rand im Profil, sind noch etwa 3 mm vorhanden – dann wird es Zeit für neue Reifen."
        ),
      ],
      [
        h2("Was den Bremsweg im Winter sonst noch verlängert"),
        ul([
          "Zu wenig Reifendruck: Bei Frost fehlen schnell 0,2 bis 0,3 bar. Prüfen Sie mit unserem [Reifendruck-Rechner](/artikel/" +
            SLUG_DRUCK +
            "), was Sie einfüllen sollten.",
          "Alte Reifen: Gummi härtet mit den Jahren aus, auch bei gutem Profil. Ab etwa sechs bis acht Jahren lässt der Grip spürbar nach.",
          "Beladung: Ein voll beladenes Auto braucht länger zum Anhalten.",
          "Ablenkung und Müdigkeit: Jede halbe Sekunde längere Reaktion kostet bei 50 km/h rund 7 Meter.",
          "Vereiste Scheiben: Wer Gefahren später sieht, bremst später.",
        ]),
      ],
      [
        h2("Neue Winterreifen? So finden Sie das beste Angebot"),
        p(
          "Wenn der Rechner zeigt, dass Ihre Reifen am Limit sind: Auf Reifexa vergleichen Sie Winterreifen in Ihrer Größe bei mehreren Shops, sehen den Preisverlauf und die Noten aus dem [ADAC Winterreifentest 2026](" +
            L.adac +
            "). Welche Größe Ihr Auto braucht, finden Sie in der Produktsuche über „Nach Auto“ – Marke und Modell eingeben, Größe antippen, fertig. Auch [Last- und Geschwindigkeitsindex](" +
            L.index +
            ") sollten zum Fahrzeugschein passen."
        ),
      ],
      [
        h2("Häufige Fragen zum Bremsweg im Winter"),
        h3("Wie lang ist der Bremsweg auf Schnee bei 50 km/h?"),
        p(
          "Mit guten Winterreifen etwa 30 Meter reiner Bremsweg, dazu rund 14 Meter Reaktionsweg – zusammen also rund 45 Meter. Mit Sommerreifen ist der Bremsweg etwa doppelt so lang."
        ),
        h3("Wie lang ist der Bremsweg auf Eis?"),
        p(
          "Auf Glatteis kann der Bremsweg ein Vielfaches des Wertes auf trockener Straße betragen. Selbst mit Winterreifen gilt: Tempo deutlich reduzieren und viel Abstand halten."
        ),
        h3("Wie berechnet man den Bremsweg?"),
        p(
          "Mit der Fahrschul-Formel: Bremsweg = (Geschwindigkeit ÷ 10)², Reaktionsweg = (Geschwindigkeit ÷ 10) × 3. Für Schnee und Eis ist die Formel zu optimistisch – nutzen Sie dafür unseren Rechner oben."
        ),
        h3("Ab wie viel mm Profil sollte ich Winterreifen wechseln?"),
        p(
          "Gesetzlich ab 1,6 mm, empfohlen ab 4 mm. Darunter wird der Bremsweg auf Schnee und Nässe messbar länger."
        ),
        h3("Bremsen Ganzjahresreifen schlechter als Winterreifen?"),
        p(
          "Auf Schnee und Eis meist etwas schlechter als gute Winterreifen, aber deutlich besser als Sommerreifen. Für Vielfahrer in schneereichen Regionen bleiben Winterreifen die sicherere Wahl."
        ),
      ],
    ],
  },
];

// "Weiterlesen" block for related existing articles
const readMore = [
  h2("Weiterlesen"),
  ul([
    `[Reifendruck im Winter: Wie viel bar bei Kälte? (mit Rechner)](/artikel/${SLUG_DRUCK})`,
    `[Bremsweg auf Schnee & Eis: Winter- vs. Sommerreifen (mit Rechner)](/artikel/${SLUG_BREMS})`,
  ]),
];
const EXISTING = [
  "winterreifenpflicht-2026-alpine-symbol-bussgeld",
  "ganzjahresreifen-oder-winterreifen-2026",
  "reifencheck-2026-reifen-selbst-pruefen-checkliste",
  "wie-alt-duerfen-winterreifen-sein-dot-nummer-reifenalter",
];

const dry = process.argv.includes("--dry");
const linkExisting = process.argv.includes("--link-existing");

if (dry) {
  for (const post of posts) {
    const words = JSON.stringify(post.contentBlocks).split(/\s+/).length;
    console.log(`\n=== ${post.slug}\n${post.title}\n${post.metaDescription} (${post.metaDescription.length} chars)\n~${words} words, ${post.contentBlocks.length} sections`);
  }
  if (linkExisting) console.log(`\nWould add "Weiterlesen" to: ${EXISTING.join(", ")}`);
  process.exit(0);
}

await mongoose.connect(process.env.MONGODB_URI);
for (const post of posts) {
  const res = await Blog.findOneAndUpdate(
    { slug: post.slug },
    { $set: post },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  console.log(`✔ ${res.slug}`);
}
if (linkExisting) {
  for (const slug of EXISTING) {
    const blog = await Blog.findOne({ slug });
    if (!blog) {
      console.log(`– ${slug} not found, skipped`);
      continue;
    }
    if (JSON.stringify(blog.contentBlocks || []).includes(SLUG_DRUCK)) {
      console.log(`= ${slug} already links, skipped`);
      continue;
    }
    blog.contentBlocks = [...(blog.contentBlocks || []), readMore];
    blog.markModified("contentBlocks");
    await blog.save();
    console.log(`✔ linked from ${slug}`);
  }
}
await mongoose.disconnect();
