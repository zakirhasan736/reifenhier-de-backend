/** Sentences in blog articles that can go out of date: prices, "Stand …", "aktuell", old seasons (pure, tested). */
const MONTHS = "Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember";

export function sentences(blocks = []) {
    const texts = blocks.flat().flatMap((b) => [b?.text, ...(b?.items || [])]).filter(Boolean);
    return texts.flatMap((t) => String(t).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„"])/)).filter(Boolean);
}

/** @returns reasons to check this sentence, empty = nothing to check */
export function outdatedReasons(sentence, today = new Date()) {
    const year = today.getFullYear();
    const reasons = [];
    if (/\d+(?:[.,]\d{1,2})?\s*(?:€|Euro\b)/.test(sentence)) reasons.push("price");
    if (/\b(?:Stand|aktuell\w*|derzeit|momentan|zurzeit|gerade|dieses Jahr|in diesem (?:Winter|Sommer|Jahr))\b/i.test(sentence)) reasons.push("says it is current");
    const m = new RegExp(`\\b(${MONTHS})\\s+(20\\d{2})\\b`).exec(sentence);
    if (m) {
        const months = (year - Number(m[2])) * 12 + today.getMonth() - MONTHS.split("|").indexOf(m[1]);
        if (months >= 2) reasons.push(`date is ${months} months old`);
    }
    return reasons;
}
