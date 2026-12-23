const normalize = value => value.trim().toLowerCase();

export function combinationKey(options, values) {
    return JSON.stringify(options.map((option, index) => [normalize(option.name), normalize(values[index] ?? "")])
        .sort(([first], [second]) => first.localeCompare(second)));
}

export function optionCombinations(options) {
    if (!options.length || options.some(option => !option.values.length)) return [];
    return options.reduce((rows, option) => rows.flatMap(values => option.values.map(value => [...values, value])), [[]]);
}

export function parseOptions(rows) {
    const options = rows.map(row => ({ name: row.name.trim(), values: row.values.split(",").map(value => value.trim()).filter(Boolean) }));
    if (new Set(options.map(option => normalize(option.name))).size !== options.length || options.some(option =>
        !option.name || !option.values.length || option.values.length > 12 || option.values.some(value => value.length > 48) ||
        new Set(option.values.map(normalize)).size !== option.values.length)) throw new Error("Enter distinct option names and up to 12 distinct values per option.");
    return options;
}

export function matchOptions(oldOptions, newOptions, variants) {
    const available = new Map(optionCombinations(newOptions).map(values => [combinationKey(newOptions, values), values]));
    const retained = [], removed = [];
    for (const variant of variants) {
        const values = available.get(combinationKey(oldOptions, variant.optionValues));
        if (values) retained.push({ ...variant, optionValues: values });
        else removed.push(variant.optionValues.join(" / "));
    }
    return { retained, removed };
}
