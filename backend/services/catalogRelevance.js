const letter = "[\\p{L}\\p{M}]";
const alphanumeric = "[\\p{L}\\p{M}\\p{N}]";
const number = "\\d+(?:[.,]\\d+)?";
const measuredAmount = number + "\\s*(?:mcg|mg|kg|ml|cl|g|l|oz|pcs|tabs|iu)";
const quantity = new RegExp("^(?:" + measuredAmount + "|" + number + ")$", "i");
const searchTokens = new RegExp(
    "(?<!" + alphanumeric + ")(?:" + measuredAmount + "|\\d+[\\s-]+" + letter + "{1,3}|" + number + ")"
    + "(?!" + alphanumeric + "|[.,]\\d)|" + alphanumeric + "+",
    "giu",
);
const boundary = "[^\\p{L}\\p{M}\\p{N}]";
const edge = pattern => "(?:^|" + boundary + ")(?:" + pattern + ")(?=$|" + boundary + ")";
const regexMatch = (input, regex) => ({ $regexMatch: { input, regex, options: "i" } });
const text = field => ({ $convert: { input: field, to: "string", onNull: "", onError: "" } });

// Each alternative can make a single substitution, deletion, insertion or adjacent swap.
function oneEdit(token, escapeRegex) {
    const chars = Array.from(token);
    if (chars.length < 4 || chars.length > 24) return null;
    const escaped = chars.map(escapeRegex);
    const alternatives = new Set();
    for (let i = 0; i <= escaped.length; i++) {
        const before = escaped.slice(0, i).join("");
        const rest = escaped.slice(i).join("");
        alternatives.add(before + letter + rest);
        if (i === escaped.length) break;
        const after = escaped.slice(i + 1).join("");
        alternatives.add(before + "(?:" + letter + ")?" + after);
        if (i + 1 < escaped.length) {
            alternatives.add(before + escaped[i + 1] + escaped[i] + escaped.slice(i + 2).join(""));
        }
    }
    return edge([...alternatives].join("|"));
}

function brandWordPattern(token, escapeRegex) {
    // Match short digit-led names such as 7UP across spacing and hyphen variants.
    const parts = /^(\d+)[\s-]*([\p{L}\p{M}]{1,3})$/u.exec(token);
    return parts ? parts[1] + "[\\s-]*" + escapeRegex(parts[2]) : null;
}

export function catalogRelevance(search, escapeRegex, { includeInactiveVariants = false } = {}) {
    const phrase = escapeRegex(search).replace(/\s+/gu, "\\s+");
    const exact = "^" + phrase + "$";
    const tokens = search.match(searchTokens) || [];
    const sku = { $or: [
        regexMatch(text("$sku"), exact),
        { $anyElementTrue: [{ $map: {
            input: { $ifNull: ["$variants", []] },
            as: "variant",
            in: { $and: [includeInactiveVariants || { $ne: ["$$variant.active", false] }, regexMatch(text("$$variant.sku"), exact)] },
        } }] },
    ] };
    const words = [...new Set(tokens.filter(token => !quantity.test(token)).map(token => token.toLowerCase()))].slice(0, 10);
    const quantities = [...new Set(tokens.filter(token => quantity.test(token)))];
    const singleBrand = words.length === 1 && quantities.length === 0 ? brandWordPattern(words[0], escapeRegex) : null;
    const literal = regexMatch(text("$name"), singleBrand ? "^(?:" + phrase + "|" + singleBrand + ")$" : exact);
    const fields = { $concat: [text("$name"), " ", text("$brand"), " ", text("$packSize")] };
    const packageText = { $concat: [text("$name"), " ", text("$packSize")] };
    const quantitiesMatch = quantities.map(token => {
        const pattern = escapeRegex(token.replace(/\s+/gu, "")).replace(/^([\d.,\\]+)(?=[a-z])/i, "$1\\s*");
        // Digits and decimal separators form one amount. Unit spelling and spacing are independent.
        const amount = "(?<!\\d[.,])" + pattern;
        return regexMatch(packageText, edge(amount) + "(?![.,]\\d)");
    });
    const matches = words.map(token => {
        const escaped = escapeRegex(token);
        const brand = brandWordPattern(token, escapeRegex);
        const pattern = brand ? "(?<!\\d[.,])" + brand : escaped;
        const branches = [{ case: regexMatch(fields, edge(pattern)), then: 3 }];
        if (/\p{N}/u.test(token)) return { $switch: { branches, default: 0 } };
        const fuzzy = oneEdit(token, escapeRegex);
        if (fuzzy) branches.push({ case: regexMatch(fields, fuzzy), then: 2 });
        if (token.length > 1) {
            branches.push({ case: regexMatch(fields, "(?:^|" + boundary + ")" + escaped), then: 1 });
        }
        return { $switch: { branches, default: 0 } };
    });
    const count = minimum => ({ $size: { $filter: { input: "$$matches", cond: { $gte: ["$$this", minimum] } } } });
    const reasonablePartial = Math.max(1, Math.ceil(words.length / 2));

    return { $switch: { branches: [
        { case: { $or: [literal, sku] }, then: 1000 },
        { case: { $not: [{ $and: quantitiesMatch }] }, then: 0 },
        { case: regexMatch(fields, edge(phrase)), then: 900 },
    ], default: { $let: {
        vars: { matches },
        in: { $let: {
            vars: { exact: count(3), close: count(2), partial: count(1) },
            in: { $switch: { branches: [
                { case: { $and: [{ $eq: ["$$exact", words.length] }, words.length + quantities.length > 0] }, then: 800 },
                { case: { $and: [{ $eq: ["$$close", words.length] }, words.length > 0] }, then: { $add: [700, "$$exact"] } },
                // A shared descriptor such as "crunchy" must not match by itself when the leading name differs.
                { case: { $and: [
                    { $gte: [{ $arrayElemAt: ["$$matches", 0] }, 1] },
                    { $gte: ["$$partial", reasonablePartial] },
                ] }, then: { $add: [500, { $multiply: ["$$partial", 10] }, "$$exact", "$$close"] } },
            ], default: 0 } },
        } },
    } } } };
}
