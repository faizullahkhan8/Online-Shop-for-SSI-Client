<?php
declare(strict_types=1);

function catalog_category_title(string $title): string {
    return (string) preg_replace_callback('/\b(?:Otc|Iv|Tens)\b/', static fn($word) => strtoupper($word[0]), ucwords($title));
}

function category_seo_request(string $path): array {
    $curl = curl_init('https://api.zadapharmacy.com/api/categories' . $path);
    if ($curl === false) return [503, []];
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT_MS => 1000,
        CURLOPT_TIMEOUT_MS => 5000, CURLOPT_HTTPHEADER => ['Accept: application/json'],
    ]);
    $body = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    $data = is_string($body) ? json_decode($body, true) : null;
    return [$status, is_array($data) ? $data : []];
}

function catalog_category_path(array $row): string {
    return '/categories/' . $row['slug'];
}

function category_seo_entries(): array {
    $cache = sys_get_temp_dir() . '/zada-category-seo-links.json';
    if (is_file($cache) && filemtime($cache) > time() - 300) {
        $entries = json_decode((string) file_get_contents($cache), true);
        if (is_array($entries)) return $entries;
    }
    [$status, $data] = category_seo_request('/seo-links');
    if ($status !== 200) return [];
    $entries = $data['categories'] ?? [];
    file_put_contents($cache, json_encode($entries), LOCK_EX);
    return $entries;
}

/** Split the query as sent so repeated or bracketed filters cannot be mistaken for a single category. */
function legacy_category_redirect(string $name): void {
    $query = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_QUERY);
    if (!is_string($query) || $query === '') return;
    $values = [];
    $remaining = [];
    foreach (explode('&', $query) as $pair) {
        [$key, $value] = array_pad(explode('=', $pair, 2), 2, '');
        $key = urldecode($key);
        if ($key === $name || str_starts_with($key, $name . '[')) {
            $values[] = $key === $name ? urldecode($value) : '';
        } elseif ($pair !== '') {
            $remaining[] = $pair;
        }
    }
    if (count($values) !== 1 || !preg_match('/^[a-f0-9]{24}$/iD', $values[0])) return;
    [$status, $data] = category_seo_request('/page/' . strtolower($values[0]));
    if ($status !== 200 || empty($data['category']['slug'])) return;
    $suffix = $remaining ? '?' . implode('&', $remaining) : '';
    if (preg_match('/[\x00-\x20\x7f]/', $suffix)) $suffix = '';
    header('Location: ' . SITE_URL . catalog_category_path($data['category']) . $suffix, true, 301);
    exit;
}

function storefront_category(string $reference): array {
    $key = strtolower($reference);
    if (!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $key) || strlen($key) > 120) {
        http_response_code(404);
        exit('Category not found');
    }
    $query = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_QUERY);
    parse_str(is_string($query) ? $query : '', $params);
    $page = filter_var($params['page'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if (!$page) {
        http_response_code(404);
        exit('Category page not found');
    }

    [$status, $data] = category_seo_request('/page/' . rawurlencode($key) . '?view=seo&page=' . $page);
    if ($status === 404 || ($status === 200 && $page > max(1, (int) ($data['listing']['totalPages'] ?? 0)))) {
        http_response_code(404);
        exit('Category page not found');
    }
    if ($status !== 200 || empty($data['category']['slug']) || !isset($data['listing'])) {
        http_response_code(503);
        header('Retry-After: 60');
        exit('Category temporarily unavailable');
    }
    $canonical = catalog_category_path($data['category']);
    if (parse_url($_SERVER['REQUEST_URI'] ?? $canonical, PHP_URL_PATH) !== $canonical) {
        $suffix = is_string($query) && $query !== '' && !preg_match('/[\x00-\x20\x7f]/', $query) ? '?' . $query : '';
        header('Location: ' . SITE_URL . $canonical . $suffix, true, 301);
        exit;
    }

    $indexedFilters = ['brand', 'vendor', 'availability', 'onSale', 'minRating', 'minPrice', 'maxPrice', 'search', 'sort', 'collection'];
    if (empty($data['listing']['total']) || array_intersect($indexedFilters, array_keys($params))) header('X-Robots-Tag: noindex');
    $data['canonicalPath'] = $canonical . ($page > 1 ? '?page=' . $page : '');
    return $data;
}

function storefront_category_links(array $data): string {
    $links = '<nav aria-label="Category path"><a href="/categories">All Categories</a>';
    foreach ($data['ancestors'] as $parent) {
        $links .= ' / <a href="' . esc(catalog_category_path($parent)) . '">' . esc(catalog_category_title($parent['name'])) . '</a>';
    }
    $links .= '</nav>';
    if ($data['children']) {
        $links .= '<h2>Subcategories</h2><ul>';
        foreach ($data['children'] as $child) {
            $links .= '<li><a href="' . esc(catalog_category_path($child)) . '">' . esc(catalog_category_title($child['name'])) . '</a></li>';
        }
        $links .= '</ul>';
    }
    if ($data['listing']['products']) {
        $links .= '<h2>Products</h2><ul>';
        foreach ($data['listing']['products'] as $product) {
            $links .= '<li><a href="' . esc(storefront_product_path($product)) . '">' . esc($product['name']) . '</a></li>';
        }
        $links .= '</ul>';
    }
    $page = (int) $data['listing']['page'];
    $path = catalog_category_path($data['category']);
    if ($page > 1) $links .= '<p><a href="' . esc($path . ($page > 2 ? '?page=' . ($page - 1) : '')) . '">Previous page</a></p>';
    if ($page < $data['listing']['totalPages']) $links .= '<p><a href="' . esc($path . '?page=' . ($page + 1)) . '">Next page</a></p>';
    return $links;
}
