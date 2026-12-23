#!/usr/bin/env node
/**
 * Three articles for the turn of the year 2026/27:
 *   1. Tyres in 2027: what really changes (Euro 7) + how the shops on Reifexa differ
 *   2. Tyre check for the holiday trips, with the pressure and braking calculators
 *   3. Buying wheels: the numbers that must fit, with the wheel calculator
 *
 *   node scripts/seed-blogs-2027-reise-felgen.mjs --dry   # print a summary, write nothing
 *   node scripts/seed-blogs-2027-reise-felgen.mjs         # upsert the articles by slug
 *
 * Facts checked on 23.12.2026:
 *   - ADAC "Neu in 2027" (Euro 7 dates), or24.de "Neuerungen 2027" (tyre abrasion dates)
 *   - ADAC "Winterreifenpflicht" (Alpine symbol, 1.6 / 4 mm, fines), ADAC press (Austria 4 mm)
 *   - ADAC traffic forecast 23. – 27.12.2026 via auto motor und sport
 *   - Shop shipping, delivery and payment: Reifexa product data of 23.12.2026
 * Goodwheel DE is left out on purpose: its AWIN partnership is ending.
 * The "felgen-rechner" widget needs the frontend PR with the same name; before that
 * the article simply shows no calculator there (the text links to /felgenrechner).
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

const SLUG_2027 = "reifen-2027-euro-7-aenderungen-shops-vergleich";
const SLUG_REISE = "reifencheck-winterurlaub-rueckreise-2026-2027";
const SLUG_FELGEN = "felgen-kaufen-lochkreis-einpresstiefe-mittenloch";

export const posts = [
  // ------------------------------------------------------------------ 1
  {
    slug: SLUG_2027,
    coverImage: "/images/blogs/reifen-2027-euro-7-shops.webp",
    title: "Reifen 2027: Was sich wirklich ändert – und was nicht",
    metaDescription:
      "Euro 7 und Reifenabrieb: Welche Regeln 2027 für Ihre Reifen gelten, was erst später kommt und wie Sie sechs Reifenshops richtig vergleichen.",
    tags: ["Reifen 2027", "Euro 7", "Reifenabrieb", "Preisvergleich", "Reifen kaufen", "Ratgeber"],
    contentBlocks: [
      [
        p("Stand: 23. Dezember 2026. Zum Jahreswechsel liest man überall von neuen Regeln für Autofahrer. Ein Wort fällt dabei besonders oft: Reifenabrieb. Mit der Abgasnorm Euro 7 geht es zum ersten Mal nicht nur um den Auspuff, sondern auch um den Staub von Reifen und Bremsen."),
        p("Viele fragen sich jetzt: Darf ich meine Reifen 2027 noch fahren? Soll ich mit dem Kauf warten? Die kurze Antwort: Ja, Sie dürfen – und nein, Warten bringt nichts."),
      ],
      [
        h2("Das Wichtigste in Kürze"),
        ul([
          "Ihre jetzigen Reifen bleiben 2027 erlaubt. Eine Nachrüstpflicht gibt es nicht.",
          "Reifen, die heute im Handel sind, dürfen 2027 weiter verkauft und gefahren werden.",
          "Grenzwerte für den Reifenabrieb gelten für neue Reifentypen ab dem 1. Juli 2028.",
          "Ab dem 1. Juli 2030 dürfen Pkw-Reifen ohne Euro-7-Zulassung nicht mehr verkauft werden.",
          "Im Winter zählt weiterhin nur das Alpine-Symbol.",
        ]),
      ],
      [
        h2("Euro 7: Was hat das mit Reifen zu tun?"),
        p("Euro 7 gilt laut ADAC seit dem 29. November 2026 für neue Fahrzeugtypen und ab dem 29. November 2027 für alle Neuzulassungen. Die Norm erfasst erstmals auch den Abrieb von Bremsen und Reifen. Für Autos, die schon zugelassen sind, ändert sich dadurch nichts."),
        h3("Muss ich 2027 neue Reifen kaufen?"),
        p("Nein. Entscheidend sind wie bisher Profil, Alter und Zustand. Das Gesetz verlangt mindestens 1,6 Millimeter Profil. Der ADAC empfiehlt für Winter- und Ganzjahresreifen mindestens 4 Millimeter. Wie Sie das selbst prüfen, zeigt unser [Reifencheck in 5 Minuten](/artikel/reifencheck-2026-reifen-selbst-pruefen-checkliste)."),
        h3("Ändert sich das EU-Reifenlabel?"),
        p("2027 noch nicht. Eine Angabe zum Abrieb soll später dazukommen, ein Termin steht nicht fest. Bis dahin vergleichen Sie Kraftstoffeffizienz, Nasshaftung und Geräusch wie gewohnt."),
      ],
      [
        h2("Was 2027 beim Reifenkauf wirklich zählt: der Endpreis"),
        p("Die neuen Regeln kosten Sie 2027 also erst einmal nichts. Der falsche Shop dagegen schon. Ein Beispiel aus unserem Vergleich vom 23. Dezember 2026: Der Winterreifen Triangle TW401 in 205/55 R16 94V kostete je nach Shop 42,76 € bis 51,50 € pro Stück. Bei vier Reifen sind das 34,96 € Unterschied – für denselben Reifen."),
        p("Der niedrigste Preis ist aber nicht immer das passende Angebot. Manche Shops liefern schneller, andere verlangen keinen Versand. Auf Reifexa sehen Sie beides nebeneinander."),
      ],
      [
        h2("Sechs Shops, sechs Stärken"),
        p("Diese Shops finden Sie zurzeit in unserem Vergleich. Die Angaben stammen aus Angeboten, die wir am 23. Dezember 2026 geprüft haben. Sie können je nach Reifen abweichen."),
        ul([
          "Reifen.com: versandkostenfrei, Lieferzeit je nach Reifen 1 bis 3 oder 2 bis 5 Werktage, Zahlung mit PayPal, Amazon Pay oder Klarna.",
          "ReifenDirekt.de: kostenlose Lieferung ab 2 Reifen, also ideal für einen ganzen Satz.",
          "Reifen24: Lieferzeit 1 bis 3 Werktage, Kauf auf Rechnung möglich, Versand 5,95 €.",
          "Reifentiefpreis: versandkostenfrei und in unserer Stichprobe bei mehreren Reifen in 205/55 R16 der günstigste Shop.",
          "reifen.de: versandkostenfrei, Zahlung auch mit Klarna oder Lastschrift, Lieferzeit 5 bis 7 Werktage.",
          "Giga Tyres: versandkostenfrei bei unserem geprüften Angebot, und ein zusätzlicher Vergleichspreis für viele Größen.",
        ]),
        h3("Welcher Shop passt zu Ihnen?"),
        ul([
          "Sie brauchen die Reifen schnell? Achten Sie auf 1 bis 3 Werktage Lieferzeit.",
          "Sie möchten möglichst wenig zahlen? Sortieren Sie nach „Preis mit Versand“.",
          "Sie möchten erst nach der Lieferung zahlen? Achten Sie auf Zahlungsarten wie „Rechnung“ oder „Klarna“.",
        ]),
      ],
      [
        h2("So einfach vergleichen Sie auf Reifexa"),
        ol([
          "Größe von der Reifenflanke ablesen, zum Beispiel [205/55 R16](/reifen/205-55-r16).",
          "Größe auf Reifexa eingeben und [Reifen vergleichen](/produkte).",
          "Preis, Versand und Lieferzeit der Shops ansehen.",
          "Mit einem Klick zum Shop wechseln und dort bestellen.",
        ]),
        p("Der Vergleich ist kostenlos und braucht kein Kundenkonto. Was ein kompletter Satz für Ihr Auto etwa kostet, zeigt der Preisrechner:"),
        widget("reifen-preisrechner"),
        p("Gut zu wissen: Kaufen Sie über einen unserer Links, erhalten wir eventuell eine Provision vom Shop. Für Sie bleibt der Preis gleich."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Werden Reifen durch Euro 7 teurer?"),
        p("Das lässt sich heute nicht seriös sagen. 2027 dürfen alle aktuellen Reifen weiter verkauft werden. Wie sich der Preis eines Reifens zuletzt entwickelt hat, zeigt der Preisverlauf auf der Produktseite."),
        h3("Sind Ganzjahresreifen 2027 noch erlaubt?"),
        p("Ja, wenn sie das Alpine-Symbol tragen, also einen Berg mit Schneeflocke. Reifen nur mit M+S-Zeichen reichen bei Schnee und Glätte nicht mehr. Mehr dazu im Ratgeber zur [Winterreifenpflicht](/artikel/winterreifenpflicht-2026-alpine-symbol-bussgeld)."),
        h3("Lohnt es sich, jetzt schon Sommerreifen zu kaufen?"),
        p("Die Nachfrage nach Sommerreifen steigt meist erst im Frühjahr. Jetzt können Sie [Sommerreifen](/sommerreifen) in Ruhe vergleichen und den Preisverlauf beobachten."),
      ],
      [p("Quellen: ADAC (Neu in 2027, Winterreifenpflicht), or24.de (Neuerungen 2027), Reifexa-Produktdaten vom 23. Dezember 2026.")],
    ],
  },
  // ------------------------------------------------------------------ 2
  {
    slug: SLUG_REISE,
    coverImage: "/images/blogs/reifencheck-rueckreise-winterurlaub.webp",
    title: "Reifencheck vor Winterurlaub und Rückreise (mit Rechnern)",
    metaDescription:
      "Volle Autobahnen, Frost und Gepäck: So prüfen Sie Reifendruck, Profil und Alpine-Symbol vor der Winterreise 2026/27 – mit zwei kostenlosen Rechnern.",
    tags: ["Reifencheck", "Winterurlaub", "Reifendruck", "Bremsweg", "Winterreifen", "Ratgeber"],
    contentBlocks: [
      [
        p("Stand: 23. Dezember 2026. Heute erwartet der ADAC den Höhepunkt des Weihnachtsreiseverkehrs. Ab Samstag, dem 26. Dezember, wird es auf den Autobahnen wieder voller. Am Sonntag, dem 27. Dezember, rechnet der Club vom späten Vormittag bis etwa 18 Uhr mit längeren Staus."),
        p("Volles Auto, kalte Reifen, lange Strecke: Genau dann fallen kleine Fehler auf. Dieser Check dauert etwa fünf Minuten und klappt ohne Werkstatt."),
      ],
      [
        h2("Die 5-Minuten-Checkliste"),
        ol([
          "Reifendruck bei kalten Reifen messen, mit Gepäck den Wert für volle Beladung nehmen.",
          "Profil an mehreren Stellen messen, im Winter am besten mindestens 4 Millimeter.",
          "Alpine-Symbol an allen vier Reifen suchen.",
          "Flanken auf Risse, Beulen und eingefahrene Schrauben prüfen.",
          "Reserverad oder Pannenset, Warnweste und Eiskratzer einpacken.",
        ]),
      ],
      [
        h2("Schritt 1: Reifendruck an Kälte und Gepäck anpassen"),
        p("Pro 10 Grad weniger sinkt der Druck um etwa 0,1 bar. Wer im Oktober zuletzt gemessen hat, fährt bei Frost oft mit zu wenig Luft. Dazu kommt das Gepäck: Viele Hersteller nennen für das voll beladene Auto einen höheren Wert. Er steht im Tankdeckel, an der Fahrertür oder in der Betriebsanleitung."),
        p("Rechnen Sie hier aus, welchen Wert Sie an der Tankstelle einstellen sollten:"),
        widget("reifendruck-rechner"),
        p("Wichtig: Lassen Sie bei warmen Reifen keine Luft ab. Der Druck steigt während der Fahrt ganz normal an. Mehr dazu lesen Sie im Ratgeber [Reifendruck im Winter](/artikel/reifendruck-winter-kaelte-rechner-2026)."),
      ],
      [
        h2("Schritt 2: Profil messen"),
        p("Erlaubt sind in Deutschland 1,6 Millimeter. Der ADAC rät bei Winter- und Ganzjahresreifen zu mindestens 4 Millimetern. Wer nach Österreich fährt, sollte diese Grenze besonders ernst nehmen: Dort zählt ein Winterreifen mit weniger als 4 Millimetern als Sommerreifen."),
        p("Der schnelle Test: Stecken Sie eine 2-Euro-Münze in das Profil. Der silberne Rand ist rund 4 Millimeter breit. Verschwindet er ganz, ist noch genug Profil da."),
      ],
      [
        h2("Schritt 3: Bremsweg richtig einschätzen"),
        p("Auf Schnee und Eis wird der Bremsweg deutlich länger, auch mit guten Winterreifen. Stellen Sie im Rechner Tempo und Straße ein und sehen Sie selbst, wie viel Abstand Sie brauchen:"),
        widget("bremsweg-rechner"),
        p("Für die Reise heißt das: früher losfahren, Tempo senken und Abstand halten. Das hilft mehr als jede Technik im Auto."),
      ],
      [
        h2("Schritt 4: Regeln im Urlaubsland kennen"),
        p("In Deutschland gilt die Winterreifenpflicht bei Schnee, Eis und Glätte, nicht nach Kalender. Ohne passende Reifen drohen 60 € Bußgeld und ein Punkt, bei Behinderung anderer 80 €. In den Nachbarländern gelten andere Regeln. Die Übersicht finden Sie im Ratgeber [Winterreifenpflicht im Ausland](/artikel/winterreifenpflicht-ausland-oesterreich-schweiz-italien-frankreich)."),
      ],
      [
        h2("Reifen kurz vor der Reise kaputt oder abgefahren?"),
        p("Dann zählt vor allem die Lieferzeit. In unserem Vergleich nennen einige Shops 1 bis 3 Werktage. Feiertage zählen dabei nicht mit. Rechnen Sie zwischen Weihnachten und Neujahr mit etwas mehr Zeit und fragen Sie vorher nach einem Montagetermin."),
        ul([
          "[Winterreifen im Preisvergleich](/winterreifen)",
          "[Ganzjahresreifen im Preisvergleich](/ganzjahresreifen)",
          "[Reifen nach Größe suchen](/reifen)",
        ]),
        p("Reicht die Zeit nicht, fahren Sie bitte nicht mit beschädigten Reifen los. Eine Werkstatt vor Ort hilft dann schneller als jeder Onlineshop."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Die Reifendruck-Warnung leuchtet morgens. Was tun?"),
        p("Messen Sie den Druck bei kalten Reifen und füllen Sie nach. Leuchtet die Warnung danach weiter oder verliert ein Reifen schnell Luft, lassen Sie ihn vor der Reise prüfen."),
        h3("Darf ich mit Ganzjahresreifen in den Skiurlaub?"),
        p("In Deutschland ja, wenn sie das Alpine-Symbol tragen. Für Bergstraßen und viel Schnee sind Winterreifen meist die bessere Wahl. Auf manchen Strecken sind zusätzlich Schneeketten vorgeschrieben."),
        h3("Wie oft sollte ich im Winter den Druck prüfen?"),
        p("Etwa alle zwei Wochen, nach einem starken Temperatursturz und vor jeder langen Fahrt."),
      ],
      [p("Quellen: ADAC (Winterreifenpflicht, Stauprognose Weihnachten 2026), auto motor und sport. Gute Fahrt und kommen Sie sicher an!")],
    ],
  },
  // ------------------------------------------------------------------ 3
  {
    slug: SLUG_FELGEN,
    coverImage: "/images/blogs/felgen-kaufen-passt-das.webp",
    title: "Felgen kaufen: Passen sie ans Auto? (mit Felgenrechner)",
    metaDescription:
      "Lochkreis, Einpresstiefe, Mittenloch und Felgenbreite einfach erklärt: So finden Sie passende Alufelgen für Ihr Auto – mit kostenlosem Felgenrechner.",
    tags: ["Felgen", "Alufelgen", "Lochkreis", "Einpresstiefe", "Felgenrechner", "Ratgeber"],
    contentBlocks: [
      [
        p("Neue Felgen verändern ein Auto mehr als fast jedes andere Teil. Leider sehen viele Modelle auf dem Foto perfekt aus und passen am Ende doch nicht. Meistens liegt es an einer einzigen Zahl."),
        p("Hier lernen Sie die fünf Werte kennen, auf die es ankommt. Danach prüfen Sie Ihre Wunschfelge direkt im Felgenrechner."),
      ],
      [
        h2("Eine Felge, fünf Zahlen"),
        p("Auf einem Angebot steht zum Beispiel: 7,5J x 17 ET45 5x112 ML66,6. Das bedeutet:"),
        ul([
          "7,5J: Die Felge ist 7,5 Zoll breit.",
          "17: Der Durchmesser beträgt 17 Zoll und muss zum Reifen passen.",
          "ET45: Die Einpresstiefe beträgt 45 Millimeter.",
          "5x112: Fünf Schrauben auf einem Kreis mit 112 Millimetern Durchmesser, der Lochkreis.",
          "ML66,6: Das Mittenloch hat 66,6 Millimeter Durchmesser.",
        ]),
      ],
      [
        h2("Welche Werte müssen genau stimmen?"),
        h3("Lochkreis: keine Toleranz"),
        p("Der Lochkreis muss exakt passen. 5x112 und 5x114,3 sehen fast gleich aus, sind aber nicht austauschbar. Eine Felge mit falschem Lochkreis passt nicht auf Ihr Auto."),
        h3("Mittenloch: gleich groß oder mit Zentrierring"),
        p("Ist das Mittenloch größer als die Nabe Ihres Autos, gleicht ein passender Zentrierring den Unterschied aus. Ist es kleiner, passt die Felge nicht."),
        h3("Einpresstiefe: wenige Millimeter zählen"),
        p("Die Einpresstiefe bestimmt, wie weit das Rad im Radkasten sitzt. Eine kleinere ET schiebt das Rad nach außen, eine größere nach innen. Steht es zu weit außen, kann es am Kotflügel schleifen. Sitzt es zu weit innen, wird es am Federbein eng."),
        h3("Breite und Durchmesser: passend zum Reifen"),
        p("Für einen Reifen in 205/55 R16 ist eine 6,5 Zoll breite Felge ideal, für [225/45 R17](/reifen/225-45-r17) eine mit 7,5 Zoll. Bei größeren Felgen wird der Reifen flacher, damit der Tacho weiter stimmt."),
      ],
      [
        h2("Felgenrechner: Wunschfelge jetzt prüfen"),
        p("Tragen Sie Ihr jetziges Rad und die neue Felge ein. Der Rechner zeigt, wie weit das Rad nach innen oder außen wandert und wie sich der Tacho verändert:"),
        widget("felgen-rechner"),
        p("Ein Beispiel: Sie wechseln von 205/55 R16 mit 6,5 Zoll und ET45 auf 225/45 R17 mit 7,5 Zoll und ET45. Der Reifen steht dann auf jeder Seite 10 Millimeter weiter heraus. Mit den Abständen an Ihrem Auto sehen Sie, ob das noch passt. Alle Funktionen finden Sie auf der Seite [Felgenrechner](/felgenrechner)."),
      ],
      [
        h2("Wo finde ich die Werte meines Autos?"),
        ul([
          "Reifengröße: auf der Reifenflanke und in der Zulassungsbescheinigung.",
          "Lochkreis, ET und erlaubte Größen: im CoC-Papier oder beim Autohersteller.",
          "Werte der jetzigen Felge: oft auf der Innenseite oder hinter der Nabenkappe eingeprägt.",
        ]),
        p("Sie möchten zwei Reifengrößen vergleichen? Dafür gibt es unseren [Reifengrößenrechner](/reifengroessen-rechner)."),
      ],
      [
        h2("ABE, Gutachten, Eintragung: Was ist erlaubt?"),
        ul([
          "ABE oder ECE ohne Auflagen: Ihr Auto steht in der Liste, dann ist meist keine Eintragung nötig.",
          "ABE mit Auflagen: Lesen Sie die Hinweise genau. Manchmal ist eine Abnahme vorgeschrieben.",
          "Teilegutachten: Die Felgen müssen nach der Montage bei einer Prüfstelle abgenommen werden.",
          "Ohne Papiere: Es braucht eine Einzelabnahme, und die kann auch abgelehnt werden.",
        ]),
        p("Unser Rechner hilft bei der Auswahl, ersetzt aber keine Freigabe. Fragen Sie im Zweifel vor dem Kauf eine Prüfstelle oder Ihre Werkstatt."),
      ],
      [
        h2("Alufelgen im Winter: Geht das?"),
        p("Ja, wenn der Lack dafür gemacht ist. Achten Sie auf den Hinweis „wintertauglich“ oder „winterfest“. Polierte und glanzgedrehte Felgen sind empfindlicher, weil Streusalz und Splitt die Oberfläche angreifen. Waschen Sie Felgen im Winter regelmäßig und bessern Sie Kratzer bald aus."),
      ],
      [
        h2("In drei Schritten zur neuen Felge"),
        ol([
          "Werte des Autos aus den Papieren notieren.",
          "Wunschfelge im Felgenrechner prüfen.",
          "[Felgen im Preisvergleich](/felgen) nach Zoll, Lochkreis und ET filtern und Shops vergleichen.",
        ]),
        p("Denken Sie auch an die Reifendruck-Sensoren (RDKS). Hat Ihr Auto ein direktes System, braucht jeder Radsatz passende Sensoren."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Was passiert bei einer falschen Einpresstiefe?"),
        p("Das Rad kann am Kotflügel oder am Federbein schleifen. Außerdem kann sich das Lenkgefühl verändern. Ohne Freigabe kann die Betriebserlaubnis erlöschen."),
        h3("Kann ich meine alten Reifen auf neue Felgen ziehen?"),
        p("Ja, wenn der Durchmesser gleich ist und die Felgenbreite zum Reifen passt. Prüfen Sie vorher Alter und Profil."),
        h3("Sind Kompletträder die bessere Wahl?"),
        p("Kompletträder kommen fertig montiert und gewuchtet. Das spart den Termin für das Aufziehen. Einzelne Felgen lohnen sich, wenn Ihre Reifen noch gut sind."),
      ],
      [p("Quellen: Reifexa Felgenrechner, eBay Motors (ABE und Eintragung), or24.de (RDKS). Stand: 23. Dezember 2026.")],
    ],
  },
];

const isMain = process.argv[1]?.endsWith("seed-blogs-2027-reise-felgen.mjs");
if (isMain && process.argv.includes("--dry")) {
  for (const post of posts) {
    const text = post.contentBlocks.flat().flatMap((b) => [b.text || "", ...(b.items || [])]).join(" ");
    const links = [...new Set([...text.matchAll(/\]\((\/[^)]+)\)/g)].map((m) => m[1]))];
    console.log(`\n${post.title}\n  /artikel/${post.slug}\n  title ${post.title.length} · meta ${post.metaDescription.length} · ~${text.split(/\s+/).length} words\n  ${links.join("\n  ")}`);
  }
} else if (isMain) {
  await mongoose.connect(process.env.MONGODB_URI);
  for (const post of posts) {
    const res = await Blog.findOneAndUpdate({ slug: post.slug }, { $set: post }, { upsert: true, new: true, setDefaultsOnInsert: true });
    console.log(`✔ https://www.reifexa.de/artikel/${res.slug}`);
  }
  await mongoose.disconnect();
}
