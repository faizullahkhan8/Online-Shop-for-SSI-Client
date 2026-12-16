const PAGE_SIZE = 30;

const numberFormat = new Intl.NumberFormat("en-PK");
const searchTerms = (value) =>
  value.toLowerCase().normalize("NFKC").match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [];

export function buildCatalog(payload) {
  if (!Array.isArray(payload.categories) || !Array.isArray(payload.entries) ||
      payload.categories.some((category) => typeof category !== "string" || !category.trim())) {
    throw new Error("Invalid catalog");
  }
  return payload.entries.map(([name, categoryIndex]) => {
    const category = payload.categories[categoryIndex];
    if (typeof name !== "string" || !name.trim() || !category) {
      throw new Error("Invalid catalog entry");
    }
    return { name, category, terms: searchTerms(name) };
  });
}

export function filterCatalog(items, query, category) {
  const terms = searchTerms(query);
  const [first, second] = terms;
  const startsWithNumberThenWord = /^\d/.test(first ?? "") && /^[a-z]/.test(second ?? "");
  return items.filter((item) => {
    if (startsWithNumberThenWord && !item.terms.some((word, index) =>
      word === first && item.terms[index + 1]?.startsWith(second))) return false;
    return (!category || item.category === category) &&
      terms.every((term) => item.terms.some((word) => /^\d/.test(term) ? word === term : word.startsWith(term)));
  });
}

function startCatalog(document) {
  const $ = (id) => document.getElementById(id);
  const form = $("filters");
  const search = $("search");
  const category = $("category");
  const clear = $("clear");
  const results = $("results");
  const count = $("result-count");
  const empty = $("empty");
  const pagination = $("pagination");
  const previous = $("previous");
  const next = $("next");
  let items = [];
  let matches = [];
  let page = 1;

  function renderResults() {
    const total = matches.length;
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const start = (page - 1) * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, total);
    const rows = document.createDocumentFragment();

    for (const item of matches.slice(start, end)) {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.className = "item-name";
      name.textContent = item.name;
      const label = document.createElement("span");
      label.className = "item-category";
      label.textContent = item.category;
      row.append(name, label);
      rows.append(row);
    }

    results.replaceChildren(rows);
    empty.hidden = total > 0;
    empty.textContent = "No matching products. Try a shorter name or clear the category filter.";
    count.textContent = total
      ? `Showing ${numberFormat.format(start + 1)}–${numberFormat.format(end)} of ${numberFormat.format(total)}`
      : "0 results";
    pagination.hidden = pageCount === 1;
    previous.disabled = page === 1;
    next.disabled = page === pageCount;
    $("current-page").textContent = `Page ${numberFormat.format(page)} of ${numberFormat.format(pageCount)}`;
  }

  function updateFilters() {
    matches = filterCatalog(items, search.value, category.value);
    clear.disabled = !search.value && !category.value;
    page = 1;
    renderResults();
  }

  function goToPage(offset) {
    page += offset;
    renderResults();
    $("results-heading").focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    updateFilters();
  });
  search.addEventListener("input", updateFilters);
  category.addEventListener("change", updateFilters);
  form.addEventListener("reset", (event) => {
    event.preventDefault();
    search.value = "";
    category.value = "";
    updateFilters();
    search.focus();
  });
  previous.addEventListener("click", () => goToPage(-1));
  next.addEventListener("click", () => goToPage(1));

  fetch(new URL("./catalog-2026-11-18.json", import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error("Catalog unavailable");
      return response.json();
    })
    .then((payload) => {
      items = buildCatalog(payload);
      for (const label of payload.categories) {
        const option = document.createElement("option");
        option.value = label;
        option.textContent = label;
        category.append(option);
      }
      search.disabled = false;
      category.disabled = false;
      updateFilters();
    })
    .catch(() => {
      count.textContent = "Catalog unavailable";
      empty.hidden = false;
      empty.textContent = "The catalog could not load. Refresh the page or contact the pharmacy.";
    });
}

if (typeof document !== "undefined") startCatalog(document);
