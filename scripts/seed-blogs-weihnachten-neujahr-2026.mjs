#!/usr/bin/env node
/**
 * Four short articles for Christmas 2026 and New Year 2027:
 *   1. Tyres as a last-minute gift (with a text for the voucher)
 *   2. Ordering tyres over the holidays: which day they arrive
 *   3. Parking on New Year's Eve and the tyre check on 1 January
 *   4. Tyre calendar 2027, one small job per month
 *
 *   node scripts/seed-blogs-weihnachten-neujahr-2026.mjs --dry   # print a summary, write nothing
 *   node scripts/seed-blogs-weihnachten-neujahr-2026.mjs         # upsert the articles by slug
 *
 * Facts checked on 24.12.2026:
 *   - No parcel delivery 25. – 27.12. and 1.1., next one on Monday 28.12.: Berliner Zeitung, drohnen.de, versandlexikon.com
 *   - Right of withdrawal, 14 days from receipt: Händlerbund
 *   - Fireworks and insurance: ADAC "Silvester-Schäden an Pkw", ADAC Sachsen
 *   - Driving licence exchange until 19.1.2027: ADAC via ka-news.de
 *   - Prices, shipping and delivery times: Reifexa product data (API) of 24.12.2026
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

const GESCHENK = "reifen-zu-weihnachten-schenken-last-minute-geschenk-autofahrer";
const LIEFERUNG = "reifen-bestellen-weihnachten-feiertage-lieferung-2026";
const SILVESTER = "auto-silvester-parken-feuerwerk-reifen-check";
const KALENDER = "reifen-kalender-2027-vorsaetze-autofahrer";

export const posts = [
  // ------------------------------------------------------------------ 1
  {
    slug: GESCHENK,
    coverImage: "/images/blogs/reifen-verschenken-weihnachten.webp",
    title: "Reifen verschenken: das Last-Minute-Geschenk für Autofahrer",
    metaDescription: "Noch kein Geschenk für Autofahrer? So verschenken Sie Reifen per Gutschein: fünf Angaben, fertiger Text und echte Preise für vier Winterreifen.",
    tags: ["Weihnachten", "Geschenk für Autofahrer", "Reifen verschenken", "Winterreifen", "Last Minute", "Ratgeber"],
    contentBlocks: [
      [
        p("Heiligabend, und für den Autofahrer in der Familie fehlt noch etwas? Reifen klingen erst einmal nicht nach Weihnachten. Dabei sind sie ein Geschenk, das wirklich gebraucht wird und das jemanden sicher nach Hause bringt."),
        p("Das Beste daran: Sie müssen heute nichts mehr kaufen. Ein selbst geschriebener Gutschein reicht. Die Reifen suchen Sie nach den Feiertagen gemeinsam aus."),
      ],
      [
        h2("So geht es in drei Schritten"),
        ol([
          "Gutschein schreiben. Einen fertigen Text finden Sie weiter unten.",
          "Unauffällig die Reifengröße ablesen. Sie steht auf der Seite des Reifens, zum Beispiel 205/55 R16.",
          "Auf Reifexa die Größe eingeben und sehen, was vier Reifen gerade kosten. Dann wissen Sie, welchen Betrag Sie auf den Gutschein schreiben.",
        ]),
      ],
      [
        h2("Was kosten vier Winterreifen?"),
        p("Diese Beispiele stammen aus unserem Preisvergleich vom 24. Dezember 2026. Es war jeweils der günstigste Winterreifen der Größe, der Versand ist beim genannten Shop kostenlos. Die Preise können sich täglich ändern."),
        ul([
          "[175/65 R14](/reifen/175-65-r14): Triangle Snow Lion TR777, 4 Stück für 142,80 € bei Reifentiefpreis",
          "[195/65 R15](/reifen/195-65-r15): Apollo Alnac 4G Winter, 4 Stück für 171,04 € bei Reifen.com",
          "[205/55 R16](/reifen/205-55-r16): Triangle TW401, 4 Stück für 171,04 € bei Reifentiefpreis",
          "[185/65 R15](/reifen/185-65-r15): Kenda Wintergen 2, 4 Stück für 181,72 € bei Reifen.com",
        ]),
        p("Bekannte Marken kosten mehr. Der Pirelli Cinturato Winter 3 in 225/50 R17 lag am selben Tag bei 143,89 € pro Stück, 30 Tage vorher waren es 185,17 €. Für die Montage kommt der Preis der Werkstatt dazu."),
        p("Was für das Auto Ihrer Liebsten realistisch ist, zeigt der Preisrechner:"),
        widget("reifen-preisrechner"),
      ],
      [
        h2("Text für den Gutschein"),
        p("Zum Abschreiben oder Ausdrucken:"),
        p("„Gutschein für einen Satz neue Reifen. Damit du immer gut ankommst. Größe und Modell suchen wir zusammen aus, die Montage ist dabei. Frohe Weihnachten!“"),
        p("Soll es kleiner sein? Dann schreiben Sie einen festen Betrag auf den Gutschein, zum Beispiel für zwei Reifen oder für die Montage."),
      ],
      [
        h2("Diese fünf Angaben brauchen Sie später"),
        ul([
          "Reifengröße, zum Beispiel 205/55 R16. Sie steht auf dem Reifen und in der Zulassungsbescheinigung.",
          "Lastindex und Geschwindigkeitsindex, zum Beispiel 91H. Beide stehen direkt hinter der Größe.",
          "Reifenart: Winter-, Sommer- oder Ganzjahresreifen.",
          "Besonderheiten wie XL oder Runflat. Auch das steht auf dem Reifen.",
          "Anzahl: Sind nur zwei Reifen abgefahren oder alle vier?",
        ]),
        p("Lieber neue Felgen? Dann prüfen Sie vorher mit unserem [Felgenrechner](/felgenrechner), was ans Auto passt."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Kann man online gekaufte Reifen zurückgeben?"),
        p("Beim Kauf im Internet gilt in der Regel ein Widerrufsrecht von 14 Tagen ab Erhalt der Ware. Montieren Sie die Reifen erst, wenn Größe und Modell sicher stimmen. Wer die Rücksendung zahlt, steht in den Bedingungen des Shops."),
        h3("Kommen die Reifen noch vor Silvester?"),
        p(`Das hängt vom Shop ab. Wie sich die Feiertage auswirken, lesen Sie Tag für Tag im Ratgeber [Reifen über Weihnachten bestellen](/artikel/${LIEFERUNG}).`),
        h3("Winterreifen oder Ganzjahresreifen verschenken?"),
        p("Fragen Sie, wo und wie viel gefahren wird. Wer oft in die Berge fährt, ist mit [Winterreifen](/winterreifen) gut beraten. Wer wenig und meist in der Stadt fährt, spart mit [Ganzjahresreifen](/ganzjahresreifen) den Wechsel."),
      ],
      [p("Quellen: Reifexa-Produktdaten vom 24. Dezember 2026, Händlerbund (Widerrufsrecht). Kaufen Sie über unsere Links, erhalten wir eventuell eine Provision vom Shop. Für Sie bleibt der Preis gleich.")],
    ],
  },
  // ------------------------------------------------------------------ 2
  {
    slug: LIEFERUNG,
    coverImage: "/images/blogs/reifen-bestellen-feiertage-lieferung.webp",
    title: "Reifen über Weihnachten bestellen: Wann kommen sie an?",
    metaDescription: "Kein Paket vom 25. bis 27. Dezember: So lange dauert die Reifenlieferung über Weihnachten 2026 und Neujahr, je nach Shop. Mit Preisen vom 24.12.",
    tags: ["Weihnachten 2026", "Reifen online kaufen", "Lieferzeit", "Winterreifen", "Neujahr", "Ratgeber"],
    contentBlocks: [
      [
        p("Zwischen Weihnachten und Neujahr haben viele endlich Zeit, sich um das Auto zu kümmern. Bestellen können Sie rund um die Uhr. Nur die Paketdienste machen Pause. Hier sehen Sie, womit Sie rechnen können."),
      ],
      [
        h2("Das Wichtigste in Kürze"),
        ul([
          "Vom 25. bis 27. Dezember 2026 stellen die großen Paketdienste nicht zu. Der 27. ist ein Sonntag.",
          "Ab Montag, 28. Dezember, wird wieder normal geliefert.",
          "Am Freitag, 1. Januar 2027, kommt ebenfalls kein Paket.",
          "Die Lieferzeit der Shops zählt in Werktagen. Feiertage und Sonntage zählen nicht mit.",
        ]),
      ],
      [
        h2("Heute bestellt, wann geliefert?"),
        p("Eine einfache Rechnung für eine Bestellung an den Feiertagen. Wir zählen dabei nur Montag bis Freitag. Es ist eine Orientierung, keine Zusage: Verbindlich ist die Angabe im Shop."),
        ul([
          "Shop nennt 1 bis 3 Werktage, zum Beispiel Reifen24 und bei vielen Reifen auch Reifen.com: etwa 28. bis 30. Dezember.",
          "Shop nennt 5 bis 7 Werktage, zum Beispiel reifen.de: etwa 4. bis 6. Januar. In Bayern, Baden-Württemberg und Sachsen-Anhalt ist der 6. Januar ein Feiertag.",
          "Shop nennt keine Lieferzeit: Vor dem Kauf nachsehen oder fragen, wenn es eilig ist.",
        ]),
        p("Reifen sind große Pakete. Lassen Sie sie am besten dorthin liefern, wo jemand da ist. Manche Shops liefern auch direkt an eine Werkstatt, die montiert."),
      ],
      [
        h2("Diese Winterreifen sind gerade günstiger"),
        p("Wer jetzt vergleicht, kann sparen. Bei diesen Reifen war der Preis am 24. Dezember 2026 der niedrigste seit 30 Tagen:"),
        ul([
          "[Pirelli Cinturato Winter 3, 225/50 R17](/produkte/pirelli-98v-cinturato-winter-3-xl-8019227456349): 143,89 € statt 185,17 € vor 30 Tagen (Reifentiefpreis)",
          "[Hankook iON icept SUV, 215/55 R17](/produkte/hankook-98v-ion-icept-suv-iw01a-xl-fsl-8808563602776): 115,10 € statt 148,12 € (Reifentiefpreis)",
          "[Goodyear UltraGrip Performance 3, 195/65 R15](/produkte/goodyear-95t-ultra-grip-performance-3-xl-4038526068156): 77,59 € statt 89,27 € (reifen.de)",
          "[Apollo Alnac 4G Winter, 185/60 R15](/produkte/apollo-88t-alnac-4-g-winter-xl-8714692881039): 50,78 € statt 59,43 € (Reifen.com)",
        ]),
        p("Den aktuellen Preis und alle Shops sehen Sie auf der Produktseite. Dort zeigt der Preisverlauf auch, ob ein Angebot wirklich gut ist."),
      ],
      [
        h2("So klappt es ohne Stress"),
        ol([
          "Größe, Lastindex und Geschwindigkeitsindex vom Reifen ablesen.",
          "[Reifen vergleichen](/winterreifen) und auf Preis, Versand und Lieferzeit achten.",
          "Zuerst den Montagetermin anfragen. Viele Werkstätten haben zwischen den Jahren verkürzt geöffnet.",
          "Bestellen und die Sendungsnummer aufheben.",
        ]),
        p("Sie haben es nicht eilig? Dann setzen Sie auf der Produktseite einen Preisalarm und warten auf den passenden Preis."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Zählt der Samstag als Werktag?"),
        p("Rechtlich ja. Viele Shops verschicken aber nur von Montag bis Freitag. Rechnen Sie deshalb lieber ohne den Samstag."),
        h3("Wird an Silvester geliefert?"),
        p("Der 31. Dezember ist ein Donnerstag und kein gesetzlicher Feiertag. Die Touren enden aber oft früher."),
        h3("Mein Reifen ist kaputt, kann ich warten?"),
        p("Nein. Fahren Sie nicht mit einem beschädigten Reifen. Eine Werkstatt oder ein Pannendienst vor Ort hilft dann schneller als jeder Onlineshop."),
      ],
      [p(`Quellen: Berliner Zeitung und versandlexikon.com (Zustellung an den Feiertagen 2026), Reifexa-Produktdaten vom 24. Dezember 2026. Noch ein Geschenk gesucht? So [verschenken Sie Reifen](/artikel/${GESCHENK}).`)],
    ],
  },
  // ------------------------------------------------------------------ 3
  {
    slug: SILVESTER,
    coverImage: "/images/blogs/auto-silvester-reifen-check.webp",
    title: "Auto an Silvester: sicher parken, Reifen an Neujahr prüfen",
    metaDescription: "Wo steht das Auto an Silvester sicher, was zahlt die Versicherung bei Böllerschäden und wie prüfen Sie am Neujahrsmorgen die Reifen? Kurz erklärt.",
    tags: ["Silvester", "Neujahr 2027", "Feuerwerk", "Reifencheck", "Parken", "Ratgeber"],
    contentBlocks: [
      [
        p("In der Silvesternacht fliegen Raketen, und am Morgen liegt die Straße voller Reste. Meist passiert dem Auto nichts. Laut ADAC richtet eine ausgebrannte Rakete, die auf das Auto fällt, in der Regel keinen Schaden an. Mit ein paar Handgriffen starten Sie trotzdem ruhiger ins neue Jahr."),
      ],
      [
        h2("Vor Mitternacht: So parken Sie richtig"),
        ul([
          "Am besten steht das Auto in einer Garage oder im Parkhaus.",
          "Keine Garage? Dann eine ruhige Nebenstraße wählen, weit weg von Plätzen, auf denen viele feiern.",
          "Fenster und Schiebedach ganz schließen.",
          "Nichts Wertvolles im Auto liegen lassen.",
          "Nie Raketen oder Batterien auf oder direkt neben einem Auto zünden.",
        ]),
      ],
      [
        h2("Neujahr: der Reifen-Check in drei Minuten"),
        p("Der größte Feind am Neujahrsmorgen ist oft nicht der Böller, sondern die zerbrochene Flasche. Schauen Sie vor der ersten Fahrt einmal um das Auto:"),
        ol([
          "Scherben und Reste rund um die Reifen wegräumen, mit Handschuhen oder Besen.",
          "Lauffläche ansehen: Steckt Glas oder Metall im Profil?",
          "Seitenwand ansehen: Gibt es Schnitte, Beulen oder Brandstellen?",
          "Steht ein Reifen sichtbar platter als die anderen? Dann nicht losfahren.",
          "Luftdruck bei kalten Reifen messen. Pro 10 Grad weniger sinkt er um etwa 0,1 bar.",
        ]),
        p("Ihren Wert für kalte Tage rechnet dieses Werkzeug aus:"),
        widget("reifendruck-rechner"),
        h3("Es steckt etwas im Reifen. Was nun?"),
        p("Kleine Splitter, die nur im Profil sitzen, können Sie vorsichtig entfernen. Steckt etwas tief, ziehen Sie es nicht heraus: Der Reifen kann sonst schnell Luft verlieren. Rufen Sie eine Werkstatt oder den Pannendienst. Ein Loch in der Lauffläche lässt sich oft reparieren, bei einem Schaden an der Seitenwand muss der Reifen in aller Regel ersetzt werden."),
      ],
      [
        h2("Schaden durch Feuerwerk: Wer zahlt?"),
        ul([
          "Der Verursacher haftet, wenn er bekannt ist.",
          "Die Teilkasko zahlt laut ADAC bei Schäden durch Brand und Explosion.",
          "Bei Vandalismus zahlt die Vollkasko.",
          "Machen Sie Fotos, suchen Sie Zeugen und melden Sie den Schaden schnell der Versicherung. Bei mutwilligen Schäden auch der Polizei.",
        ]),
        p("Welche Leistungen genau gelten, steht in Ihrem Vertrag."),
      ],
      [
        h2("Ein Reifen muss ersetzt werden?"),
        p("Auf einer Achse sollten zwei gleiche Reifen mit ähnlichem Profil laufen. Oft ist es deshalb sinnvoll, gleich zwei zu tauschen. Vergleichen Sie [Winterreifen](/winterreifen) oder [Ganzjahresreifen](/ganzjahresreifen) in Ihrer Größe und achten Sie auf die Lieferzeit. An Neujahr stellen die großen Paketdienste nicht zu."),
        p("Und noch etwas: Wer gefeiert hat, kann am Neujahrsmorgen noch Restalkohol haben. Lassen Sie das Auto im Zweifel stehen."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Schützt eine Abdeckplane das Auto?"),
        p("Der ADAC Sachsen rät dazu, wenn keine Garage da ist. Sie hält kleine Reste vom Lack fern. Gegen Flaschen und schwere Teile hilft sie kaum."),
        h3("Kann ein Böller einen Reifen zerstören?"),
        p("Unmöglich ist es nicht, vor allem wenn er direkt am Reifen explodiert. Prüfen Sie die Seitenwand deshalb genau, wenn in der Nähe geböllert wurde."),
      ],
      [p(`Quellen: ADAC (Silvester-Schäden an Pkw), ADAC Sachsen. Stand: 24. Dezember 2026. Wie es im neuen Jahr weitergeht, zeigt unser [Reifen-Kalender 2027](/artikel/${KALENDER}).`)],
    ],
  },
  // ------------------------------------------------------------------ 4
  {
    slug: KALENDER,
    coverImage: "/images/blogs/reifen-kalender-2027.webp",
    title: "Reifen-Kalender 2027: ein guter Vorsatz pro Monat",
    metaDescription: "Zwölf Monate, zwölf kurze Aufgaben: Wann Sie 2027 Reifendruck und Profil prüfen, wechseln und Reifen in Ruhe vergleichen. Mit Terminen für das Jahr.",
    tags: ["Neujahr 2027", "Gute Vorsätze", "Reifenwechsel 2027", "Reifencheck", "Sparen", "Ratgeber"],
    contentBlocks: [
      [
        p("Mehr Sport, weniger Zucker: Viele Vorsätze halten bis Februar. Dieser hier ist leichter. Einmal im Monat fünf Minuten für die Reifen, und Sie fahren das ganze Jahr sicherer. Außerdem kaufen Sie nicht mehr im letzten Moment."),
      ],
      [
        h2("Winter: Januar und Februar"),
        ul([
          "Januar: Reifendruck bei kalten Reifen messen. Kartenführerschein aus den Jahren 2002 bis 2004? Dann bis zum 19. Januar 2027 umtauschen.",
          "Februar: Profil der Winterreifen messen. Der ADAC empfiehlt mindestens 4 Millimeter, erlaubt sind 1,6. Wer im nächsten Winter neue braucht, schreibt es sich jetzt auf.",
        ]),
      ],
      [
        h2("Frühling: März bis Mai"),
        ul([
          "März: Sommerreifen aus dem Keller holen und auf Risse und Alter prüfen. Bei Bedarf in Ruhe [Sommerreifen vergleichen](/sommerreifen). Ostersonntag ist am 28. März.",
          "April: Reifenwechsel, wenn kein Frost mehr zu erwarten ist. Die Faustregel „von O bis O“ meint Oktober bis Ostern. Das Wetter entscheidet. Nach etwa 50 Kilometern die Radschrauben nachziehen lassen.",
          "Mai: Winterreifen sauber, kühl und dunkel einlagern. Vorher Profil messen und die Position notieren, zum Beispiel „vorne links“.",
        ]),
      ],
      [
        h2("Sommer: Juni bis August"),
        ul([
          "Juni: Vor dem Urlaub Druck für volle Beladung einstellen. Der Wert steht im Tankdeckel oder an der Fahrertür.",
          "Juli: Reserverad oder Pannenset prüfen. Dichtmittel hat ein Ablaufdatum.",
          "August: Winterreifen anschauen, die im Keller liegen. Neue nötig? Dann jetzt einen Preisalarm setzen und den Preis beobachten.",
        ]),
      ],
      [
        h2("Herbst und Winter: September bis Dezember"),
        ul([
          "September: [Winterreifen vergleichen](/winterreifen) und den Termin in der Werkstatt buchen, bevor alle anrufen.",
          "Oktober: Auf Winterreifen wechseln. Achten Sie auf das Alpine-Symbol, einen Berg mit Schneeflocke.",
          "November: Druck prüfen, wenn es kalt wird. Pro 10 Grad weniger sinkt er um etwa 0,1 bar.",
          "Dezember: Vor der Weihnachtsreise Druck, Profil und Flanken ansehen.",
        ]),
      ],
      [
        h2("Heute schon anfangen: drei kleine Aufgaben"),
        ol([
          "Alter der Reifen ablesen: Unser [Reifenalter-Rechner](/reifenalter) übersetzt die DOT-Nummer.",
          "Reifengröße merken: Tragen Sie sie auf der [Startseite](/) unter „Mein Auto merken“ ein. Dann finden Sie passende Angebote schneller.",
          "Preis kennen: Der Rechner zeigt, was ein Satz für Ihr Auto etwa kostet.",
        ]),
        widget("reifen-preisrechner"),
      ],
      [
        h2("Warum früh vergleichen?"),
        p("Der Preis desselben Reifens unterscheidet sich von Shop zu Shop. Ein Beispiel aus unserem Vergleich vom 24. Dezember 2026: Der Triangle TW401 in [205/55 R16](/reifen/205-55-r16) kostete zwischen 42,76 € und 51,50 €. Bei vier Reifen sind das 34,96 € Unterschied ohne Versand. Wer Zeit hat, kann auf einen guten Preis warten, statt im ersten Schnee nehmen zu müssen, was da ist."),
      ],
      [
        h2("Häufige Fragen"),
        h3("Wann sollte ich 2027 auf Sommerreifen wechseln?"),
        p("Meist passt es rund um Ostern oder etwas später. Warten Sie, bis kein Frost mehr angesagt ist. In den Bergen dauert es länger."),
        h3("Gelten 2027 neue Regeln für meine Reifen?"),
        p("Für Reifen, die Sie schon fahren, ändert sich 2027 nichts. Mehr dazu im Ratgeber [Reifen 2027](/artikel/reifen-2027-euro-7-aenderungen-shops-vergleich)."),
        h3("Wie alt dürfen Reifen sein?"),
        p("Eine feste gesetzliche Grenze gibt es für normale Pkw-Reifen nicht. Mit den Jahren wird Gummi aber härter. Der ADAC rät, Winterreifen nicht länger als acht Jahre zu fahren."),
      ],
      [p("Quellen: ADAC (Profiltiefe, Führerschein-Umtausch), Reifexa-Produktdaten. Stand: 24. Dezember 2026. Ein gutes und sicheres neues Jahr!")],
    ],
  },
];

const isMain = process.argv[1]?.endsWith("seed-blogs-weihnachten-neujahr-2026.mjs");
if (isMain && process.argv.includes("--dry")) {
  for (const post of posts) {
    const text = post.contentBlocks.flat().flatMap((b) => [b.text || "", ...(b.items || [])]).join(" ");
    const links = [...new Set([...text.matchAll(/\]\((\/[^)]*)\)/g)].map((m) => m[1]))];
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
